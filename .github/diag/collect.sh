#!/usr/bin/env bash
# Read-only: confirms that nothing was saved, and how the site is now.
for p in demo school; do docker exec algharb-$p-db-1 psql -U odoo -d demo -tAc "select key,value,write_date from ir_config_parameter where key like 'report.%'"; docker inspect -f '{{.Name}} {{.State.StartedAt}}' algharb-$p-odoo-1; done
docker exec algharb-demo-odoo-1 curl -s -o /dev/null -w "%{http_code} %{time_total}\n" http://localhost:8069/web/health; free -m | sed -n 2p
