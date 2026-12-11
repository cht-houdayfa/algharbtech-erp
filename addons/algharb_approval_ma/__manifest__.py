{
    "name": "Algharb - Morocco Approvals",
    "version": "19.0.0.2.0",
    "summary": "Approval of purchase orders above an amount, from the Algharb web frontend",
    "description": """
Purchase orders above an amount wait for a purchase manager before they are sent to the supplier,
using Odoo's own two-step validation. The frontend gets an approvals inbox, approve and reject with a
reason (kept in the order's history), and the amount setting. Purchase managers are notified on their
phones when an order waits for them, and the buyer when it is approved or rejected.
""",
    "category": "Inventory/Purchase",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["algharb_purchase_ma", "algharb_push"],
    "installable": True,
}
