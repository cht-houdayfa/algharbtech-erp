from datetime import datetime, timedelta

from odoo.tests import HttpCase, tagged

from odoo.addons.account.tests.common import AccountTestInvoicingCommon


@tagged("post_install", "-at_install")
class TestInvoicePdfRoute(AccountTestInvoicingCommon, HttpCase):
    @classmethod
    @AccountTestInvoicingCommon.setup_country("ma")
    def setUpClass(cls):
        super().setUpClass()
        cls.company = cls.company_data["company"]
        cls.company.partner_id.write({"ma_ice": "001234567000089", "ma_if": "40123456"})
        customer = cls.env["res.partner"].create({"name": "Client SARL", "is_company": True, "ma_ice": "003456789000056"})
        cls.invoice = cls.init_invoice("out_invoice", partner=customer, amounts=[1000], post=True)
        cls.key = cls.env["res.users.apikeys"]._generate("rpc", "pdf test", datetime.now() + timedelta(hours=1))

    def _get(self, move_id, key=None):
        headers = {"Authorization": f"Bearer {key}"} if key else {}
        return self.url_open(f"/algharb/invoice/{move_id}/pdf", headers=headers)

    def test_pdf_with_key(self):
        res = self._get(self.invoice.id, self.key)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.headers["Content-Type"], "application/pdf")
        self.assertIn(".pdf", res.headers["Content-Disposition"])

    def test_requires_key(self):
        self.assertEqual(self._get(self.invoice.id).status_code, 401)
        self.assertEqual(self._get(self.invoice.id, "wrong").status_code, 401)

    def test_only_sale_documents(self):
        bill = self.init_invoice("in_invoice", amounts=[100])
        self.assertEqual(self._get(bill.id, self.key).status_code, 404)
        self.assertEqual(self._get(999999, self.key).status_code, 404)
