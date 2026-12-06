from odoo import fields, models


class AlgharbPayslipGenerate(models.TransientModel):
    _name = "algharb.payslip.generate"
    _description = "Generate Monthly Payslips"

    def _default_year(self):
        return fields.Date.context_today(self).year

    def _default_month(self):
        return str(fields.Date.context_today(self).month)

    year = fields.Integer(required=True, default=_default_year)
    month = fields.Selection(
        [(str(m), name) for m, name in enumerate(
            ["January", "February", "March", "April", "May", "June", "July",
             "August", "September", "October", "November", "December"], start=1)],
        required=True, default=_default_month,
    )

    def action_generate(self):
        self.ensure_one()
        ids = self.env["algharb.payslip"].generate_for_month(self.year, int(self.month))
        action = self.env["ir.actions.act_window"]._for_xml_id("algharb_payroll_ma.action_payslip")
        action["domain"] = [("id", "in", ids)]
        return action
