{
    "name": "Algharb - Sales deliveries for the frontend",
    "version": "19.0.0.2.0",
    "summary": "Shows and validates the deliveries of a sales order from the Algharb frontend",
    "description": """
Bridge between Algharb Sales and Odoo's sale_stock: a confirmed order with tracked products creates a
delivery in Odoo; these methods let the frontend show it and validate it in full, which takes the
quantities out of stock.
""",
    "category": "Inventory/Inventory",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["algharb_sale_ma", "algharb_stock_ma", "sale_stock"],
    "data": [],
    "installable": True,
    "auto_install": True,
}
