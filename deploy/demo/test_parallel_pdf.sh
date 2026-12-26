#!/usr/bin/env bash
# More PDFs at once than Odoo has workers: freezes without pdf_settings.sql, all delivered with it.
# Runs a throwaway Odoo (same image and odoo.conf as the demo) and PostgreSQL in Docker, then removes them.
#   bash deploy/demo/test_parallel_pdf.sh
set -euo pipefail
cd "$(dirname "$0")"
N=6                       # simultaneous PDFs (odoo.conf.template has 3 workers)
T=pdf-test-$$; TMP=$(mktemp -d); failed=0
cleanup() { docker rm -fv "$T-odoo" "$T-db" >/dev/null 2>&1 || true; docker network rm "$T" >/dev/null 2>&1 || true; docker volume rm "$T" >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap cleanup EXIT
check() { if [[ "$2" == "$3" ]]; then echo "ok   $1: $3"; else echo "FAIL $1: expected $2, got $3"; failed=1; fi; }

sed -e 's|__ODOO_MASTER_PASSWORD__|test|; s|__POSTGRES_PASSWORD__|test|; s|__DEMO_DB__|demo|; /^addons_path/d' \
  odoo.conf.template > "$TMP/odoo.conf"
chmod 755 "$TMP"; chmod 644 "$TMP/odoo.conf"
docker build -q -t algharb-pdf-test ./odoo >/dev/null
docker network create "$T" >/dev/null
docker run -d --name "$T-db" --network "$T" --network-alias db -e POSTGRES_USER=odoo -e POSTGRES_PASSWORD=test -e POSTGRES_DB=postgres postgres:16 >/dev/null
until docker exec "$T-db" pg_isready -q -h 127.0.0.1 -U odoo; do sleep 1; done
run=(docker run --rm -i --network "$T" -v "$T:/var/lib/odoo" -v "$TMP/odoo.conf:/etc/odoo/odoo.conf:ro" algharb-pdf-test odoo)
"${run[@]}" -c /etc/odoo/odoo.conf -d demo -i web --stop-after-init --no-http --log-level=warn
# A report with the standard layout and an image only a signed-in user may read.
"${run[@]}" shell -c /etc/odoo/odoo.conf -d demo --no-http --log-level=warn <<'PY'
png = "iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAAEklEQVR4nGP4z8CAB+GTG8HSALfKY52fTcuYAAAAAElFTkSuQmCC"
att = env["ir.attachment"].create({"name": "private.png", "datas": png, "mimetype": "image/png"})
env["ir.ui.view"].create({"name": "pdf_test", "type": "qweb", "key": "web.pdf_test", "arch": f"""
<t t-name="web.pdf_test"><t t-call="web.html_container"><t t-foreach="docs" t-as="o"><t t-call="web.external_layout">
<div class="page"><h1 t-field="o.name"/><img src="/web/image/{att.id}" style="width:80px"/></div></t></t></t></t>"""})
env["ir.actions.report"].create({"name": "PDF test", "model": "res.partner", "report_type": "qweb-pdf", "report_name": "web.pdf_test"})
env.cr.commit()
PY
docker run -d --name "$T-odoo" --network "$T" -v "$T:/var/lib/odoo" -v "$TMP/odoo.conf:/etc/odoo/odoo.conf:ro" algharb-pdf-test odoo -c /etc/odoo/odoo.conf >/dev/null
sh_in() { docker exec -i "$T-odoo" sh -c "$1"; }
ready() { for _ in $(seq 60); do sh_in 'curl -sf -m 2 -o /dev/null http://localhost:8069/web/health' && return; sleep 1; done; docker logs --tail 40 "$T-odoo"; exit 1; }
login() {
  ready
  sh_in "curl -sf -c /tmp/jar -o /dev/null -H 'Content-Type: application/json' -d '{\"jsonrpc\":\"2.0\",\"params\":{\"db\":\"demo\",\"login\":\"admin\",\"password\":\"admin\"}}' http://localhost:8069/web/session/authenticate"
}
# pdfs <count> <seconds>: how many real PDFs came back in time.
pdfs() {
  sh_in "rm -f /tmp/out.*; for i in \$(seq $1); do curl -s -m $2 -b /tmp/jar -o /tmp/out.\$i http://localhost:8069/report/pdf/web.pdf_test/1 & done; wait; n=0; for f in /tmp/out.*; do [ \"\$(head -c 4 \$f 2>/dev/null)\" = %PDF ] && n=\$((n+1)); done; echo \$n"
}
images() { sh_in "grep -a -c '/Subtype /Image' /tmp/out.1 || true"; }
size() { sh_in 'wc -c < /tmp/out.1'; }
# Files whose size differs from the first PDF's: a missing page number (print delay too short) makes them smaller.
odd_sizes() { sh_in "for f in /tmp/out.*; do wc -c < \$f; done | grep -vcx $before_size || true"; }

login
check "one PDF, default address" 1 "$(pdfs 1 40)"
before_images=$(images); before_size=$(size)
check "$N PDFs at once, default address (the freeze)" 0 "$(pdfs $N 25)"
sh_in 'curl -s -m 5 -o /dev/null http://localhost:8069/web/health' && s=answers || s=frozen
check "the site meanwhile" frozen "$s"

docker stop -t 5 "$T-odoo" >/dev/null
docker exec -i "$T-db" psql -q -v ON_ERROR_STOP=1 -U odoo -d demo < pdf_settings.sql
docker exec -i "$T-db" psql -q -v ON_ERROR_STOP=1 -U odoo -d demo < pdf_settings.sql   # every deploy runs it again
docker start "$T-odoo" >/dev/null
login
check "one PDF, pdf_settings.sql" 1 "$(pdfs 1 40)"
check "images in the PDF" "$before_images" "$(images)"
check "size of the PDF" "$before_size" "$(size)"
[[ "$before_images" -ge 1 ]] || { echo "FAIL the test report has no image"; failed=1; }
start=$SECONDS
check "$N PDFs at once, pdf_settings.sql" "$N" "$(pdfs $N 60)"
echo "     in $((SECONDS - start)) s"
check "$((N * 3)) PDFs at once, pdf_settings.sql" "$((N * 3))" "$(pdfs $((N * 3)) 90)"
check "files among them that lost something" 0 "$(odd_sizes)"
sh_in 'curl -s -m 5 -o /dev/null http://localhost:8069/web/health' && s=answers || s=frozen
check "the site afterwards" answers "$s"
exit $failed
