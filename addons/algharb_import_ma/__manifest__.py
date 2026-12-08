{
    "name": "Algharb - Import contacts and products",
    "version": "19.0.0.1.0",
    "summary": "Bring a company's customers, suppliers, products and opening stock from Excel or CSV",
    "description": """
Reads an Excel (.xlsx) or CSV file whose columns are named in Arabic, French or English, checks every
row (ICE, email, VAT rate, prices, quantities, duplicates) and shows a preview before anything is
written. The import then creates or updates contacts (matched by ICE, then name) and products (matched
by reference, then barcode, then name), sets the Moroccan sale and purchase taxes and records opening
stock as a standard inventory adjustment. Rows with errors are skipped; each row is imported on its own,
with the user's own access rights.
""",
    "category": "Productivity",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["algharb_stock_ma"],
    "external_dependencies": {"python": ["openpyxl"]},
    "data": [],
    "installable": True,
}
