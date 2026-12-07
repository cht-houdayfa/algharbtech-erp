from datetime import date, datetime

from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestPayslipTimeOff(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids |= cls.env.ref("hr.group_hr_manager") | cls.env.ref("hr_holidays.group_hr_holidays_manager")
        cls.calendar = cls.env["resource.calendar"].create({
            "name": "44 h, Monday to Saturday",
            "tz": "Africa/Casablanca",
            "attendance_ids": [
                (0, 0, {"name": str(day), "dayofweek": str(day), "hour_from": 8, "hour_to": 16, "day_period": "morning"})
                for day in range(5)
            ] + [(0, 0, {"name": "Sat", "dayofweek": "5", "hour_from": 8, "hour_to": 12, "day_period": "morning"})],
        })
        cls.employee = cls.env["hr.employee"].create({
            "name": "Hamza", "wage": 9550, "tz": "Africa/Casablanca", "resource_calendar_id": cls.calendar.id,
        })
        cls.type_unpaid = cls.env.ref("hr_holidays.leave_type_unpaid")
        cls.type_sick = cls.env.ref("hr_holidays.leave_type_sick_time_off")
        cls.type_paid = cls.env["hr.leave.type"].create({
            "name": "Family event", "requires_allocation": False, "leave_validation_type": "no_validation",
        })
        cls.type_unpaid.leave_validation_type = "no_validation"
        cls.type_sick.leave_validation_type = "no_validation"

    def _leave(self, leave_type, start, end):
        leave = self.env["hr.leave"].create({
            "employee_id": self.employee.id, "holiday_status_id": leave_type.id,
            "request_date_from": start, "request_date_to": end,
        })
        if leave.state != "validate":
            leave.action_approve()
        return leave

    def test_treatments(self):
        self.assertEqual(self.type_unpaid.ma_payroll_treatment, "unpaid")
        self.assertEqual(self.type_sick.ma_payroll_treatment, "sick")
        self.assertEqual(self.type_paid.ma_payroll_treatment, "paid")

    def test_payslip_reads_time_off(self):
        self._leave(self.type_unpaid, date(2026, 11, 2), date(2026, 11, 3))  # Mon-Tue: 16 h
        self._leave(self.type_sick, date(2026, 11, 9), date(2026, 11, 14))  # Mon-Sat: 44 h
        self._leave(self.type_paid, date(2026, 11, 20), date(2026, 11, 20))  # Fri: 8 h
        slip = self.env["algharb.payslip"].create({
            "employee_id": self.employee.id, "date_from": date(2026, 11, 1), "date_to": date(2026, 11, 30),
        })
        # November 2026 on this schedule: 21 weekdays x 8 h + 4 Saturdays x 4 h = 184 h.
        self.assertAlmostEqual(slip.unpaid_hours, round(16 / 184 * 191, 2))
        self.assertAlmostEqual(slip.sick_hours, round(44 / 184 * 191, 2))
        self.assertEqual(slip.paid_leave_days, 1)
        self.assertEqual(slip.cnss_days, 26 - round((16 + 44) / 184 * 26))
        hourly = 9550 / 191
        self.assertAlmostEqual(slip.absence_amount, round(hourly * (slip.unpaid_hours + slip.sick_hours), 2), 2)
        self.assertAlmostEqual(slip.gross, 9550 - slip.absence_amount, 2)

    def test_reload(self):
        slip = self.env["algharb.payslip"].create({
            "employee_id": self.employee.id, "date_from": date(2026, 12, 1), "date_to": date(2026, 12, 31),
        })
        self.assertEqual(slip.unpaid_hours, 0)
        self._leave(self.type_unpaid, date(2026, 12, 7), date(2026, 12, 7))
        slip.action_load_time_off()
        self.assertGreater(slip.unpaid_hours, 0)
        self.assertLess(slip.cnss_days, 26)
