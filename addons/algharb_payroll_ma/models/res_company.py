from odoo import fields, models


class ResCompany(models.Model):
    _inherit = "res.company"

    ma_dgi_commune_code = fields.Char(
        string="DGI Commune Code", help="Code of the company's commune in the DGI list, e.g. 141.01.01.",
    )
    ma_representative_last_name = fields.Char(string="Legal Representative Last Name")
    ma_representative_first_name = fields.Char(string="Legal Representative First Name")
    ma_representative_cin = fields.Char(string="Legal Representative CIN")
