{
    "name": "Algharb - Morocco Purchases",
    "version": "19.0.0.3.0",
    "summary": "Purchase orders, receipts and vendor bills for the Algharb web frontend",
    "description": """
Purchase orders from the Algharb frontend: free-text or product lines, confirmation, receipt of the
goods into stock (Odoo's own receipt, validated in full) and the vendor bill created from the order,
with the supplier's invoice number and date that the VAT deduction statement needs; and the
supplier credit note of goods returned to the supplier; and replenishment: the products each warehouse
must order (minimum quantities, forecasts below zero), ordered as one request for quotation per supplier.
""",
    "category": "Inventory/Purchase",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["purchase_stock", "algharb_l10n_ma", "algharb_stock_ma"],
    "data": ["data/product_data.xml"],
    "installable": True,
}
