{
    "name": "Algharb - Morocco Bank Statements & Reconciliation",
    "version": "19.0.0.1.0",
    "summary": "Import Moroccan bank CSV statements and reconcile them with invoices and bills",
    "description": """
Odoo Community has bank statement lines but no reconciliation screen. This module imports the CSV
statements downloaded from Moroccan online banking (any column layout, French, English or Arabic headers,
debit and credit or a signed amount) without duplicates, suggests matching invoices and bills (amount,
number or reference in the label, partner), reconciles one or several of them, books bank fees and can
undo a reconciliation. The Algharb frontend uses these methods; an import wizard is also in Odoo.
""",
    "category": "Accounting/Localizations",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["account", "algharb_l10n_ma"],
    "data": [
        "security/ir.model.access.csv",
        "wizard/algharb_bank_import_views.xml",
    ],
    "installable": True,
}
