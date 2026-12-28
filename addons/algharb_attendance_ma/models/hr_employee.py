from odoo import fields, models


class HrEmployee(models.Model):
    _inherit = "hr.employee"

    algharb_schedule_id = fields.Many2one("algharb.attendance.schedule", "Working hours",
                                          groups="hr.group_hr_user,algharb_attendance_ma.group_attendance_manager")

    def write(self, vals):
        result = super().write(vals)
        if "active" in vals and not vals["active"]:
            # Someone who left can no longer clock in from their phone.
            self.env["algharb.attendance.mobile"].sudo().search([("employee_id", "in", self.ids)])._algharb_disable()
        return result
