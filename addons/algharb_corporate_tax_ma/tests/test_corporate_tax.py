from odoo import fields
from odoo.exceptions import UserError
from odoo.tests import tagged

from odoo.addons.account.tests.common import AccountTestInvoicingCommon


@tagged("post_install", "-at_install")
class TestCorporateTax(AccountTestInvoicingCommon):
    @classmethod
    @AccountTestInvoicingCommon.setup_country("ma")
    def setUpClass(cls):
        super().setUpClass()
        cls.company = cls.company_data["company"]
        cls.company.partner_id.write({"ma_if": "40123456", "ma_ice": "001234567000089"})
        d = fields.Date.from_string
        cls.init_invoice("out_invoice", invoice_date=d("2026-03-10"), amounts=[2000000], post=True)
        cls.init_invoice("in_invoice", invoice_date=d("2026-04-02"), amounts=[500000], post=True)
        Account = cls.env["account.account"]
        cls.acc_3453 = Account.search([("code", "=like", "3453%")], limit=1)
        cls.acc_4453 = Account.search([("code", "=like", "4453%")], limit=1)
        bank = cls.company_data["default_journal_bank"]
        # One instalment of 2026 paid on 31 March.
        instalment = cls.env["account.move"].create({
            "move_type": "entry", "journal_id": cls.company_data["default_journal_misc"].id, "date": d("2026-03-31"),
            "line_ids": [
                fields.Command.create({"account_id": cls.acc_3453.id, "debit": 100000.0, "credit": 0.0}),
                fields.Command.create({"account_id": bank.default_account_id.id, "debit": 0.0, "credit": 100000.0}),
            ],
        })
        instalment.action_post()

    def _return(self, **vals):
        return self.env["algharb.corporate.tax"].create({"company_id": self.company.id, "date_to": "2026-12-31", **vals})

    def test_compute_and_book(self):
        ret = self._return()
        ret.adjustment_ids = [fields.Command.create({"kind": "add", "name": "Fines and penalties", "amount": 100000})]
        ret.action_compute()
        self.assertEqual(ret.accounting_result, 1500000.0)
        self.assertEqual(ret.taxable_profit, 1600000.0)
        self.assertEqual(ret.is_amount, 320000.0)
        self.assertEqual(ret.turnover_base, 2000000.0)
        self.assertEqual(ret.cm_amount, 5000.0)
        self.assertFalse(ret.cm_applies)
        self.assertEqual(ret.css_amount, 24000.0)
        self.assertEqual(ret.instalments_paid, 100000.0)
        self.assertEqual(ret.balance, 220000.0)
        self.assertEqual(ret.total_to_pay, 244000.0)
        self.assertEqual(ret.instalment_ids.mapped("amount"), [80000.0] * 4)
        self.assertEqual(ret.instalment_ids[0].date_due, fields.Date.from_string("2027-03-31"))

        ret.action_post()
        self.assertEqual(ret.state, "posted")
        self.assertEqual(ret.move_id.state, "posted")
        lines = self.env["account.move.line"].search([("parent_state", "=", "posted")])
        self.assertAlmostEqual(sum(lines.filtered(lambda l: l.account_id == self.acc_3453).mapped("balance")), 0.0)
        self.assertAlmostEqual(sum(lines.filtered(lambda l: l.account_id == self.acc_4453).mapped("balance")), -244000.0)
        # Booking the tax does not change the result before tax.
        with self.assertRaises(UserError):
            ret.action_compute()
        ret.action_draft()
        self.assertFalse(ret.move_id.exists())
        ret.action_compute()
        self.assertEqual(ret.accounting_result, 1500000.0)

    def test_minimum_contribution_applies_on_a_loss(self):
        ret = self._return()
        ret.adjustment_ids = [fields.Command.create({"kind": "deduct", "name": "Exempt income", "amount": 1600000})]
        ret.action_compute()
        self.assertEqual(ret.tax_loss, 100000.0)
        self.assertTrue(ret.cm_applies)
        self.assertEqual(ret.tax_due, 5000.0)
        self.assertEqual(ret.balance, -95000.0)
        self.assertEqual(ret.total_to_pay, 0.0)
        ret.action_post()
        accounts = ret.move_id.line_ids.filtered(lambda l: l.debit and l.account_id.code.startswith("67")).account_id
        self.assertTrue(accounts.code.startswith("6705"))

    def test_report_renders(self):
        ret = self._return()
        ret.action_compute()
        html = self.env["ir.actions.report"]._render_qweb_html(
            "algharb_corporate_tax_ma.action_report_corporate_tax", ret.ids)[0]
        self.assertIn(b"Total to Pay", html)
