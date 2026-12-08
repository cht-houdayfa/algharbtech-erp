from odoo.exceptions import AccessError, UserError
from odoo.tests import TransactionCase, new_test_user, tagged


@tagged("post_install", "-at_install")
class TestPayrollApi(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.manager = new_test_user(cls.env, login="payroll_manager", groups="base.group_user,hr.group_hr_manager")
        cls.Payslip = cls.env["algharb.payslip"].with_user(cls.manager)
        cls.env["hr.employee"].create({"name": "Amine", "wage": 10000, "marital": "married", "children": 2, "job_title": "Comptable"})
        cls.env["hr.employee"].create({"name": "Sara", "wage": 5000})
        cls.env["hr.employee"].create({"name": "No Wage"})

    def test_month_flow(self):
        month = self.Payslip.algharb_month(2026, 11)
        self.assertEqual((month["date_from"], month["date_to"]), ("2026-11-01", "2026-11-30"))
        self.assertEqual(month["rows"], [])
        self.assertIn("No Wage", month["missing_wage"])
        self.assertGreaterEqual(month["counts"]["to_create"], 2)
        created = self.Payslip.algharb_generate_month(2026, 11)
        self.assertGreaterEqual(created, 2)
        self.assertEqual(self.Payslip.algharb_generate_month(2026, 11), 0)
        month = self.Payslip.algharb_month(2026, 11)
        amine = next(r for r in month["rows"] if r["employee"] == "Amine")
        self.assertEqual((amine["job"], amine["state"], amine["gross"]), ("Comptable", "draft", 10000))
        self.assertAlmostEqual(month["totals"]["gross"], sum(r["gross"] for r in month["rows"]))

        slip = self.Payslip.browse(amine["id"])
        detail = slip.algharb_set_inputs({"overtime_hours_25": 10, "bonuses": 500, "unpaid_hours": 16, "ignored": 1})
        self.assertEqual(detail["inputs"]["overtime_hours_25"], 10)
        self.assertLess(detail["inputs"]["cnss_days"], 26)  # absence lowers the days declared
        self.assertGreater(detail["amounts"]["overtime_amount"], 0)
        self.assertGreater(detail["amounts"]["absence_amount"], 0)
        with self.assertRaises(UserError):
            slip.algharb_set_inputs({"bonuses": -1})

        validated = self.Payslip.algharb_validate_month(2026, 11)
        self.assertGreaterEqual(validated, 2)
        with self.assertRaises(UserError):
            slip.algharb_set_inputs({"bonuses": 100})
        slip.algharb_reset()
        self.assertEqual(slip.state, "draft")
        slip.algharb_validate()
        month = self.Payslip.algharb_month(2026, 11)
        self.assertEqual(month["counts"]["draft"], 0)

    def test_rights(self):
        officer = new_test_user(self.env, login="hr_officer_pay", groups="base.group_user,hr.group_hr_user")
        with self.assertRaises(AccessError):
            self.env["algharb.payslip"].with_user(officer).algharb_month(2026, 11)
