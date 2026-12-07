{
    "name": "Algharb - SaaS subscriptions",
    "version": "19.0.0.1.0",
    "summary": "Self-service signup: one database per company, trial, plans, monthly invoices and suspension",
    "description": """
Runs in algharbtech's own database (the control database). The public signup page creates a company's
own database from a ready template (Moroccan chart, taxes, the Algharb modules), with a trial period.
Each plan has a monthly price and a number of users. A daily job turns trials into subscriptions,
issues the monthly invoices, suspends companies whose invoices stay unpaid after the grace period
and reactivates them once paid. The state and limits are pushed to each company's database.
""",
    "category": "Sales/Subscriptions",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["account", "mail", "algharb_l10n_ma"],
    "data": [
        "security/saas_security.xml",
        "security/ir.model.access.csv",
        "data/saas_data.xml",
        "views/saas_views.xml",
    ],
    "installable": True,
}
