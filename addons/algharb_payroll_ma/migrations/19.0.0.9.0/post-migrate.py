from datetime import date

from odoo import SUPERUSER_ID, api


def migrate(cr, version):
    """Finance law 2027: drafts already prepared for 2027 carry the 2026 income tax."""
    env = api.Environment(cr, SUPERUSER_ID, {})
    env["algharb.payslip"]._algharb_recompute_drafts(date(2027, 1, 1))
