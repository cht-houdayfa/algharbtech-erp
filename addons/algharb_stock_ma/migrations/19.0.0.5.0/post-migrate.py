from odoo import SUPERUSER_ID, api


def migrate(cr, version):
    """Databases that already track lots also print them, with expiry dates, on slips and invoices."""
    env = api.Environment(cr, SUPERUSER_ID, {})
    if env["product.template"].search_count([("tracking", "!=", "none")], limit=1):
        env["product.product"]._algharb_enable_lots()
