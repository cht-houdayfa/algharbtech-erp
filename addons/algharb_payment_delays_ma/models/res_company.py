from odoo import fields, models


class ResCompany(models.Model):
    _inherit = "res.company"

    algharb_policy_rate = fields.Float(
        string="Bank Al-Maghrib Policy Rate (%)", default=2.25, digits=(5, 2),
        help="Rate of the first month of a late-payment fine. Update it when Bank Al-Maghrib changes its policy rate.",
    )
