{
    "name": "Algharb - Morocco Payment Delays",
    "version": "19.0.0.1.0",
    "summary": "Legal payment terms, late-payment fines and the quarterly payment delays declaration (law 69-21)",
    "category": "Accounting/Localizations",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["account", "algharb_l10n_ma", "mail"],
    "data": [
        "security/ir.model.access.csv",
        "security/security.xml",
        "views/algharb_payment_delay_views.xml",
        "report/payment_delay_report.xml",
    ],
    "installable": True,
}
