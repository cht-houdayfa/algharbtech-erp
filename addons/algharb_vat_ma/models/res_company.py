from odoo import fields, models


class ResCompany(models.Model):
    _inherit = "res.company"

    ma_vat_regime = fields.Selection(
        [("cash", "Cash basis (encaissement)"), ("accrual", "Invoice basis (débit)")],
        string="VAT Regime", default="cash", required=True,
        help="Cash basis: VAT is due when customers pay. Invoice basis: when the invoice is issued.",
    )
    ma_vat_periodicity = fields.Selection(
        [("monthly", "Monthly"), ("quarterly", "Quarterly")],
        string="VAT Return Frequency", default="monthly", required=True,
    )
    ma_vat_prorata = fields.Integer(
        string="Deduction Prorata (%)", default=100,
        help="Share of purchase VAT the company may deduct (100 unless partially liable).",
    )
