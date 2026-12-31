from datetime import date

from odoo.exceptions import UserError, ValidationError
from odoo.tests import TransactionCase, new_test_user, tagged


@tagged("post_install", "-at_install")
class TestElementsAndAdvances(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.manager = new_test_user(cls.env, login="pay_elements", groups="base.group_user,hr.group_hr_manager")
        cls.Payslip = cls.env["algharb.payslip"].with_user(cls.manager)
        cls.Element = cls.env["algharb.payroll.element"].with_user(cls.manager)
        cls.Advance = cls.env["algharb.salary.advance"].with_user(cls.manager)
        cls.emp = cls.env["hr.employee"].create({"name": "Karim", "wage": 9000})
        cls.elements = {e["code"]: e for e in cls.Element.algharb_elements()}
        cls.period = {"date_from": date(2026, 11, 1), "date_to": date(2026, 11, 30)}

    def test_defaults_once(self):
        self.assertTrue({"PERF", "M13", "TRANS", "MEAL", "EXP"} <= set(self.elements))
        self.assertEqual((self.elements["MEAL"]["ir_cap"], self.elements["MEAL"]["cnss_cap"]), (40, 30))
        self.assertIsNone(self.elements["EXP"]["ir_cap"])
        count = len(self.Element.algharb_elements())
        self.assertEqual(len(self.Element.algharb_elements()), count)

    def test_caps_split_bases(self):
        slip = self.Payslip.create({"employee_id": self.emp.id, **self.period})
        plain_gross = slip.gross
        detail = slip.algharb_line_add(self.elements["PERF"]["id"], 1000)
        detail = slip.algharb_line_add(self.elements["TRANS"]["id"], 650)  # 150 over the 500 cap
        detail = slip.algharb_line_add(self.elements["MEAL"]["id"], 990, days=22)  # IR cap 880, CNSS cap 660
        a = detail["amounts"]
        self.assertAlmostEqual(a["gross"], plain_gross + 1000 + 150 + 110)
        self.assertAlmostEqual(a["cnss_base"], plain_gross + 1000 + 150 + 330)
        self.assertAlmostEqual(a["elements_exempt"], 500 + 880)
        self.assertAlmostEqual(a["pay_total"], plain_gross + 1000 + 650 + 990)
        self.assertAlmostEqual(a["amo_employee"], round(a["cnss_base"] * 0.0226, 2))
        self.assertAlmostEqual(
            a["net_paid"], a["pay_total"] - a["cnss_employee"] - a["amo_employee"] - a["ir"],
        )
        meal = next(l for l in detail["lines"] if l["element_id"] == self.elements["MEAL"]["id"])
        self.assertEqual((meal["ir_excess"], meal["cnss_excess"]), (110, 330))
        slip.algharb_line_remove(meal["id"])
        self.assertAlmostEqual(slip.gross, plain_gross + 1150)
        with self.assertRaises(UserError):
            slip.algharb_line_add(self.elements["PERF"]["id"], -5)

    def test_recurring_elements_and_cimr(self):
        self.Payslip.algharb_employee_profile_save(self.emp.id, {
            "cimr_rate": 0.06, "cimr_employer_rate": 0.078, "mutual_employee": 100, "mutual_employer": 150,
        })
        profile = self.Payslip.algharb_employee_element_add(self.emp.id, self.elements["TRANS"]["id"], 500)
        self.assertEqual(len(profile["recurring"]), 1)
        with self.assertRaises(UserError):
            self.Payslip.algharb_employee_profile_save(self.emp.id, {"cimr_rate": 0.5})
        slip = self.Payslip.create({"employee_id": self.emp.id, **self.period})
        self.assertEqual(len(slip.line_ids), 1)
        self.assertEqual(slip.exempt_total, 500)
        self.assertAlmostEqual(slip.cimr_employee, round(slip.gross * 0.06, 2))
        plain = self.env["algharb.payslip"].new({"employee_id": self.emp.id, "base_salary": 9000, **self.period})
        self.assertLess(slip.net_taxable, plain.net_taxable)  # CIMR and health insurance deducted
        self.assertAlmostEqual(
            slip.net_paid, slip.net + 500 - slip.cimr_employee - 100,
        )
        self.assertAlmostEqual(slip.total_cost, slip.pay_total + slip.employer_total + slip.cimr_employer + 150)
        # recurring from a payslip line
        slip.algharb_line_add(self.elements["PERF"]["id"], 300, recurring=True)
        profile = self.Payslip.algharb_employee_profile(self.emp.id)
        self.assertEqual(len(profile["recurring"]), 2)
        self.Payslip.algharb_employee_element_remove(self.emp.id, profile["recurring"][0]["id"])
        self.assertEqual(len(self.Payslip.algharb_employee_profile(self.emp.id)["recurring"]), 1)

    def test_advance_repaid_by_instalments(self):
        draft = self.Payslip.create({"employee_id": self.emp.id, **self.period})
        advance_id = self.Advance.algharb_advance_create({
            "employee_id": self.emp.id, "kind": "advance", "amount": 2500, "installment": 1000,
            "date": "2026-10-15", "start_month": "2026-11-20",
        })
        advance = self.Advance.browse(advance_id)
        self.assertEqual(advance.start_month, date(2026, 11, 1))
        self.assertEqual(draft.repayment_total, 1000)  # added to the draft payslip already there
        detail = advance.algharb_advance_detail()
        self.assertEqual([r["amount"] for r in detail["schedule"]], [1000, 1000, 500])
        net_before = draft.net_paid
        draft.algharb_repayment_set(draft.repayment_ids.id, 0)  # skip November
        self.assertAlmostEqual(draft.net_paid, net_before + 1000)
        draft.algharb_repayment_set(draft.repayment_ids.id, 1000)
        with self.assertRaises(ValidationError):
            draft.algharb_repayment_set(draft.repayment_ids.id, 3000)
        draft.action_validate()
        self.assertEqual((advance.repaid, advance.remaining, advance.state), (1000, 1500, "running"))
        with self.assertRaises(UserError):
            advance.algharb_advance_delete()
        dec = self.Payslip.create({"employee_id": self.emp.id, "date_from": date(2026, 12, 1),
                                   "date_to": date(2026, 12, 31)})
        jan = self.Payslip.create({"employee_id": self.emp.id, "date_from": date(2027, 1, 1),
                                   "date_to": date(2027, 1, 31)})
        self.assertEqual((dec.repayment_total, jan.repayment_total), (1000, 500))
        (dec | jan).action_validate()
        self.assertEqual((advance.remaining, advance.state), (0, "done"))
        rows = self.Advance.algharb_advances("done")["rows"]
        self.assertIn(advance_id, [r["id"] for r in rows])
        feb = self.Payslip.create({"employee_id": self.emp.id, "date_from": date(2027, 2, 1),
                                   "date_to": date(2027, 2, 28)})
        self.assertFalse(feb.repayment_ids)

    def test_loans_take_at_most_a_tenth_of_the_wage(self):
        limit = self.emp.version_id.wage / 10
        loan = {"employee_id": self.emp.id, "kind": "loan", "amount": limit * 6, "date": "2026-10-15"}
        with self.assertRaises(ValidationError):
            self.Advance.algharb_advance_create({**loan, "installment": limit + 1})
        first = self.Advance.browse(self.Advance.algharb_advance_create({**loan, "installment": limit * 0.6}))
        with self.assertRaises(ValidationError):  # the two together
            self.Advance.algharb_advance_create({**loan, "installment": limit * 0.6})
        self.Advance.algharb_advance_create({**loan, "installment": limit * 0.4})
        with self.assertRaises(ValidationError):
            first.algharb_advance_update({"installment": limit})

    def test_validated_lines_locked(self):
        slip = self.Payslip.create({"employee_id": self.emp.id, **self.period})
        slip.algharb_line_add(self.elements["PERF"]["id"], 100)
        slip.action_validate()
        with self.assertRaises(UserError):
            slip.algharb_line_add(self.elements["PERF"]["id"], 100)
        with self.assertRaises(UserError):
            slip.line_ids.amount = 5

    def test_element_save(self):
        row = self.Element.algharb_element_save({
            "name": "Prime de salissure", "kind": "exempt", "ir_cap": 210, "cnss_cap": None,
        })
        self.assertEqual((row["ir_cap"], row["cnss_cap"]), (210, None))
        row = self.Element.algharb_element_save({**row, "kind": "taxable"})
        self.assertIsNone(row["ir_cap"])
        self.Element.algharb_element_archive(row["id"])
        self.assertNotIn(row["id"], [e["id"] for e in self.Element.algharb_elements()])
