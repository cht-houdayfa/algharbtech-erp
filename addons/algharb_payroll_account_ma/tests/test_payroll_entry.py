from datetime import date

from odoo.exceptions import UserError
from odoo.tests import tagged

from odoo.addons.account.tests.common import AccountTestInvoicingCommon


@tagged("post_install", "-at_install")
class TestPayrollEntry(AccountTestInvoicingCommon):
    @classmethod
    @AccountTestInvoicingCommon.setup_country("ma")
    def setUpClass(cls):
        super().setUpClass()
        cls.company = cls.company_data["company"]
        # Payroll is for HR managers; the accounting test user gets that role too.
        cls.env.user.group_ids |= cls.env.ref("hr.group_hr_manager")
        Emp = cls.env["hr.employee"].with_company(cls.company)
        cls.amine = Emp.create({"name": "Amine", "wage": 10000, "company_id": cls.company.id})
        cls.sara = Emp.create({"name": "Sara", "wage": 4000, "company_id": cls.company.id})
        Payslip = cls.env["algharb.payslip"].with_company(cls.company)
        period = {"company_id": cls.company.id, "date_from": date(2026, 11, 1), "date_to": date(2026, 11, 30)}
        cls.slips = Payslip.create([
            {"employee_id": cls.amine.id, "bonuses": 1000, "allowances_exempt": 500, **period},
            {"employee_id": cls.sara.id, "overtime_hours_25": 8, **period},
        ])
        cls.slips.action_validate()

    def test_entry(self):
        self.slips.action_create_entry()
        move = self.slips.move_id
        self.assertEqual(len(move), 1)
        self.assertEqual(move.state, "posted")
        self.assertEqual(move.date, date(2026, 11, 30))
        by_code = {}
        for line in move.line_ids:
            code = line.account_id.code
            key = code[:4] if code.startswith(("4432", "4441")) else code[:5]
            by_code[key] = by_code.get(key, 0) + line.balance
        slips = self.slips
        self.assertAlmostEqual(by_code["61711"], sum(slips.mapped("base_salary")) + sum(slips.mapped("overtime_amount")))
        self.assertAlmostEqual(by_code["61712"], 1000)
        self.assertAlmostEqual(by_code["61713"], 500)
        self.assertAlmostEqual(by_code["44525"], -sum(slips.mapped("ir")))
        self.assertAlmostEqual(by_code["4432"], -sum(slips.mapped("net_paid")))
        self.assertAlmostEqual(sum(by_code.values()), 0.0)

    def test_expense_reimbursement_is_booked_apart(self):
        claim = self.env["algharb.expense.claim"].create({
            "name": "REQ/1", "employee_id": self.amine.id, "company_id": self.company.id,
            "date": date(2026, 12, 3), "amount": 250})
        slip = self.env["algharb.payslip"].create({
            "employee_id": self.amine.id, "company_id": self.company.id,
            "date_from": date(2026, 12, 1), "date_to": date(2026, 12, 31)})
        self.assertEqual(claim.payslip_id, slip)
        slip.action_validate()
        slip.action_create_entry()
        lines = slip.move_id.line_ids
        self.assertEqual(lines.filtered(lambda l: l.account_id.code.startswith("6143")).balance, 250)
        self.assertAlmostEqual(sum(lines.mapped("balance")), 0.0)

    def test_cannot_book_twice_or_reset(self):
        self.slips.action_create_entry()
        with self.assertRaises(UserError):
            self.slips.action_create_entry()
        with self.assertRaises(UserError):
            self.slips.action_draft()

    def test_draft_payslips_are_not_booked(self):
        slip = self.env["algharb.payslip"].create({
            "employee_id": self.amine.id, "company_id": self.company.id,
            "date_from": date(2026, 12, 1), "date_to": date(2026, 12, 31),
        })
        with self.assertRaises(UserError):
            slip.action_create_entry()


@tagged("post_install", "-at_install")
class TestPayrollEntryElements(AccountTestInvoicingCommon):
    @classmethod
    @AccountTestInvoicingCommon.setup_country("ma")
    def setUpClass(cls):
        super().setUpClass()
        cls.company = cls.company_data["company"]
        cls.env.user.group_ids |= cls.env.ref("hr.group_hr_manager")
        cls.Element = cls.env["algharb.payroll.element"].with_company(cls.company)
        cls.Element._algharb_ensure_defaults(cls.company)
        cls.emp = cls.env["hr.employee"].with_company(cls.company).create({
            "name": "Karim", "wage": 9000, "company_id": cls.company.id,
            "ma_cimr_rate": 0.06, "ma_cimr_employer_rate": 0.078, "ma_mutual_employee": 120, "ma_mutual_employer": 120,
        })

    def _element(self, code):
        return self.Element.search([("company_id", "=", self.company.id), ("code", "=", code)])

    def test_entry_with_elements_cimr_and_advance(self):
        advance = self.env["algharb.salary.advance"].with_company(self.company).create({
            "employee_id": self.emp.id, "company_id": self.company.id, "amount": 3000, "installment": 1000,
            "date": date(2026, 10, 20), "start_month": date(2026, 11, 15),
        })
        advance.action_pay(self.company_data["default_journal_bank"].id)
        self.assertEqual(advance.move_id.state, "posted")
        slip = self.env["algharb.payslip"].with_company(self.company).create({
            "employee_id": self.emp.id, "company_id": self.company.id,
            "date_from": date(2026, 11, 1), "date_to": date(2026, 11, 30), "unpaid_hours": 7.35,
            "line_ids": [
                (0, 0, {"element_id": self._element("PERF").id, "amount": 800}),
                (0, 0, {"element_id": self._element("TRANS").id, "amount": 600}),
            ],
        })
        self.assertEqual(slip.repayment_total, 1000)
        slip.action_validate()
        slip.action_create_entry()
        by_code = {}
        for line in slip.move_id.line_ids:
            by_code[line.account_id.code[:4]] = by_code.get(line.account_id.code[:4], 0) + line.balance
        self.assertAlmostEqual(by_code["3431"], -1000)
        self.assertAlmostEqual(by_code["4443"], -(slip.cimr_employee + slip.cimr_employer))
        self.assertAlmostEqual(by_code["4445"], -240)
        self.assertAlmostEqual(by_code["4432"], -slip.net_paid)
        self.assertAlmostEqual(sum(by_code.values()), 0.0)
        self.assertEqual(advance.remaining, 2000)
