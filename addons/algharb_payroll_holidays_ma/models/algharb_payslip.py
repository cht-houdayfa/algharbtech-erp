from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from odoo import api, models
from odoo.exceptions import UserError

from odoo.addons.algharb_payroll_ma.lib.ma_payroll import MONTHLY_HOURS, declared_days


class AlgharbPayslip(models.Model):
    _inherit = "algharb.payslip"

    @api.model
    def _employee_inputs(self, employee, date_to=None, date_from=None):
        values = super()._employee_inputs(employee, date_to, date_from)
        date_to = date_to or self._default_period()[1]
        date_from = date_from or date_to.replace(day=1)
        values.update(self._algharb_time_off(employee, date_from, date_to))
        return values

    @api.model
    def _algharb_time_off(self, employee, date_from, date_to):
        """Paid days, unpaid and sick hours from the validated time off of the period.

        Hours are converted to the legal month: the share of the employee's own
        schedule that was off, times 191 h, so a 40 h or a 44 h week gives the
        same withholding for the same absence.
        """
        employee = employee.sudo()
        tz = ZoneInfo(employee.tz or "UTC")
        start = datetime.combine(date_from, time.min, tzinfo=tz)
        end = datetime.combine(date_to + timedelta(days=1), time.min, tzinfo=tz)
        scheduled = employee._get_work_days_data_batch(start, end, compute_leaves=False)[employee.id]["hours"]

        def taken(treatment):
            domain = [("time_type", "=", "leave"), ("holiday_id", "!=", False),
                      ("holiday_id.holiday_status_id.ma_payroll_treatment", "=", treatment)]
            return employee._get_leave_days_data_batch(start, end, domain=domain)[employee.id]

        def legal_hours(hours):
            return round(hours / scheduled * float(MONTHLY_HOURS), 2) if scheduled else 0.0

        unpaid = legal_hours(taken("unpaid")["hours"])
        sick = legal_hours(taken("sick")["hours"])
        return {
            "paid_leave_days": taken("paid")["days"],
            "unpaid_hours": unpaid,
            "sick_hours": sick,
            "cnss_days": declared_days(unpaid + sick),
        }

    def action_load_time_off(self):
        if any(slip.state == "done" for slip in self):
            raise UserError(self.env._("A validated payslip cannot be modified. Reset it to draft first."))
        for slip in self:
            slip.write(self._algharb_time_off(slip.employee_id, slip.date_from, slip.date_to))
