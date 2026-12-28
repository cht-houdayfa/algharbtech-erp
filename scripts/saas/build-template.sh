#!/usr/bin/env bash
# Builds the template database that every new company's database is copied from.
#
#   ODOO_BIN=/opt/odoo/odoo-bin ODOO_ARGS="--db_host=... --addons-path=..." scripts/saas/build-template.sh [name]
#
# The company is Moroccan before accounting is installed, so Odoo loads the Moroccan chart (l10n_ma).
# Rebuild it after module updates; existing companies are updated with "odoo-bin -u" as usual.
set -euo pipefail
NAME="${1:-algharb_template}"
ODOO_BIN="${ODOO_BIN:-odoo-bin}"
read -r -a ARGS <<< "${ODOO_ARGS:-}"
MODULES="${TEMPLATE_MODULES:-algharb_saas_tenant_ma,algharb_frontend_auth,algharb_push,algharb_l10n_ma,algharb_vat_ma,algharb_bank_ma,algharb_financial_ma,algharb_corporate_tax_ma,algharb_payment_delays_ma,algharb_collection_ma,algharb_currency_ma,algharb_customs_ma,algharb_assets_ma,algharb_sale_stock_ma,algharb_purchase_ma,algharb_approval_ma,algharb_crm_ma,algharb_payroll_account_ma,algharb_payroll_holidays_ma,algharb_import_ma,algharb_settings_ma,algharb_pos_ma,algharb_mrp_ma,algharb_project_ma,algharb_school_ma,algharb_school_portal_ma,algharb_school_hr_ma,algharb_attendance_ma,algharb_requests_ma}"

if [[ "$NAME" != *_* ]]; then
  echo "The template name must contain an underscore, so it can never be reached as a sub-domain." >&2
  exit 1
fi

"$ODOO_BIN" "${ARGS[@]}" -d "$NAME" -i base --without-demo=1 --stop-after-init --http-port=0
"$ODOO_BIN" shell "${ARGS[@]}" -d "$NAME" --no-http <<'PY'
company = env.company
company.write({"country_id": env.ref("base.ma").id, "currency_id": env.ref("base.MAD").id, "name": "Algharb template"})
env.ref("base.MAD").active = True
env.cr.commit()
PY
"$ODOO_BIN" "${ARGS[@]}" -d "$NAME" -i "$MODULES" --load-language=ar_001,fr_FR --without-demo=1 --stop-after-init --http-port=0
"$ODOO_BIN" shell "${ARGS[@]}" -d "$NAME" --no-http <<'PY'
# No mail server, no scheduled job runs in the template itself.
env["ir.cron"].search([]).write({"active": False})
env.cr.commit()
print("chart:", env.company.chart_template, "modules:", env["ir.module.module"].search_count([("state", "=", "installed")]))
PY
echo "Template $NAME ready."
