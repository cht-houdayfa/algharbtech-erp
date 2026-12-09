from odoo import fields, models


class AccountMove(models.Model):
    _inherit = "account.move"

    algharb_customs_po_id = fields.Many2one(
        "purchase.order", string="Cleared Purchase Order", index="btree_not_null", readonly=True, copy=False,
        help="Import purchase order whose customs clearance (DUM) this bill to customs records.")
    algharb_dum = fields.Char(string="DUM Number", readonly=True, copy=False,
                              help="Customs declaration (Déclaration Unique de Marchandises).")
