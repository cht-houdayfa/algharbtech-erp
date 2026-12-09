{
    "name": "Algharb - Inventory for the frontend",
    "version": "19.0.0.3.0",
    "summary": "Stock overview, low-stock alerts, quantity adjustment and stock moves for the Algharb frontend",
    "description": """
Small API over Odoo's own inventory for the Algharb frontend: a product list with quantity on hand,
forecast, minimum quantity and stock value; low-stock and out-of-stock filters; setting the counted
quantity (a standard inventory adjustment); the minimum quantity (a standard reordering rule); and the
latest stock moves of a product; receipts and deliveries to validate in part (with a backorder for
the rest) or in full, their delivery slip, and returns to suppliers or from customers. Everything runs with Odoo's own inventory rights.
""",
    "category": "Inventory/Inventory",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["stock", "algharb_l10n_ma"],
    "data": [],
    "installable": True,
}
