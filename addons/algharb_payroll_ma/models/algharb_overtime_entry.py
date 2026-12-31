from odoo import fields, models


class AlgharbOvertimeEntry(models.Model):
    """Approved overtime, in hours at each rate, added to the hours the payslip pays."""
    _name = "algharb.overtime.entry"
    _inherit = "algharb.payroll.addition"
    _description = "Approved Overtime"

    hours_25 = fields.Float(string="Overtime +25% (hours)", digits=(6, 2))
    hours_50 = fields.Float(string="Overtime +50% (hours)", digits=(6, 2))
    hours_100 = fields.Float(string="Overtime +100% (hours)", digits=(6, 2))

    _hours_positive = models.Constraint(
        "CHECK(hours_25 >= 0 AND hours_50 >= 0 AND hours_100 >= 0)", "Hours cannot be negative.")
