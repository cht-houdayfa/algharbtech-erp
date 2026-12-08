{
    "name": "Algharb - Morocco VAT Return",
    "version": "19.0.0.2.0",
    "summary": "Moroccan VAT return and SIMPL-TVA deductions statement (EDI)",
    "category": "Accounting/Localizations",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["account", "algharb_l10n_ma", "mail"],
    "data": [
        "security/ir.model.access.csv",
        "security/security.xml",
        "views/algharb_vat_return_views.xml",
        "views/res_company_views.xml",
    ],
    "installable": True,
}
