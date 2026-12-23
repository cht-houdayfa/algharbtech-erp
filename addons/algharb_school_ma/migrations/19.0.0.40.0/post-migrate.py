from odoo import SUPERUSER_ID, api


def migrate(cr, version):
    """The Arabic wording of the fee reminder changed. The email's text lives in a view, whose existing translation a
    plain upgrade keeps: load the module's translations again."""
    env = api.Environment(cr, SUPERUSER_ID, {})
    env["ir.module.module"].search([("name", "=", "algharb_school_ma")])._update_translations(overwrite=True)
