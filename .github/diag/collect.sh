#!/usr/bin/env bash
# Evidence while frozen, then a restart of ONE container: the demo's own Odoo.
set -u
P=algharb-demo; O=$P-odoo-1; ODB=algharb-demo-db-1
red() { sed -E 's/(access_token|token|session_id|password|passwd)=[^& "]+/\1=***/gI'; }
h() { echo; echo "##### $*"; }
h ips; date -u; for c in $O $P-caddy-1 $P-frontend-1; do docker inspect -f '{{.Name}} {{range $k,$v := .NetworkSettings.Networks}}{{$k}}={{$v.IPAddress}} {{end}}' $c; done
h listen-queue; docker exec $O cat /proc/net/tcp | awk '$2 ~ /:1F85$/ && $4=="0A" {print $5}'
h pdf-processes; docker top $O -eo pid,ppid,etimes,time,stat,wchan:20,args | grep wkhtmlto | red | cut -c1-900
h callback-urls; docker exec $O sh -c 'grep -ohE "(src|href)=\"[^\"]+\"" /tmp/report.*.html 2>/dev/null | grep -v "data:" | sort | uniq -c | sort -rn | head -20' | red
h odoo-source; docker exec $O python3 - <<'PY'
import inspect,odoo,re,os
f=os.path.join(os.path.dirname(odoo.__file__),'addons/base/models/ir_actions_report.py') if odoo.__file__ else None
if not f or not os.path.exists(f):
    import glob; f=glob.glob('/usr/lib/python3/dist-packages/odoo/addons/base/models/ir_actions_report.py')[0]
s=open(f).read().split('\n')
for i,l in enumerate(s,1):
    if re.search(r'report\.url|base_url|subprocess|communicate|cookie',l): print(i,l[:170])
PY
h while-frozen-8069-vs-8072
A=$(docker exec $O sh -c 'grep -ohE "/web/assets/[^\"]+" /tmp/report.*.html 2>/dev/null | head -1'); echo "asset=$A"
for port in 8069 8072; do for u in /web/health "$A"; do docker exec $O curl -s -m 8 -o /dev/null -w "$port $u %{http_code} %{size_download}B %{time_total}s\n" "http://localhost:$port$u"; done; done
h restart; docker restart -t 10 $O; 
for i in $(seq 1 20); do c=$(docker exec $O curl -s -m 3 -o /dev/null -w '%{http_code}' http://localhost:8069/web/health); echo "$i $c"; [ "$c" = 200 ] && break; sleep 2; done
h after; docker exec $O cat /proc/net/tcp | awk '$2 ~ /:1F85$/ && $4=="0A" {print "listen queue",$5}'
docker top $O -eo pid,args | grep -c wkhtmlto
docker ps --format '{{.Names}}\t{{.Status}}'  | grep algharb
for u in ar/login web/health web/login; do curl -s -m 25 -o /dev/null -w "$u %{http_code} %{time_total}s\n" "https://erp.algharbtech.ma/$u"; done
