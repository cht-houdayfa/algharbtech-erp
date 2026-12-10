from odoo import fields, models

VAT_CHOICES = [("0", "Exempt"), ("10", "10%"), ("20", "20%")]


class ResCompany(models.Model):
    _inherit = "res.company"

    algharb_school_transport_fee = fields.Monetary(string="Monthly Transport Fee", currency_field="currency_id")
    algharb_school_canteen_fee = fields.Monetary(string="Monthly Canteen Fee", currency_field="currency_id")
    algharb_school_sibling_discount = fields.Float(
        string="Sibling Discount (%)", default=0.0,
        help="Discount on the tuition of the second child of a family and the next ones.",
    )
    algharb_school_vat_tuition = fields.Selection(
        VAT_CHOICES, string="VAT on Tuition and Registration", default="0",
        help="Private education is exempt from VAT (CGI art. 91).",
    )
    algharb_school_vat_transport = fields.Selection(
        VAT_CHOICES, string="VAT on Transport", default="0", help="To be confirmed by your chartered accountant.",
    )
    algharb_school_vat_canteen = fields.Selection(
        VAT_CHOICES, string="VAT on Canteen", default="0", help="To be confirmed by your chartered accountant.",
    )
