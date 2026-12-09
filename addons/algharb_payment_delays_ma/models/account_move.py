from odoo import fields, models


class AccountMove(models.Model):
    _inherit = "account.move"

    algharb_payment_disputed = fields.Boolean(
        string="Disputed (payment delays)", copy=False, tracking=True,
        help="A bill disputed in court: no late-payment fine until the final judgment.",
    )
