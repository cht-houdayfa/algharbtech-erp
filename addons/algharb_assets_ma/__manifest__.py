{
    "name": "Algharb - Morocco Fixed Assets",
    "version": "19.0.0.1.0",
    "summary": "Fixed assets register and depreciation (straight-line and declining balance, CGI art. 10)",
    "description": """
Fixed assets register for Moroccan companies: asset categories on the PCGM accounts (2xxx, 28xx, 619xx),
assets created from vendor bill lines booked as fixed assets (VAT on fixed assets, line 163/160),
or brought over from earlier books with the depreciation already booked; yearly depreciation schedules
from the first day of the month of acquisition, straight-line or declining balance (coefficients 1.5/2/3,
switch to straight-line), the year's depreciation entry (619 / 28), and disposals (VNA 651, proceeds 751).
Passenger cars: the share of depreciation above the deductible cap is shown for the corporate tax.
""",
    "category": "Accounting/Accounting",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["account", "algharb_l10n_ma"],
    "data": [
        "security/ir.model.access.csv",
        "security/security.xml",
        "data/asset_data.xml",
    ],
    "post_init_hook": "post_init_hook",
    "installable": True,
}
