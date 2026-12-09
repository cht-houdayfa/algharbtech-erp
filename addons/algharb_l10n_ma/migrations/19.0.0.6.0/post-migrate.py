from odoo import SUPERUSER_ID, api


def migrate(cr, version):
    # The total in words is customary on Moroccan invoices: print it for companies already set up.
    env = api.Environment(cr, SUPERUSER_ID, {})
    env["res.company"].search([("chart_template", "=", "ma")]).display_invoice_amount_total_words = True
