from odoo import fields, models


class HrEmployee(models.Model):
    _inherit = "hr.employee"

    ma_cnss_name = fields.Char(
        string="Name for CNSS",
        groups="hr.group_hr_user",
        help="Full name in Latin letters, as registered at the CNSS. Used in the "
        "Damancom declaration when the employee's name is written in Arabic.",
    )
