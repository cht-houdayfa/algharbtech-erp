# Algharbtech ERP — project rules

## Never modify Odoo core
- Never edit, patch or fork Odoo's source (the `odoo/` package or Odoo's own `addons/`).
  Odoo runs from the official image or an untouched checkout, outside this repository.
- Every feature lives in our own modules under `addons/` (prefix `algharb_`), using
  inheritance (`_inherit`, view `xpath`, `super()` overrides) only.
- If something seems to need a core change, find an extension point or ask first.
  This keeps security updates and version upgrades a drop-in replacement.

## Three languages everywhere
- Arabic (RTL), French and English for every module, screen and document.
- Odoo: English source strings, with `i18n/ar.po` and `i18n/fr.po` complete before merge.
- Frontend: keys in `frontend/src/i18n/dictionaries/{ar,fr,en}.json` must match
  (`npm run check:i18n`).

## Checks
- Payroll engine: `python3 -m unittest discover -s addons/algharb_payroll_ma/tests -t . -p "test_ma_*.py"`
- VAT engine: `python3 -m unittest discover -s addons/algharb_vat_ma/tests -t . -p "test_ma_*.py"`
- Financial statements engine: `python3 -m unittest discover -s addons/algharb_financial_ma/tests -t . -p "test_ma_*.py"`
- Corporate tax engine: `python3 -m unittest discover -s addons/algharb_corporate_tax_ma/tests -t . -p "test_ma_*.py"`
- Payment delays engine: `python3 -m unittest discover -s addons/algharb_payment_delays_ma/tests -t . -p "test_ma_*.py"`
- Receivables collection engine: `python3 -m unittest discover -s addons/algharb_collection_ma/tests -t . -p "test_ma_*.py"`
- Invoice total in words: `python3 -m unittest discover -s addons/algharb_l10n_ma/tests -t . -p "test_ma_*.py"` (needs num2words, an Odoo requirement, or those tests skip)
- Exchange rates (Bank Al-Maghrib) reader: `python3 -m unittest discover -s addons/algharb_currency_ma/tests -t . -p "test_ma_*.py"`
- Subscriptions helpers: `python3 -m unittest discover -s addons/algharb_saas_ma/tests -t . -p "test_ma_*.py"`
- Card payments (CMI signature): `python3 -m unittest discover -s addons/algharb_cmi_ma/tests -t . -p "test_ma_*.py"`
- Bank statements reader: `python3 -m unittest discover -s addons/algharb_bank_ma/tests -t . -p "test_ma_*.py"`
- Fixed assets depreciation engine: `python3 -m unittest discover -s addons/algharb_assets_ma/tests -t . -p "test_ma_*.py"`
- Attendance engine: `python3 -m unittest discover -s addons/algharb_attendance_ma/tests -t . -p "test_ma_*.py"`
- Leave rules: `python3 -m unittest discover -s addons/algharb_requests_ma/tests -t . -p "test_ma_*.py"`
- Data import reader: `python3 -m unittest discover -s addons/algharb_import_ma/tests -t . -p "test_ma_*.py"`
- School fees helpers (Massar code, sibling discount): `python3 -m unittest discover -s addons/algharb_school_ma/tests -t . -p "test_ma_*.py"`
- Odoo modules: install in Odoo 19 with `--test-enable --test-tags=/<module>`.
- Backups (retention rule): `bash deploy/demo/backup/test_retention.sh`
- Several PDFs at once (needs Docker, about 2 minutes): `bash deploy/demo/test_parallel_pdf.sh`
- Crew app (Android): in `mobile/crew-app`, `npm run check:i18n`, `npm run typecheck`, `npm test`; the APK is built by GitHub Actions (see docs/crew-app.md).
- Frontend: `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run build`, `npm run check:i18n` in `frontend/`.
