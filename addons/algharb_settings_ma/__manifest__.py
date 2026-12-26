{
    "name": "Algharb - Company settings and users",
    "version": "19.0.0.4.0",
    "summary": "Company profile, Moroccan identifiers, logo, users, roles and invitations for the Algharb frontend",
    "description": """
Settings screen of the Algharb frontend, for the company's administrators:

* Company profile: name, legal form, capital, address, contact details, logo and the Moroccan identifiers
  printed on invoices and declarations (ICE, IF, RC, TP, CNSS), plus the VAT and payroll declaration
  settings when those modules are installed.
* Users: list, invite by email with simple roles (administrator, accountant, sales, purchasing,
  stock, HR, school director, school secretary), change roles, deactivate and reactivate. Roles map to Odoo's own groups; the company always
  keeps at least one active administrator. The plan's user limit (algharb_saas_tenant_ma) still applies.
* Invitations: a signed Odoo signup token (auth_signup) that the frontend turns into a link where the new
  user chooses a password. The link is shown to the administrator, to share by email or messaging, and
  is emailed when an outgoing mail server is configured.
""",
    "category": "Hidden",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["auth_signup", "algharb_l10n_ma"],
    "data": [],
    "installable": True,
}
