#!/usr/bin/env bash
# Builds and (re)starts the demo on the server. Run from the repository copy on the server:
#   DEMO_PASSWORD=... bash deploy/demo/deploy.sh
# First run: creates .env with random secrets, the "demo" database with every algharb module
# in Arabic and French, and the demo data (seed/demo.py). Later runs: update the modules.
# Reset the demo data: RESET_DEMO=1 (drops the database and rebuilds it).
set -euo pipefail
cd "$(dirname "$0")"

if [[ ! -f .env ]]; then
  umask 077
  cat > .env <<ENV
POSTGRES_PASSWORD=$(openssl rand -hex 24)
SESSION_SECRET=$(openssl rand -base64 48 | tr -d '\n')
ODOO_MASTER_PASSWORD=$(openssl rand -hex 24)
DEMO_DOMAIN=${DEMO_DOMAIN:-erp.algharbtech.ma}
DEMO_DB=demo
ENV
  echo "Created .env with new random secrets."
fi
set -a; source .env; set +a
DB="${DEMO_DB:-demo}"

# Another reverse proxy already owns ports 80/443 (shared server): go behind it.
if [[ -n "${EDGE_NETWORK:-}" ]] && docker network inspect "${EDGE_NETWORK}" >/dev/null 2>&1; then
  export EDGE_NETWORK COMPOSE_FILE="docker-compose.yml:docker-compose.edge.yml"
  echo "Behind the edge proxy on network ${EDGE_NETWORK}: route ${DEMO_DOMAIN} to http://algharb-demo-caddy:80 there."
fi

mkdir -p runtime
umask 077
sed -e "s|__ODOO_MASTER_PASSWORD__|${ODOO_MASTER_PASSWORD}|" \
    -e "s|__POSTGRES_PASSWORD__|${POSTGRES_PASSWORD}|" \
    -e "s|__DEMO_DB__|${DB}|" odoo.conf.template > runtime/odoo.conf
chmod 644 runtime/odoo.conf
umask 022

MODULES="algharb_frontend_auth,algharb_push,algharb_l10n_ma,algharb_vat_ma,algharb_bank_ma,algharb_financial_ma,algharb_corporate_tax_ma,algharb_payment_delays_ma,algharb_collection_ma,algharb_currency_ma,algharb_customs_ma,algharb_assets_ma,algharb_sale_stock_ma,algharb_purchase_ma,algharb_approval_ma,algharb_crm_ma,algharb_payroll_account_ma,algharb_payroll_holidays_ma,algharb_import_ma,algharb_settings_ma,algharb_pos_ma,algharb_mrp_ma,algharb_project_ma,algharb_school_ma,algharb_school_portal_ma"

docker compose build
docker compose up -d --wait db

odoo() { docker compose run --rm -T odoo odoo -c /etc/odoo/odoo.conf --no-http "$@"; }
odoo_shell() { docker compose run --rm -T "${RUN_ENV[@]}" odoo odoo shell -c /etc/odoo/odoo.conf --no-http "$@"; }
RUN_ENV=()
db_exists() {
  docker compose exec -T db psql -U odoo -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='${DB}'" | grep -q 1
}

if [[ "${RESET_DEMO:-0}" == "1" ]] && db_exists; then
  docker compose stop odoo frontend || true
  docker compose exec -T db dropdb -U odoo "${DB}"
  docker compose run --rm -T odoo rm -rf "/var/lib/odoo/filestore/${DB}"
fi

seeded() {
  docker compose exec -T db psql -U odoo -d "${DB}" -tAc \
    "SELECT 1 FROM ir_config_parameter WHERE key='algharb_demo.seeded'" 2>/dev/null | grep -q 1
}
check_password() {
  export DEMO_PASSWORD
  if [[ ${#DEMO_PASSWORD} -lt 8 ]]; then
    echo "DEMO_PASSWORD (GitHub secret) is missing or shorter than 8 characters." >&2
    exit 1
  fi
}

if db_exists; then
  echo "Updating modules in ${DB}..."
  docker compose stop odoo || true
  odoo -d "${DB}" -u "${MODULES}" --stop-after-init
else
  check_password
  echo "Creating ${DB}..."
  odoo -d "${DB}" -i base --stop-after-init --load-language=ar_001,fr_FR
  # The company must be Moroccan before accounting is installed, so it gets the Moroccan chart.
  odoo_shell -d "${DB}" <<'PY'
company = env.company
company.write({"country_id": env.ref("base.ma").id, "currency_id": env.ref("base.MAD").id})
env.ref("base.MAD").active = True
env.cr.commit()
PY
  odoo -d "${DB}" -i "${MODULES}" --stop-after-init
fi

# Demo data, once (also when an earlier first run stopped before it).
if ! seeded; then
  check_password
  echo "Loading demo data..."
  RUN_ENV=(-e DEMO_PASSWORD -e DEMO_DOMAIN)
  odoo_shell -d "${DB}" < seed/demo.py
  seeded || { echo "The demo data did not finish loading (see the [demo] lines above)." >&2; exit 1; }
fi

docker compose up -d --remove-orphans
docker image prune -f >/dev/null
echo "Demo is up at https://${DEMO_DOMAIN}"
