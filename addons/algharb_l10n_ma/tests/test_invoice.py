from odoo.exceptions import UserError
from odoo.tests import tagged

from odoo.addons.account.tests.common import AccountTestInvoicingCommon


@tagged("post_install", "-at_install")
class TestMoroccanInvoice(AccountTestInvoicingCommon):
    @classmethod
    @AccountTestInvoicingCommon.setup_country("ma")
    def setUpClass(cls):
        super().setUpClass()
        cls.company = cls.company_data["company"]
        cls.company.write({"ma_legal_form": "SARL", "ma_capital": 100000})
        cls.company.partner_id.write({"ma_ice": "001234567000089", "ma_if": "40123456", "ma_rc": "12345",
                                      "ma_tp": "56789012"})
        cls.customer = cls.env["res.partner"].create({"name": "Hypermarché Al Amal", "is_company": True,
                                                      "ma_ice": "003456789000056", "lang": "en_US"})

    def _invoice(self, partner=None, amount=1000):
        return self.init_invoice("out_invoice", partner=partner or self.customer, amounts=[amount],
                                 taxes=self.env["account.tax"].create({"name": "T20", "amount": 20}))

    def test_post_requires_customer_ice(self):
        company_without_ice = self.env["res.partner"].create({"name": "No ICE SARL", "is_company": True})
        with self.assertRaisesRegex(UserError, "No ICE SARL"):
            self._invoice(company_without_ice).action_post()

    def test_foreign_company_needs_no_ice(self):
        client = self.env["res.partner"].create({"name": "Client Lyon SAS", "is_company": True, "country_id": self.env.ref("base.fr").id})
        invoice = self._invoice(client)
        invoice.action_post()
        self.assertEqual(invoice.state, "posted")

    def test_moroccan_company_needs_ice(self):
        moroccan = self.env["res.partner"].create({"name": "Sans ICE SARL", "is_company": True, "country_id": self.env.ref("base.ma").id})
        with self.assertRaisesRegex(UserError, "Sans ICE SARL"):
            self._invoice(moroccan).action_post()

    def test_individual_needs_no_ice(self):
        person = self.env["res.partner"].create({"name": "Ahmed", "is_company": False})
        invoice = self._invoice(person)
        invoice.action_post()
        self.assertEqual(invoice.state, "posted")

    def test_post_requires_seller_ids(self):
        self.company.partner_id.ma_ice = False
        with self.assertRaises(UserError):
            self._invoice().action_post()

    def test_vendor_bill_not_checked(self):
        bill = self.init_invoice("in_invoice", partner=self.env["res.partner"].create({"name": "S", "is_company": True}),
                                 amounts=[100])
        bill.action_post()
        self.assertEqual(bill.state, "posted")

    def test_report_mentions(self):
        invoice = self._invoice()
        invoice.ma_payment_mode = "check"
        invoice.action_post()
        html = self.env["ir.actions.report"]._render_qweb_html("account.report_invoice", invoice.ids)[0].decode()
        for text in ("003456789000056", "001234567000089", "40123456", "SARL", "Check"):
            self.assertIn(text, html)

    def test_total_in_words(self):
        invoice = self._invoice()
        self.assertTrue(self.company.display_invoice_amount_total_words)
        self.assertEqual(invoice.with_context(lang="en_US").amount_total_words, "one thousand two hundred dirhams")
        invoice.action_post()
        html = self.env["ir.actions.report"]._render_qweb_html("account.report_invoice", invoice.ids)[0].decode()
        self.assertIn("one thousand two hundred dirhams", html)
