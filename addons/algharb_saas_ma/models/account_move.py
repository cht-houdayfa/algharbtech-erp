from odoo import fields, models


class AccountMove(models.Model):
    _inherit = "account.move"

    algharb_tenant_id = fields.Many2one("algharb.saas.tenant", "Subscription", index="btree_not_null", copy=False)
