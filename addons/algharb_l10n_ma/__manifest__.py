{
    "name": "Algharb - Morocco Accounting & Tax",
    "version": "19.0.0.2.0",
    "summary": "Moroccan identifiers (ICE, IF, RC, TP, CNSS), 2026 taxes and compliant invoices",
    "category": "Accounting/Localizations",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["account", "l10n_ma"],
    "data": [
        "views/res_partner_views.xml",
        "views/account_move_views.xml",
        "views/report_invoice.xml",
    ],
    "post_init_hook": "post_init_hook",
    "installable": True,
}
