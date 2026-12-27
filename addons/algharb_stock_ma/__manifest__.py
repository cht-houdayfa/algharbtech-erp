{
    "name": "Algharb - Inventory for the frontend",
    "version": "19.0.0.8.0",
    "summary": "Stock overview, low-stock alerts, quantity adjustment and stock moves for the Algharb frontend",
    "description": """
Small API over Odoo's own inventory for the Algharb frontend: a product list with quantity on hand,
forecast, minimum quantity and stock value; low-stock and out-of-stock filters; setting the counted
quantity (a standard inventory adjustment); the minimum quantity (a standard reordering rule); and the
latest stock moves of a product; receipts and deliveries to validate in part (with a backorder for
the rest) or in full, their delivery slip, and returns to suppliers or from customers; products
tracked by lot or serial number with expiry dates (lots typed on receipts, picked first-to-expire on
deliveries, expired lots refused), counted lot by lot, and the list of lots in stock with expiry alerts; several warehouses (created
here), stock per warehouse and transfers between warehouses; a picture per product.
Everything runs with Odoo's own inventory rights.
""",
    "category": "Inventory/Inventory",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["stock", "product_expiry", "algharb_l10n_ma"],
    "data": [],
    "installable": True,
}
