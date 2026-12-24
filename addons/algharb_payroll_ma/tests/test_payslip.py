from datetime import date

from odoo.exceptions import AccessError, UserError, ValidationError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestPayslip(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.company = cls.env.company
        cls.Payslip = cls.env["algharb.payslip"]
        cls.amine = cls.env["hr.employee"].create({
            "name": "Amine", "wage": 10000, "marital": "married", "children": 2,
            "identification_id": "AB123456", "ssnid": "123456789",
        })
        cls.sara = cls.env["hr.employee"].create({"name": "Sara", "wage": 5000})
        cls.intern = cls.env["hr.employee"].create({"name": "Intern", "wage": 0})

    def test_inputs_and_amounts_from_employee(self):
        slip = self.Payslip.create({"employee_id": self.amine.id})
        self.assertEqual(slip.gross, 10000)
        self.assertEqual(slip.dependents, 3)  # spouse + 2 children
        self.assertEqual(slip.cnss_employee, 268.80)  # capped at 6 000
        self.assertEqual(slip.amo_employee, 226.00)
        self.assertAlmostEqual(slip.net, slip.gross - slip.cnss_employee - slip.amo_employee - slip.ir)
        self.assertAlmostEqual(
            slip.employer_total,
            slip.employer_cnss + slip.employer_amo + slip.employer_family + slip.employer_tfp,
        )
        self.assertAlmostEqual(slip.total_cost, slip.gross + slip.employer_total)

    def test_recompute_on_gross_change(self):
        slip = self.Payslip.create({"employee_id": self.sara.id})
        before = slip.ir
        slip.base_salary = 20000
        self.assertGreater(slip.ir, before)

    def test_generate_for_month_is_idempotent(self):
        ids = self.Payslip.generate_for_month(2026, 11)
        slips = self.Payslip.browse(ids)
        self.assertIn(self.amine, slips.employee_id)
        self.assertIn(self.sara, slips.employee_id)
        self.assertNotIn(self.intern, slips.employee_id)
        self.assertEqual(slips.mapped("date_from"), [date(2026, 11, 1)] * len(slips))
        self.assertEqual(set(slips.mapped("date_to")), {date(2026, 11, 30)})
        self.assertEqual(self.Payslip.generate_for_month(2026, 11), [])

    def test_validated_payslip_is_locked(self):
        slip = self.Payslip.create({"employee_id": self.sara.id})
        slip.action_validate()
        with self.assertRaises(UserError):
            slip.base_salary = 1
        with self.assertRaises(UserError):
            slip.unlink()
        slip.action_draft()
        slip.base_salary = 6000
        self.assertEqual(slip.gross, 6000)

    def test_constraints(self):
        with self.assertRaises(ValidationError):
            self.Payslip.create({"employee_id": self.sara.id, "dependents": 7})
        with self.assertRaises(ValidationError):
            self.Payslip.create({"employee_id": self.sara.id, "base_salary": -1})
        with self.assertRaises(ValidationError):
            self.Payslip.create({"employee_id": self.sara.id, "seniority_rate": 0.3})

    def test_salary_elements(self):
        self.amine.ma_seniority_date = date(2020, 6, 1)  # 6 years in Nov 2026: 10 %
        slip = self.Payslip.create({
            "employee_id": self.amine.id, "date_from": date(2026, 11, 1), "date_to": date(2026, 11, 30),
            "overtime_hours_25": 10, "bonuses": 500, "allowances_exempt": 500,
        })
        self.assertEqual(slip.seniority_rate, 0.10)
        self.assertEqual(slip.overtime_amount, 654.45)  # 10 000 / 191 x 1.25 x 10
        self.assertEqual(slip.seniority_amount, 1065.45)  # 10 % of (10 000 + 654.45)
        self.assertEqual(slip.gross, 12219.90)
        self.assertAlmostEqual(slip.net_paid, slip.net + 500)
        self.assertAlmostEqual(slip.amo_employee, round(12219.90 * 0.0226, 2))  # exempt allowances excluded

    def test_seniority_from_first_contract(self):
        self.sara.version_id.contract_date_start = date(2024, 1, 15)
        slip = self.Payslip.create({"employee_id": self.sara.id, "date_from": date(2026, 11, 1),
                                    "date_to": date(2026, 11, 30)})
        self.assertEqual(slip.seniority_rate, 0.05)

    def test_report_renders(self):
        slip = self.Payslip.create({"employee_id": self.amine.id})
        html, _ = self.env["ir.actions.report"]._render_qweb_html(
            "algharb_payroll_ma.report_payslip", slip.ids,
        )
        self.assertIn(b"AB123456", html)

    def test_non_manager_has_no_access(self):
        user = self.env["res.users"].create({
            "name": "Officer", "login": "officer_payroll",
            "group_ids": [(6, 0, [self.env.ref("hr.group_hr_user").id])],
        })
        with self.assertRaises(AccessError):
            self.Payslip.with_user(user).search([])

    def _slip(self, year, month=1):
        return self.Payslip.create({"employee_id": self.amine.id, "date_from": date(year, month, 1),
                                    "date_to": date(year, month, 28), "base_salary": 12000, "seniority_rate": 0,
                                    "dependents": 2})

    def test_income_tax_follows_the_year_of_the_period(self):
        self.assertAlmostEqual(self._slip(2026, 12).ir, 971.40)
        slip = self._slip(2027)
        self.assertAlmostEqual(slip.ir, 454.73)
        slip.write({"date_from": date(2026, 10, 1), "date_to": date(2026, 10, 31)})
        self.assertAlmostEqual(slip.ir, 971.40)

    def _store_old_tax(self, slips):
        """Payslips as an earlier version of the module left them, with the 2026 tax."""
        slips.flush_recordset()
        self.env.cr.execute("UPDATE algharb_payslip SET ir = 971.40 WHERE id IN %s", [tuple(slips.ids)])
        slips.invalidate_recordset()

    def test_upgrade_recomputes_the_drafts_of_2027_only(self):
        december, january, february = self._slip(2026, 12), self._slip(2027, 1), self._slip(2027, 2)
        february.action_validate()
        self._store_old_tax(december | january | february)
        self.Payslip._algharb_recompute_drafts(date(2027, 1, 1))
        self.assertAlmostEqual(january.ir, 454.73)
        self.assertAlmostEqual(february.ir, 971.40)  # validated: left as it was paid
        self.assertAlmostEqual(december.ir, 971.40)

    def test_reset_to_draft_applies_the_rules_of_the_year(self):
        slip = self._slip(2027)
        slip.action_validate()
        self._store_old_tax(slip)
        slip.action_draft()
        self.assertAlmostEqual(slip.ir, 454.73)
