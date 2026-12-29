from odoo import api, fields, models


class HrLeaveType(models.Model):
    _inherit = "hr.leave.type"

    algharb_annual = fields.Boolean(
        string="Counts As Annual Leave", help="Days taken with this type come out of the annual leave balance.")

    @api.model
    def _algharb_mark_annual(self):
        paid = self.env.ref("hr_holidays.leave_type_paid_time_off", raise_if_not_found=False)
        if paid:
            paid.sudo().algharb_annual = True
