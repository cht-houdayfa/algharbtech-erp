{
    "name": "Algharb - School parents' portal",
    "version": "19.0.0.24.0",
    "summary": "Parents follow their children (attendance, published marks, report cards) and pay school fees by card",
    "description": """
The school invites each family's guardian by email; the guardian chooses a password and signs in to the
parents' area of the web frontend (Odoo portal user, no internal access). There they see their children,
their absences and lateness, the marks and report cards of the terms the school has published, their
invoices, payments, receipts and statement, and pay what they owe by card on CMI's hosted 3-D Secure page
(the school's own CMI merchant account). CMI's signed callback records the payment on the invoice.
They also read their children's class diary and homework, the school's announcements, and write to the office.
""",
    "category": "Education",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["algharb_school_ma", "algharb_settings_ma", "algharb_cmi_ma", "algharb_push"],
    "data": [
        "security/security.xml",
        "security/ir.model.access.csv",
        "data/observation_cron.xml",
        "data/contract_cron.xml",
        "views/portal_views.xml",
    ],
    "installable": True,
}
