from odoo.exceptions import AccessError, UserError
from odoo.tests import TransactionCase, new_test_user, tagged


@tagged("post_install", "-at_install")
class TestApproval(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.buyer = new_test_user(cls.env, "buyer_ma", groups="purchase.group_purchase_user")
        cls.manager = new_test_user(cls.env, "manager_ma", groups="purchase.group_purchase_manager")
        cls.supplier = cls.env["res.partner"].create({"name": "Atlas Fournitures SARL", "is_company": True})
        cls.product = cls.env["product.product"].create({"name": "Rayonnage", "type": "consu", "is_storable": True})
        cls.env["res.company"].with_user(cls.manager).algharb_set_approval(True, 20000)

    def _order(self, price):
        order = self.env["purchase.order"].with_user(self.buyer).create({
            "partner_id": self.supplier.id,
            "order_line": [(0, 0, {"product_id": self.product.id, "product_qty": 1, "price_unit": price, "tax_ids": False})],
        })
        order.button_confirm()
        return order

    def test_settings(self):
        settings = self.env["res.company"].with_user(self.buyer).algharb_approval_settings()
        self.assertEqual(settings, {"enabled": True, "amount": 20000, "canEdit": False})
        with self.assertRaises(AccessError):
            self.env["res.company"].with_user(self.buyer).algharb_set_approval(False)
        with self.assertRaises(UserError):
            self.env["res.company"].with_user(self.manager).algharb_set_approval(True, 0)

    def test_small_order_goes_through(self):
        self.assertEqual(self._order(5000).state, "purchase")

    def test_approve(self):
        order = self._order(50000)
        self.assertEqual(order.state, "to approve")
        inbox = self.env["purchase.order"].with_user(self.manager).algharb_approvals()
        self.assertTrue(inbox["canApprove"])
        self.assertIn(order.id, [o["id"] for o in inbox["orders"]])
        with self.assertRaises(AccessError):
            order.with_user(self.buyer).algharb_approve()
        order.with_user(self.manager).algharb_approve()
        self.assertEqual(order.state, "purchase")
        self.assertTrue(order.picking_ids)
        with self.assertRaises(UserError):
            order.with_user(self.manager).algharb_approve()

    def test_reject(self):
        order = self._order(50000)
        order.with_user(self.manager).algharb_reject("Budget <2027>")
        self.assertEqual(order.state, "cancel")
        self.assertIn("Budget &lt;2027&gt;", order.message_ids[0].body)
