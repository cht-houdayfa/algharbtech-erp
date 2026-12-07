from datetime import datetime, timedelta

from odoo.exceptions import UserError
from odoo.tests import HttpCase, tagged

from odoo.addons.account.tests.common import AccountTestInvoicingCommon


@tagged("post_install", "-at_install")
class TestFrontendSale(AccountTestInvoicingCommon, HttpCase):
    @classmethod
    @AccountTestInvoicingCommon.setup_country("ma")
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids |= cls.env.ref("sales_team.group_sale_salesman_all_leads")
        cls.company = cls.company_data["company"]
        cls.company.partner_id.write({"ma_ice": "001234567000089", "ma_if": "40123456"})
        cls.customer = cls.env["res.partner"].create({"name": "Client SARL", "is_company": True, "ma_ice": "003456789000056"})
        cls.tax = cls.env["account.tax"].create({"name": "TVA 20", "amount": 20, "type_tax_use": "sale"})

    def _order(self):
        Order = self.env["sale.order"]
        return Order.create({
            "partner_id": self.customer.id,
            "order_line": [(0, 0, {
                "product_id": Order.algharb_frontend_product(), "name": "Audit annuel",
                "product_uom_qty": 2, "price_unit": 5000, "tax_ids": [(6, 0, self.tax.ids)],
            })],
        })

    def test_free_text_line_is_invoiced_on_order(self):
        order = self._order()
        self.assertEqual(order.amount_total, 12000)
        with self.assertRaises(UserError):
            order.algharb_create_invoice()
        order.action_confirm()
        invoice = self.env["account.move"].browse(order.algharb_create_invoice())
        self.assertEqual(invoice.move_type, "out_invoice")
        self.assertEqual(invoice.amount_total, 12000)
        self.assertEqual(invoice.invoice_line_ids.name, "Audit annuel")
        with self.assertRaises(UserError):
            order.algharb_create_invoice()

    def test_pdf_route(self):
        order = self._order()
        key = self.env["res.users.apikeys"]._generate("rpc", "pdf test", datetime.now() + timedelta(hours=1))
        res = self.url_open(f"/algharb/sale/{order.id}/pdf", headers={"Authorization": f"Bearer {key}"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.headers["Content-Type"], "application/pdf")
        self.assertEqual(self.url_open(f"/algharb/sale/{order.id}/pdf").status_code, 401)
        res = self.url_open("/algharb/sale/999999/pdf", headers={"Authorization": f"Bearer {key}"})
        self.assertEqual(res.status_code, 404)
