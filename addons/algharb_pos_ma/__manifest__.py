{
    "name": "Algharb - Point of Sale",
    "version": "19.0.0.3.0",
    "summary": "Shop till for the Algharb web frontend, on top of Odoo's own Point of Sale",
    "description": """
A small API over Odoo's Point of Sale for the Algharb frontend: tills (one per shop, each selling from a
warehouse), opening a session with the cash in the drawer, selling products paid in cash (with change)
or by card, the receipt with the company's legal identifiers and the VAT per rate, and closing the
session with the counted cash (the Z report: sales per payment method and VAT). Lots of tracked products
are taken first to expire first (expired lots never sold); a customer can be put on the sale and invoiced;
sales on credit go on the customer's account, paid back in
parts at the till; products can be sold by weight and sorted in categories;
products brought back are refunded from the receipt; cash can be put in or taken out of the drawer. Orders, stock moves
and accounting entries are Odoo's own; everything runs with Odoo's Point of Sale rights.
""",
    "category": "Sales/Point of Sale",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["point_of_sale", "algharb_l10n_ma", "algharb_stock_ma"],
    "data": ["security/ir.model.access.csv", "security/security.xml"],
    "installable": True,
}
