from odoo import fields, models


class ResCompany(models.Model):
    _inherit = "res.company"

    algharb_school_cmi_client_id = fields.Char("CMI Merchant ID", groups="base.group_system")
    algharb_school_cmi_store_key = fields.Char("CMI Store Key", groups="base.group_system")
    algharb_school_cmi_live = fields.Boolean("CMI Live Platform", groups="base.group_system",
                                             help="Off: CMI's test platform. On: real card payments.")
