from datetime import datetime, timedelta

from odoo.exceptions import AccessError, UserError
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

    def test_export_quotation_in_euros(self):
        eur = self.setup_other_currency("EUR", rates=[("2000-01-01", 0.093)])
        Order = self.env["sale.order"]
        pricelist_id = Order.algharb_currency_pricelist("EUR")
        self.assertEqual(Order.algharb_currency_pricelist("EUR"), pricelist_id, "one pricelist per currency")
        self.assertFalse(Order.algharb_currency_pricelist("MAD"))
        abroad = self.env["res.partner"].create({"name": "Client Lyon SAS", "is_company": True, "country_id": self.env.ref("base.fr").id})
        order = Order.create({
            "partner_id": abroad.id, "pricelist_id": pricelist_id,
            "order_line": [(0, 0, {"product_id": Order.algharb_frontend_product(), "name": "Huile d'argan", "product_uom_qty": 40, "price_unit": 18.5})],
        })
        self.assertEqual(order.currency_id, eur)
        self.assertEqual(order.amount_untaxed, 740)
        order.action_confirm()
        invoice = self.env["account.move"].browse(order.algharb_create_invoice())
        self.assertEqual(invoice.currency_id, eur)
        self.assertEqual(invoice.amount_untaxed, 740)
        invoice.action_post()  # a customer abroad needs no ICE

    def test_currency_pricelist_needs_sales_rights(self):
        user = self.env["res.users"].create({"name": "Comptable", "login": "compta@x.ma", "group_ids": [(6, 0, [self.env.ref("base.group_user").id])]})
        with self.assertRaises(AccessError):
            self.env["sale.order"].with_user(user).algharb_currency_pricelist("EUR")
