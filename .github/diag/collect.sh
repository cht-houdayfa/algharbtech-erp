#!/usr/bin/env bash
# Read-only measurements of the demo's own containers. Changes nothing on the server.
set -u
O=algharb-demo-odoo-1
echo "##### source"; docker exec $O sh -c 'f=$(python3 -c "import odoo.addons.base.models.ir_actions_report as m;print(m.__file__)" 2>/dev/null || find / -path "*base/models/ir_actions_report.py" 2>/dev/null | head -1); echo $f; grep -n "delay\|javascript\|report.url\|subprocess\|timeout" $f; grep -rn "print_delay" $(dirname $f)/../.. --include=*.py --include=*.xml | head'
docker exec algharb-demo-db-1 psql -U odoo -d demo -tAc "select key,value from ir_config_parameter where key like 'report.%'"
echo "##### memory"; for p in $(docker top $O -eo pid | tail -n +2); do awk -v p=$p '/^(Rss|Pss|Private_Dirty):/ {printf "%s %s %d MB; ", p, $1, $2/1024} END {print ""}' /proc/$p/smaps_rollup 2>/dev/null || echo "$p no access"; done
docker exec $O sh -c 'for p in $(ls /proc | grep -E "^[0-9]+$"); do awk -v p=$p "/^(Rss|Pss):/ {printf \"%s %s %d MB; \", p, \$1, \$2/1024} END {print \"\"}" /proc/$p/smaps_rollup 2>/dev/null; done'
echo "##### trial"
docker exec -i $O odoo shell -c /etc/odoo/odoo.conf -d demo --no-http --log-level=error 2>&1 <<'PY' | grep '^@'
import time, base64, threading, odoo
from odoo import api
# Everything below stays in this process and is rolled back: no setting is saved.
Rep = env["ir.actions.report"]
moves = env["account.move"].search([("move_type","=","out_invoice"),("state","=","posted")], limit=3)
P = env["ir.config_parameter"].sudo()
R = env.registry["ir.actions.report"]; orig = R._run_wkhtmltopdf; cap = {}
def wrap(self, *a, **k):
    cap.update(a=a, k=k); return orig(self, *a, **k)
R._run_wkhtmltopdf = wrap
Rep._render_qweb_pdf("account.account_invoices", moves[0].ids)
for d in ("1000", "200", "50", "0"):
    P.set_param("report.print_delay", d)
    for lang in ("ar_001", "fr_FR"):
        for m in moves:
            t = time.time(); pdf, _ = Rep.with_context(algharb_doc_lang=lang)._render_qweb_pdf("account.account_invoices", m.ids)
            print("@delay=%s %s %d %.2fs %d bytes" % (d, lang, m.id, time.time()-t, len(pdf)))
            print("@PDF %s_%s_%d %s" % (d, lang, m.id, base64.b64encode(pdf).decode()))
    t = time.time(); pdf, _ = Rep._render_qweb_pdf("account.account_invoices", moves.ids)
    print("@delay=%s batch %.2fs" % (d, time.time()-t)); print("@PDF %s_batch_0 %s" % (d, base64.b64encode(pdf).decode()))
env.cr.rollback()
def go(d, out):
    with env.registry.cursor() as cr:
        e = api.Environment(cr, env.uid, {"lang": "ar_001"}); e["ir.config_parameter"].sudo().set_param("report.print_delay", d)
        t = time.time(); orig(e["ir.actions.report"], *cap["a"], **cap["k"]); out.append(time.time()-t); cr.rollback()
print("@saved after rollback:", repr(P.get_param("report.print_delay", None)))
env.cr.rollback()
PY
