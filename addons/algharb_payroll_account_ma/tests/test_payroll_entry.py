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
