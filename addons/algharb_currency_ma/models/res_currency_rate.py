from odoo import fields, models


class ResCurrencyRate(models.Model):
    _inherit = "res.currency.rate"

    algharb_source = fields.Selection(
        [("bam", "Bank Al-Maghrib"), ("manual", "Entered by hand")], string="Rate Source", readonly=True,
        help="Where the rate came from: Bank Al-Maghrib's daily reference rate, or typed by a user.")
