{
    "name": "Algharb - Morocco Corporate Income Tax",
    "version": "19.0.0.2.0",
    "summary": "Moroccan corporate income tax (IS), cotisation minimale, solidarity contribution and instalments",
    "category": "Accounting/Localizations",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["account", "algharb_l10n_ma", "algharb_financial_ma", "mail"],
    "data": [
        "security/ir.model.access.csv",
        "security/security.xml",
        "views/algharb_corporate_tax_views.xml",
        "report/corporate_tax_report.xml",
    ],
    "installable": True,
}
