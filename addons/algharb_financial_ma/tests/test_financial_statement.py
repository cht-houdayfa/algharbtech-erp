from odoo import fields
from odoo.exceptions import UserError
from odoo.tests import tagged

from odoo.addons.account.tests.common import AccountTestInvoicingCommon


@tagged("post_install", "-at_install")
class TestFinancialStatement(AccountTestInvoicingCommon):
    @classmethod
    @AccountTestInvoicingCommon.setup_country("ma")
    def setUpClass(cls):
        super().setUpClass()
        cls.company = cls.company_data["company"]
        cls.company.partner_id.write({"ma_if": "40123456", "ma_ice": "001234567000089"})
        d = fields.Date.from_string
        # 2025: one sale of 1 000, never closed. 2026: a sale of 3 000 and a bill of 1 200, half paid.
        cls.init_invoice("out_invoice", invoice_date=d("2025-06-10"), amounts=[1000], post=True)
        cls.inv = cls.init_invoice("out_invoice", invoice_date=d("2026-03-10"), amounts=[3000], post=True)
        cls.bill = cls.init_invoice("in_invoice", invoice_date=d("2026-04-02"), amounts=[1200], post=True)
        cls._register_payment(cls.inv, payment_date=d("2026-04-15"))

    def _statement(self, date_to="2026-12-31"):
        st = self.env["algharb.financial.statement"].create({"company_id": self.company.id, "date_to": date_to})
        st.action_compute()
        return st

    def _line(self, st, key):
        return st.line_ids.filtered(lambda l: l.key == key)

    def test_balanced_with_previous_year(self):
        st = self._statement()
        self.assertEqual(st.date_from, fields.Date.from_string("2026-01-01"))
        self.assertTrue(st.balanced, st.unmapped_accounts)
        self.assertFalse(st.unmapped_accounts)
        self.assertAlmostEqual(st.total_assets, st.total_liabilities)
        self.assertEqual(st.net_result, 1800.0)
        self.assertEqual(self._line(st, "C_I").amount, 3000.0)
        self.assertEqual(self._line(st, "C_I").amount_previous, 1000.0)
        # 2025's profit was never closed: it shows as retained earnings in 2026.
        self.assertEqual(self._line(st, "P_RAN").amount, 1000.0)
        self.assertEqual(self._line(st, "P_RNE").amount, 1800.0)
        self.assertEqual(self._line(st, "P_RNE").amount_previous, 1000.0)
        self.assertEqual(len(st.asset_line_ids) + len(st.liability_line_ids) + len(st.income_line_ids), len(st.line_ids))

    def test_draft_posted_only(self):
        self.init_invoice("out_invoice", invoice_date=fields.Date.from_string("2026-05-01"), amounts=[500])
        self.assertEqual(self._statement().net_result, 1800.0)

    def test_report_renders(self):
        st = self._statement()
        html = self.env["ir.actions.report"]._render_qweb_html(
            "algharb_financial_ma.action_report_financial_statement", st.ids)[0]
        self.assertIn(b"Income Statement (CPC)", html)

    def test_reset(self):
        st = self._statement()
        st.action_draft()
        self.assertFalse(st.line_ids)
        self.assertEqual(st.state, "draft")

    def test_non_moroccan_company(self):
        other = self.env["res.company"].create({"name": "Other", "country_id": self.env.ref("base.be").id})
        st = self.env["algharb.financial.statement"].with_company(other).create({"company_id": other.id})
        with self.assertRaises(UserError):
            st.action_compute()
