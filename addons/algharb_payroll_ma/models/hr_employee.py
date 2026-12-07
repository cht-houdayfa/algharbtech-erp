from odoo import fields, models


class HrEmployee(models.Model):
    _inherit = "hr.employee"

    ma_cnss_name = fields.Char(
        string="Name for CNSS",
        groups="hr.group_hr_user",
        help="Full name in Latin letters, as registered at the CNSS. Used in the "
        "Damancom declaration when the employee's name is written in Arabic.",
    )
    ma_seniority_date = fields.Date(
        string="Seniority Date",
        groups="hr.group_hr_user",
        help="Start of the service counted for the seniority bonus. Empty: the start of the first contract.",
    )

    def _algharb_seniority_start(self):
        self.ensure_one()
        if self.ma_seniority_date:
            return self.ma_seniority_date
        starts = self.version_ids.filtered("contract_date_start").mapped("contract_date_start")
        return min(starts) if starts else False
