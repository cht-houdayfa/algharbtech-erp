from odoo.exceptions import AccessError, UserError
from odoo.tests import tagged

from odoo.addons.account.tests.common import AccountTestInvoicingCommon


@tagged("post_install", "-at_install")
class TestCustomsClearance(AccountTestInvoicingCommon):
    @classmethod
    @AccountTestInvoicingCommon.setup_country("ma")
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids |= cls.env.ref("purchase.group_purchase_manager") | cls.env.ref("stock.group_stock_manager")
        cls.company = cls.company_data["company"]
        cls.category = cls.env["product.category"].create({"name": "Imports", "property_cost_method": "average"})
        cls.product = cls.env["product.product"].create({
            "name": "Flacon verre 100 ml", "type": "consu", "is_storable": True, "categ_id": cls.category.id,
        })
        cls.supplier = cls.env["res.partner"].create({"name": "Shenzhen Packaging Co", "is_company": True,
                                                      "country_id": cls.env.ref("base.cn").id})

    def _order(self, product=None, received=True):
        order = self.env["purchase.order"].create({
            "partner_id": self.supplier.id,
            "order_line": [(0, 0, {"product_id": (product or self.product).id, "product_qty": 1000, "price_unit": 10})],
        })
        order.button_confirm()
        if received:
            order.algharb_validate_receipt()
        return order

    def test_clearance_bill_vat_and_cost(self):
        order = self._order()
        self.assertEqual(self.product.standard_price, 10)
        self.assertEqual(order.algharb_customs_overview()["suggested_value"], 10000)
        bill = self.env["account.move"].browse(
            order.algharb_customs_clearance("301-2026-004512", False, 10000, 1000, fees=200, vat_rate=20))
        self.assertEqual(bill.state, "posted")
        self.assertEqual(bill.partner_id, self.env.ref("algharb_customs_ma.partner_adii"))
        self.assertEqual(bill.algharb_dum, "301-2026-004512")
        # Duty 1,000 + fees 200 + VAT 20% on (10,000 + 1,000).
        self.assertAlmostEqual(bill.amount_tax, 2200)
        self.assertAlmostEqual(bill.amount_total, 3400)
        # Duty and fees spread into the average cost: 10 + 1,200 / 1,000.
        self.env.invalidate_all()
        self.assertAlmostEqual(self.product.standard_price, 11.2)
        self.assertAlmostEqual(self.product.total_value, 11200)
        [row] = order.algharb_customs_overview()["clearances"]
        self.assertEqual((row["duty"], row["vat"], row["total"]), (1200, 2200, 3400))
        self.assertTrue(row["landed_cost"])

    def test_vat_only(self):
        order = self._order()
        bill = self.env["account.move"].browse(order.algharb_customs_clearance("D2", False, 5000, 0, vat_rate=10))
        self.assertAlmostEqual(bill.amount_total, 500)
        self.env.invalidate_all()
        self.assertEqual(self.product.standard_price, 10)

    def test_refusals(self):
        with self.assertRaises(UserError):
            self._order(received=False).algharb_customs_clearance("D1", False, 1000, 100)
        order = self._order()
        for args in (("", False, 1000, 100), ("D1", False, 0, 100), ("D1", False, 1000, -5),
                     ("D1", "2999-01-01", 1000, 100), ("D1", False, 1000, 100, 0, 7)):
            with self.assertRaises(UserError):
                order.algharb_customs_clearance(*args)
        standard = self.env["product.product"].create({
            "name": "Standard cost", "type": "consu", "is_storable": True,
            "categ_id": self.env["product.category"].create({"name": "Std", "property_cost_method": "standard"}).id,
        })
        with self.assertRaisesRegex(UserError, "Std"):
            self._order(standard).algharb_customs_clearance("D3", False, 1000, 100)

    def test_rights(self):
        order = self._order()
        user = self.env["res.users"].create({
            "name": "Acheteur", "login": "acheteur@x.ma",
            "group_ids": [(6, 0, [self.env.ref("purchase.group_purchase_user").id])],
        })
        with self.assertRaises(AccessError):
            order.with_user(user).algharb_customs_clearance("D4", False, 1000, 100)
