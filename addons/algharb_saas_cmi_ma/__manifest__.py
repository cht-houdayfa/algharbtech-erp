{
    "name": "Algharb - Subscription card payments (CMI)",
    "version": "19.0.0.1.1",
    "summary": "Pay subscription invoices by card through CMI, with a public payment link per invoice",
    "description": """
Runs in the control database next to algharb_saas_ma. Each subscription invoice gets a public payment
page (link sent by email with the invoice) where the company pays by bank transfer or by card on CMI's
hosted 3-D Secure page. CMI's signed callback records the payment on the invoice, and a company
suspended for non-payment is reactivated at once.
""",
    "category": "Sales/Subscriptions",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["algharb_saas_ma", "algharb_cmi_ma"],
    "data": [
        "security/ir.model.access.csv",
        "data/cmi_data.xml",
        "views/cmi_views.xml",
    ],
    "post_init_hook": "post_init_hook",
    "installable": True,
}
