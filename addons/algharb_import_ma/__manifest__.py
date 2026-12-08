{
    "name": "Algharb - Import contacts, products, employees and opening balances",
    "version": "19.0.0.3.0",
    "summary": "Bring a company's customers, suppliers, products and opening stock from Excel or CSV",
    "description": """
Reads an Excel (.xlsx) or CSV file whose columns are named in Arabic, French or English, checks every
row (ICE, email, VAT rate, prices, quantities, duplicates) and shows a preview before anything is
written. The import then creates or updates contacts (matched by ICE, then name) and products (matched
by reference, then barcode, then name), sets the Moroccan sale and purchase taxes and records opening
stock as a standard inventory adjustment. Rows with errors are skipped; each row is imported on its own,
with the user's own access rights.

Opening balances: the trial balance at the start date and, optionally, the unpaid customer invoices and
supplier bills behind it become one posted opening entry (Odoo's own company opening entry, dated the day
before the start). Customer and supplier balances are split per document and partner so later payments can
be matched with them; the totals must agree with the trial balance. Accounts are found from 4, 6 or 8 digit
codes; any difference goes to the unaffected earnings account. Accounting administrators only.

Employees (when HR is installed): CIN, CNSS number, hire date, contract type (CDI, CDD, ANAPEC...),
monthly base salary, marital status and children (used by the payslips), department, RIB. Matched by CIN,
then CNSS number, then name. HR managers only, since the file holds salaries.
""",
    "category": "Productivity",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["algharb_stock_ma"],
    "external_dependencies": {"python": ["openpyxl"]},
    "data": [],
    "installable": True,
}
