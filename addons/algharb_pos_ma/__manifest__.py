{
    "name": "Algharb - Point of Sale",
    "version": "19.0.0.1.0",
    "summary": "Shop till for the Algharb web frontend, on top of Odoo's own Point of Sale",
    "description": """
A small API over Odoo's Point of Sale for the Algharb frontend: tills (one per shop, each selling from a
warehouse), opening a session with the cash in the drawer, selling products paid in cash (with change)
or by card, the receipt with the company's legal identifiers and the VAT per rate, and closing the
session with the counted cash (the Z report: sales per payment method and VAT). Orders, stock moves
and accounting entries are Odoo's own; everything runs with Odoo's Point of Sale rights.
""",
    "category": "Sales/Point of Sale",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["point_of_sale", "algharb_l10n_ma", "algharb_stock_ma"],
    "data": [],
    "installable": True,
}
