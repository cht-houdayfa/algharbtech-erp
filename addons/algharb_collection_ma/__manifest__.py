{
    "name": "Algharb - Morocco Receivables Collection",
    "version": "19.0.0.1.0",
    "summary": "Customer receivables ageing, reminder levels by email in the customer's language and payment promises",
    "category": "Accounting/Localizations",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["account", "algharb_l10n_ma", "mail"],
    "data": [
        "security/ir.model.access.csv",
        "security/security.xml",
        "data/mail_template.xml",
        "views/algharb_collection_views.xml",
    ],
    "installable": True,
}
