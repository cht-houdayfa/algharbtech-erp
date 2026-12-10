{
    "name": "Algharb - Manufacturing",
    "version": "19.0.0.1.0",
    "summary": "Bills of materials and manufacturing orders for the Algharb web frontend, on top of Odoo's Manufacturing",
    "description": """
A small API over Odoo's own Manufacturing for the Algharb frontend: bills of materials (the components
and quantities to make a product, with the cost they add up to), manufacturing orders taken from a bill
of materials in a warehouse, the components to consume with what is in stock, and producing all or part
of an order (the rest stays as a backorder): components are consumed from stock (tracked components by
lot, first to expire first, expired lots never used), the finished product enters stock with its lot
or serial numbers, and its cost is the cost of the components plus an optional extra cost per unit
(labour, energy). Stock moves and valuation are Odoo's own; everything runs with Odoo's Manufacturing rights.
""",
    "category": "Manufacturing/Manufacturing",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["mrp_account", "algharb_stock_ma"],
    "data": [],
    "installable": True,
}
