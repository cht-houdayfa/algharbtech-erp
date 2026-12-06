import re

from odoo import _, api, fields, models
from odoo.exceptions import ValidationError

ICE_PATTERN = re.compile(r"^\d{15}$")


class ResPartner(models.Model):
    _inherit = "res.partner"

    ma_ice = fields.Char("ICE", size=15, help="Common Company Identifier (15 digits)")
    ma_if = fields.Char("IF", help="Tax Identifier")
    ma_rc = fields.Char("RC", help="Trade Register number")
    ma_tp = fields.Char("TP", help="Professional Tax number")
    ma_cnss = fields.Char("CNSS No.", help="Social Security (CNSS) affiliation number")

    @api.constrains("ma_ice")
    def _check_ma_ice(self):
        for partner in self:
            if partner.ma_ice and not ICE_PATTERN.match(partner.ma_ice):
                raise ValidationError(_("The ICE must contain exactly 15 digits."))
