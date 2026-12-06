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
        slip.gross = 20000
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
            slip.gross = 1
        with self.assertRaises(UserError):
            slip.unlink()
        slip.action_draft()
        slip.gross = 6000
        self.assertEqual(slip.gross, 6000)

    def test_constraints(self):
        with self.assertRaises(ValidationError):
            self.Payslip.create({"employee_id": self.sara.id, "dependents": 7})
        with self.assertRaises(ValidationError):
            self.Payslip.create({"employee_id": self.sara.id, "gross": -1})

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
