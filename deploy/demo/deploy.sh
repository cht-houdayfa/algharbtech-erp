#!/usr/bin/env bash
# Builds and (re)starts the demo on the server. Run from the repository copy on the server:
#   DEMO_PASSWORD=... bash deploy/demo/deploy.sh
# First run: creates .env with random secrets, the "demo" database with every algharb module
# in Arabic and French, and the demo data (seed/demo.py). Later runs: update the modules.
# Reset the demo data: RESET_DEMO=1 (drops the database and rebuilds it).
# A second copy on the same server (e.g. the schools-only demo) runs from its own directory with
# COMPOSE_PROJECT_NAME, DEMO_DOMAIN, DEMO_EDITION (school or grocery) and EDGE_ALIAS set by its workflow.
# DEMO_BRAND: the name of the shop a grocery copy is made for (its company, and on the sign-in page).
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
DEMO_EDITION=${DEMO_EDITION:-}
ENV
  echo "Created .env with new random secrets."
fi
# A domain given by the workflow wins over the one remembered from the first run (the demo moved to another name).
requested_domain="${DEMO_DOMAIN:-}"
set -a; source .env; set +a
if [[ -n "${requested_domain}" && "${requested_domain}" != "${DEMO_DOMAIN:-}" ]]; then
  sed -i "s|^DEMO_DOMAIN=.*|DEMO_DOMAIN=${requested_domain}|" .env
  export DEMO_DOMAIN="${requested_domain}"
fi
DB="${DEMO_DB:-demo}"
export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-algharb-demo}"
export DEMO_EDITION="${DEMO_EDITION:-}"
export DEMO_BRAND="${DEMO_BRAND:-}"
EDGE_ALIAS="${EDGE_ALIAS:-algharb-demo-caddy}"
export EDGE_ALIAS

# Another reverse proxy already owns ports 80/443 (shared server): go behind it.
if [[ -n "${EDGE_NETWORK:-}" ]] && docker network inspect "${EDGE_NETWORK}" >/dev/null 2>&1; then
  export EDGE_NETWORK COMPOSE_FILE="docker-compose.yml:docker-compose.edge.yml"
  echo "Behind the edge proxy on network ${EDGE_NETWORK}: route ${DEMO_DOMAIN} to http://${EDGE_ALIAS}:80 there."
fi

mkdir -p runtime
umask 077
sed -e "s|__ODOO_MASTER_PASSWORD__|${ODOO_MASTER_PASSWORD}|" \
    -e "s|__POSTGRES_PASSWORD__|${POSTGRES_PASSWORD}|" \
    -e "s|__DEMO_DB__|${DB}|" odoo.conf.template > runtime/odoo.conf
chmod 644 runtime/odoo.conf
if [[ ! -f runtime/backup.env ]]; then
  cat > runtime/backup.env <<'ENV'
# Backups (see README.md). Fill in the lines below to also send an encrypted copy outside this server,
# then run deploy.sh again (or the deploy workflow).
#BACKUP_REMOTE=offsite:bucket-name
#BACKUP_PUBLIC_KEY=   (one line, made with the commands of README.md)
#RCLONE_CONFIG_OFFSITE_TYPE=s3
#RCLONE_CONFIG_OFFSITE_PROVIDER=Other
#RCLONE_CONFIG_OFFSITE_ENDPOINT=
#RCLONE_CONFIG_OFFSITE_ACCESS_KEY_ID=
#RCLONE_CONFIG_OFFSITE_SECRET_ACCESS_KEY=
ENV
fi
# What the other scripts (restore.sh) need to find this copy's containers.
{
  echo "export COMPOSE_PROJECT_NAME='${COMPOSE_PROJECT_NAME}'"
  if [[ -n "${COMPOSE_FILE:-}" ]]; then
    echo "export COMPOSE_FILE='${COMPOSE_FILE}' EDGE_NETWORK='${EDGE_NETWORK}' EDGE_ALIAS='${EDGE_ALIAS}'"
  fi
} > runtime/compose.env
umask 022

MODULES="algharb_frontend_auth,algharb_push,algharb_l10n_ma,algharb_vat_ma,algharb_bank_ma,algharb_financial_ma,algharb_corporate_tax_ma,algharb_payment_delays_ma,algharb_collection_ma,algharb_currency_ma,algharb_customs_ma,algharb_assets_ma,algharb_sale_stock_ma,algharb_purchase_ma,algharb_approval_ma,algharb_crm_ma,algharb_payroll_account_ma,algharb_payroll_holidays_ma,algharb_import_ma,algharb_settings_ma,algharb_pos_ma,algharb_mrp_ma,algharb_project_ma,algharb_school_ma,algharb_school_portal_ma,algharb_school_hr_ma,algharb_attendance_ma,algharb_requests_ma"
if [[ "${DEMO_EDITION}" == "school" ]]; then
  # Schools only: the school modules and what they need (invoices, collection, settings, login).
  MODULES="algharb_frontend_auth,algharb_push,algharb_l10n_ma,algharb_collection_ma,algharb_settings_ma,algharb_school_ma,algharb_school_portal_ma,algharb_school_hr_ma,algharb_attendance_ma,algharb_requests_ma"
