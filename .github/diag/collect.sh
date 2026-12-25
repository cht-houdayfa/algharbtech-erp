#!/usr/bin/env bash
# Read-only diagnostics of the demo's own containers. Changes nothing on the server.
set -u
P=algharb-demo; O=$P-odoo-1; D=$P-db-1
red() { sed -E 's/(access_token|token|session_id|password|passwd|signature|key)=[^& "]+/\1=***/gI; s#(/signup/|/reset/|/invite/)[^ "?]+#\1***#gI; s/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/<email>/g'; }
h() { echo; echo "##### $*"; }
h now; date -u; uptime; nproc; free -m; df -h / | tail -1
h containers; docker ps -a --filter "name=algharb-" --format '{{.Names}}\t{{.Status}}'
h state; for c in $O $D $P-frontend-1 $P-caddy-1; do docker inspect -f '{{.Name}} started={{.State.StartedAt}} restarts={{.RestartCount}} oom={{.State.OOMKilled}} exit={{.State.ExitCode}} memlimit={{.HostConfig.Memory}} cpus={{.HostConfig.NanoCpus}}' $c; done
h stats; docker stats --no-stream --format '{{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.PIDs}}' | grep algharb-
h conf; docker exec $O grep -E '^(workers|max_cron|limit_|gevent|proxy_mode|db_maxconn)' /etc/odoo/odoo.conf
h processes; docker top $O -eo pid,ppid,lstart,etimes,time,rss,stat,wchan:20,args | cut -c1-260 | red
h sockets-odoo; docker exec $O cat /proc/net/tcp | awk 'NR==1 || $2 ~ /:1F85$|:1F88$/ || $3 ~ /:1F85$/' | head -60
h oom; (journalctl -k --since "-6h" --no-pager 2>&1 | grep -iE 'oom|killed process' | tail -10) || true
h base-url; docker exec $D psql -U odoo -d demo -tAc "select key,value from ir_config_parameter where key in ('web.base.url','report.url','web.base.url.freeze')"
h pg-activity; docker exec $D psql -U odoo -d demo -c "select pid,state,wait_event_type,wait_event,now()-xact_start as xact,now()-state_change as since,left(regexp_replace(query,'''[^'']*''','?','g'),90) q from pg_stat_activity where datname='demo' order by xact_start"
h log-key-events; docker logs --since 4h $O 2>&1 | grep -iE 'wkhtmltopdf|timeout|limit|killed|WorkerHTTP|MemoryError|CRITICAL|ERROR|Traceback|OperationalError|too many|alive|Generating' | red | cut -c1-300 | tail -120
h log-requests-per-minute; docker logs --since 4h $O 2>&1 | grep werkzeug | awk '{print $1,substr($2,1,5)}' | sort | uniq -c | tail -130
h log-slowest; docker logs --since 4h $O 2>&1 | grep werkzeug | awk '{t=$NF+$(NF-1); if (t>5) print}' | red | cut -c1-260 | tail -60
h log-tail; docker logs --tail 60 $O 2>&1 | red | cut -c1-260
h frontend-log; docker logs --since 4h $P-frontend-1 2>&1 | red | cut -c1-240 | tail -40
h probe; for u in ar/login web/health web/login; do curl -s -m 25 -o /dev/null -w "$u %{http_code} %{time_total}s\n" "https://erp.algharbtech.ma/$u"; done
