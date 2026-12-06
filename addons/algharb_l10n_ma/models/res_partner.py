import re

from odoo import api, fields, models
from odoo.exceptions import ValidationError

ICE_PATTERN = re.compile(r"^\d{15}$")


class ResPartner(models.Model):
    _inherit = "res.partner"

    ma_ice = fields.Char("ICE", size=15, help="Identifiant Commun de l'Entreprise (15 chiffres)")
    ma_if = fields.Char("IF", help="Identifiant Fiscal")
    ma_rc = fields.Char("RC", help="Registre de Commerce")
    ma_tp = fields.Char("TP", help="Taxe Professionnelle")
    ma_cnss = fields.Char("N° CNSS")

    @api.constrains("ma_ice")
    def _check_ma_ice(self):
        for partner in self:
            if partner.ma_ice and not ICE_PATTERN.match(partner.ma_ice):
                raise ValidationError("L'ICE doit contenir exactement 15 chiffres.")
