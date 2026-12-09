{
    "name": "Algharb - Morocco Financial Statements",
    "version": "19.0.0.2.0",
    "summary": "Moroccan balance sheet (Bilan) and income statement (CPC), modèle normal",
    "category": "Accounting/Localizations",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["account", "algharb_l10n_ma", "mail"],
    "data": [
        "security/ir.model.access.csv",
        "security/security.xml",
        "views/algharb_financial_statement_views.xml",
        "report/financial_statement_report.xml",
    ],
    "installable": True,
}
