#!/usr/bin/env bash
# Read-only measurements of the demo's own containers. Changes nothing on the server.
set -u
P=algharb-demo; O=$P-odoo-1; D=$P-db-1
h() { echo; echo "##### $*"; }
h host; date -u; uptime; nproc; lscpu | grep -E 'Model name|^CPU\(s\)|Thread'; free -m; df -h / | tail -1; cat /proc/pressure/cpu /proc/pressure/io /proc/pressure/memory
h vmstat; vmstat 1 10
h own-containers; docker stats --no-stream --format '{{.Name}} {{.CPUPerc}} {{.MemUsage}} {{.PIDs}}' > /tmp/ds.$$; grep '^algharb-' /tmp/ds.$$; echo "other containers: $(grep -vc '^algharb-' /tmp/ds.$$), CPU total: $(grep -v '^algharb-' /tmp/ds.$$ | awk '{s+=$2} END {print s"%"}')"; grep -v '^algharb-' /tmp/ds.$$ | awk '{print "other", $2, $3}'; rm -f /tmp/ds.$$
h limits; for c in $O $D $P-frontend-1; do docker inspect -f '{{.Name}} started={{.State.StartedAt}} mem={{.HostConfig.Memory}} cpus={{.HostConfig.NanoCpus}} oom={{.State.OOMKilled}}' $c; done
h conf; for c in $O algharb-school-odoo-1; do docker exec $c grep -E '^(workers|max_cron|limit_|gevent|db_maxconn)' /etc/odoo/odoo.conf | tr '\n' ';'; echo; done
h processes; docker top $O -eo pid,etimes,time,rss,stat,args | cut -c1-110
h postgres; docker exec $D psql -U odoo -d demo -c "select name,setting,unit from pg_settings where name in ('shared_buffers','work_mem','effective_cache_size','max_connections','random_page_cost')" -c "select pg_size_pretty(pg_database_size('demo')) size, round(100.0*blks_hit/nullif(blks_hit+blks_read,0),2) hit, deadlocks,temp_files from pg_stat_database where datname='demo'" -c "select relname,n_live_tup,seq_scan,seq_tup_read,idx_scan from pg_stat_user_tables order by seq_tup_read desc limit 12"
h probe-from-server
for i in 1 2 3 4 5 6; do docker exec $O curl -s -o /dev/null -w "odoo-health %{time_total}\n" http://localhost:8069/web/health; curl -s -o /dev/null -w "public-login %{http_code} ttfb %{time_starttransfer} total %{time_total}\n" https://erp.algharbtech.ma/ar/login; done
h pdf-breakdown
docker exec -i $O odoo shell -c /etc/odoo/odoo.conf -d demo --no-http --log-level=error 2>&1 <<'PY' | grep '^@'
import time, resource, threading, os
R = env.registry["ir.actions.report"]
orig = R._run_wkhtmltopdf
cap = {}
def wrap(self, *a, **k):
    r0 = resource.getrusage(resource.RUSAGE_CHILDREN); t = time.time()
    try: return orig(self, *a, **k)
    finally:
        r1 = resource.getrusage(resource.RUSAGE_CHILDREN)
        cap.update(a=a, k=k, wall=time.time()-t, cpu=r1.ru_utime+r1.ru_stime-r0.ru_utime-r0.ru_stime)
R._run_wkhtmltopdf = wrap
Rep = env["ir.actions.report"].with_context(lang="ar_001")
moves = env["account.move"].search([("move_type","=","out_invoice"),("state","=","posted")], limit=5)
for n, m in enumerate(moves):
    cap.clear(); env.invalidate_all(); q = env.cr.sql_log_count; c0 = time.process_time(); t = time.time()
    pdf, _ = Rep._render_qweb_pdf("account.account_invoices", m.ids)
    print("@one n=%d total=%.2f wkhtml_wall=%s wkhtml_cpu=%s python_cpu=%.2f queries=%d bytes=%d" % (n, time.time()-t, cap.get("wall"), cap.get("cpu"), time.process_time()-c0, env.cr.sql_log_count-q, len(pdf)))
env.cr.rollback()
from odoo import api
def go(out, a, k):
    with env.registry.cursor() as cr:
        t = time.time(); orig(api.Environment(cr, env.uid, {"lang": "ar_001"})["ir.actions.report"], *a, **k); out.append(time.time()-t); cr.rollback()
if cap.get("a") is not None:
    a, k = cap["a"], cap["k"]
    for N in (1, 2, 3, 6):
        out = []; r0 = resource.getrusage(resource.RUSAGE_CHILDREN); t = time.time()
        ts = [threading.Thread(target=go, args=(out, a, k)) for _ in range(N)]
        [x.start() for x in ts]; [x.join() for x in ts]; w = time.time()-t
        r1 = resource.getrusage(resource.RUSAGE_CHILDREN); cpu = r1.ru_utime+r1.ru_stime-r0.ru_utime-r0.ru_stime
        print("@parallel N=%d wall=%.2f each_max=%.2f cpu=%.2f cores_used=%.2f load=%.1f" % (N, w, max(out), cpu, cpu/w, os.getloadavg()[0])); time.sleep(2)
env["account.move"].search_read([("move_type","=","out_invoice")], ["name","partner_id"], limit=20)
env.cr.rollback()
PY
h requests; docker logs --since 72h $O 2>&1 | grep ' werkzeug: ' | sed -nE 's#^([0-9-]+ [0-9:,]+) ([0-9]+) .*"([A-Z]+) ([^ ?"]+)[^"]*" ([0-9]+) - ([0-9]+) ([0-9.]+) ([0-9.]+).*#\1 \2 \3 \4 \5 \6 \7 \8#p' | sed -E 's#(/(signup|reset|invite|content|assets)/)[^ ]+#\1x#g' | tail -6000
h log-sample; docker logs --tail 3000 $O 2>&1 | grep -c . ; docker logs --since 72h $O 2>&1 | grep -iE 'limit|WorkerHTTP|registry.*loaded|modules loaded' | cut -c1-160 | tail -30
