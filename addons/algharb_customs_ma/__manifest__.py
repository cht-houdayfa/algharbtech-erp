{
    "name": "Algharb - Morocco Import Customs",
    "version": "19.0.0.1.0",
    "summary": "Customs clearance of imports (DUM): duties and import VAT billed to customs, duties spread into stock cost",
    "description": """
Records the customs clearance (DUM) of a received import purchase order: a bill to the customs
administration (ADII) with the import duty, transit fees and the import VAT, deductible once paid,
then Odoo's landed costs spread the duty and fees over the received products by value, so the
average cost (CMUP) of the goods includes them.
""",
    "category": "Inventory/Purchase",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["stock_landed_costs", "algharb_purchase_ma"],
    "data": ["data/customs_data.xml"],
    "post_init_hook": "post_init_hook",
    "installable": True,
}
