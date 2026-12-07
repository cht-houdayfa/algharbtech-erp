{
    "name": "Algharb - Morocco Purchases",
    "version": "19.0.0.1.0",
    "summary": "Purchase orders, receipts and vendor bills for the Algharb web frontend",
    "description": """
Purchase orders from the Algharb frontend: free-text or product lines, confirmation, receipt of the
goods into stock (Odoo's own receipt, validated in full) and the vendor bill created from the order,
with the supplier's invoice number and date that the VAT deduction statement needs.
""",
    "category": "Inventory/Purchase",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["purchase_stock", "algharb_l10n_ma"],
    "data": ["data/product_data.xml"],
    "installable": True,
}
