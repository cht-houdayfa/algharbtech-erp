# Subscriptions: one database per company

Algharb ERP is sold as a monthly subscription. Each customer company gets its own Odoo
database, reached only through its own sub-domain.

```
algharb.ma            -> Next.js public pages: /pricing, /signup, /login (asks for the company)
souk-pro.algharb.ma   -> Next.js app for the company "souk-pro" -> Odoo database "souk-pro"
control (no sub-domain needed by visitors) -> algharbtech's own ERP: plans, tenants, invoices
```

## Pieces

| Piece | Where | Role |
|---|---|---|
| `algharb_saas_ma` | control database only | Plans, subscribed companies, signup (copies the template), monthly invoices, suspension of unpaid companies after the grace period, daily cron. Menu *Subscriptions*. |
| `algharb_saas_tenant_ma` | every company database (in the template) | Refuses sign-in when the subscription is suspended or cancelled, enforces the plan's user limit, `/algharb/saas/status` for the login page. |
| `scripts/saas/build-template.sh` | ops | Builds `algharb_template`: Moroccan chart, MAD, all algharb modules, ar/fr loaded, crons off. Rebuild after module updates. |
| Frontend `lib/tenant.ts` | Next.js | Maps the sub-domain to the database and routes every Odoo call to it. |

The control database pushes each company's state, plan, user limit and trial end into the
company's `ir.config_parameter` (`algharb_saas.*`) whenever they change.

## Production setup

1. Odoo: `proxy_mode = True`, `dbfilter = ^%d$`, `list_db = False`. Odoo then serves a database
   only to requests whose host starts with its name. The Next.js server sends
   `X-Forwarded-Host: <db>.<root>` on each call.
2. DNS and TLS: wildcard `*.algharb.ma` to the Next.js server (wildcard certificate).
3. Build the template: `scripts/saas/build-template.sh algharb_template`.
4. Control database: create it from the template, install `algharb_saas_ma`, fill the company
   (ICE, IF, RC, bank account for transfers), check plans and prices under *Subscriptions*.
   Parameters: `algharb_saas.template_db`, `algharb_saas.trial_days` (14), `algharb_saas.grace_days` (15).
5. Signup user: a user with only the *Signup service* group and an API key
   (generate it as administrator; keys of ordinary users are limited to 90 days).
6. Next.js env: `TENANT_MODE=subdomain`, `ROOT_DOMAIN=algharb.ma`, `SAAS_CONTROL_DB`,
   `SAAS_SIGNUP_KEY`, `TRUST_PROXY=1` behind nginx.

## Billing cycle (daily cron in the control database)

- Trial ends -> state *active*, first invoice (plan price + 20% VAT, due in 15 days).
- Each month on the same day -> next invoice.
- An invoice unpaid past the grace period -> *suspended (unpaid)*; the company's users cannot sign
  in and their frontend keys are revoked. Paying (registering the payment in the control
  database) reactivates it at the next run. Manual suspensions are never lifted automatically.

Payment today is by bank transfer against the invoice. Card payment (CMI) can be added later.

## Local test

```
odoo-bin ... --db-filter='^%d$' --proxy-mode
TENANT_MODE=subdomain TENANT_PROTOCOL=http ROOT_DOMAIN=localhost:3100 SAAS_CONTROL_DB=control \
SAAS_SIGNUP_KEY=... ODOO_URL=http://localhost:8069 SESSION_SECRET=... npx next start -p 3100
```

Then open http://localhost:3100/fr/pricing; after signup you land on
http://<address>.localhost:3100 (Chromium resolves `*.localhost` to the local machine).
