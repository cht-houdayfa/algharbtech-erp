from odoo import api, fields, models


class HrLeaveType(models.Model):
    _inherit = "hr.leave.type"

    ma_payroll_treatment = fields.Selection(
        [("paid", "Paid"), ("unpaid", "Unpaid"), ("sick", "Sick Leave")],
        string="Payslip Treatment",
        compute="_compute_ma_payroll_treatment", store=True, readonly=False, precompute=True, required=True,
        help="How the Moroccan payslip handles this time off. Paid: the salary is maintained "
        "(annual leave, family events). Unpaid: withheld from the base salary. Sick leave: withheld "
        "like an unpaid absence, the CNSS pays daily allowances from the 4th day.",
    )

    @api.depends("unpaid")
    def _compute_ma_payroll_treatment(self):
        for leave_type in self:
            if leave_type.unpaid:
                leave_type.ma_payroll_treatment = "unpaid"
            elif not leave_type.ma_payroll_treatment or leave_type.ma_payroll_treatment == "unpaid":
                leave_type.ma_payroll_treatment = "paid"