elif [[ "${DEMO_EDITION}" == "grocery" ]]; then
  # A grocery only: till with customer credit, stock, purchases, invoices, import, settings, login.
  MODULES="algharb_frontend_auth,algharb_push,algharb_l10n_ma,algharb_purchase_ma,algharb_import_ma,algharb_settings_ma,algharb_pos_ma"
fi
SEED_FILE=seed/demo.py
if [[ "${DEMO_EDITION}" == "grocery" ]]; then SEED_FILE=seed/grocery.py; fi

docker compose build
docker compose up -d --wait db

odoo() { docker compose run --rm -T odoo odoo -c /etc/odoo/odoo.conf --no-http "$@"; }
odoo_shell() { docker compose run --rm -T "${RUN_ENV[@]}" odoo odoo shell -c /etc/odoo/odoo.conf --no-http "$@"; }
RUN_ENV=()
db_exists() {
  docker compose exec -T db psql -U odoo -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='${DB}'" | grep -q 1
}

# Before anything changes. The update stops here if the backup fails: the running version stays up.
if db_exists; then
  echo "Backing up ${DB}..."
  docker compose run --rm -T backup run update
fi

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
  # -u does not reach what a listed module depends on (payroll under payroll accounting, say): a dependency's
  # new tables would never be created. So every installed algharb module is updated too.
  installed=$(docker compose exec -T db psql -U odoo -d "${DB}" -tAc \
    "SELECT string_agg(name, ',') FROM ir_module_module WHERE name LIKE 'algharb\_%' AND state IN ('installed', 'to upgrade')")
  docker compose stop odoo || true
  odoo -d "${DB}" -i "${MODULES}" -u "${MODULES}${installed:+,${installed}}" --stop-after-init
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
  RUN_ENV=(-e DEMO_PASSWORD -e DEMO_DOMAIN -e DEMO_EDITION -e DEMO_BRAND)
  odoo_shell -d "${DB}" < "${SEED_FILE}"
  seeded || { echo "The demo data did not finish loading (see the [demo] lines above)." >&2; exit 1; }
fi

# PDFs: no freeze when several are asked for at once, and a shorter wait (see pdf_settings.sql).
# Odoo is stopped here: it reads this at start.
docker compose stop odoo || true
docker compose exec -T db psql -q -v ON_ERROR_STOP=1 -U odoo -d "${DB}" < pdf_settings.sql

docker compose up -d --remove-orphans

# Behind the edge proxy: give it a site block for the demo once (asked by the server's owner).
# The file is bind-mounted into the edge container, so it is appended to in place (same inode),
# validated inside the container, and restored if Caddy refuses it.
if [[ -n "${COMPOSE_FILE:-}" && -n "${EDGE_CADDYFILE:-}" && -n "${EDGE_CONTAINER:-}" && -f "${EDGE_CADDYFILE}" ]]; then
  if ! grep -qE "^${DEMO_DOMAIN//./\\.}[[:space:]]*\{" "${EDGE_CADDYFILE}"; then
    backup="${EDGE_CADDYFILE}.bak-$(date +%Y%m%d%H%M%S)"
    cp -p "${EDGE_CADDYFILE}" "${backup}"
    cat >> "${EDGE_CADDYFILE}" <<CADDY

# Algharb ERP demo (algharbtech-erp deploy/demo): container ${EDGE_ALIAS} on network ${EDGE_NETWORK}.
${DEMO_DOMAIN} {
	encode gzip
	reverse_proxy ${EDGE_ALIAS}:80
}
CADDY
    if docker exec "${EDGE_CONTAINER}" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 \
       && docker exec "${EDGE_CONTAINER}" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile; then
      echo "Added ${DEMO_DOMAIN} to ${EDGE_CADDYFILE} and reloaded ${EDGE_CONTAINER} (backup: ${backup})."
    else
      cat "${backup}" > "${EDGE_CADDYFILE}"
      echo "The edge proxy refused the new site block; ${EDGE_CADDYFILE} restored unchanged." >&2
      exit 1
    fi
  fi
fi
docker image prune -f >/dev/null
echo "Demo is up at https://${DEMO_DOMAIN}"
