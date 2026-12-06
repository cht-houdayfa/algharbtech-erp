{
    "name": "Algharb - Morocco Accounting & Tax",
    "version": "19.0.0.1.0",
    "summary": "Moroccan company identifiers (ICE, IF, RC, TP, CNSS)",
    "category": "Accounting/Localizations",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["account", "l10n_ma"],
    "data": [
        "views/res_partner_views.xml",
    ],
    "post_init_hook": "post_init_hook",
    "installable": True,
}
