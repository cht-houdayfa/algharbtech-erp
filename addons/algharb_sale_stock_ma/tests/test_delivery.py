from odoo.exceptions import UserError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestDelivery(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.customer = cls.env["res.partner"].create({"name": "Souk Pro SARL", "is_company": True})
        cls.product = cls.env["product.product"].create({
            "name": "Huile d'olive 1L", "type": "consu", "is_storable": True, "list_price": 85,
        })
        stock = cls.env["stock.warehouse"].search([("company_id", "=", cls.env.company.id)], limit=1).lot_stock_id
        cls.env["stock.quant"]._update_available_quantity(cls.product, stock, 10)

    def _order(self, qty):
        order = self.env["sale.order"].create({
            "partner_id": self.customer.id,
            "order_line": [(0, 0, {"product_id": self.product.id, "product_uom_qty": qty, "price_unit": 85})],
        })
        order.action_confirm()
        return order

    def test_deliver_in_full(self):
        order = self._order(4)
        [delivery] = order.algharb_deliveries()
        self.assertEqual(delivery["lines"][0]["qty"], 4)
        self.assertNotEqual(delivery["state"], "done")
        names = order.algharb_validate_delivery()
        self.assertEqual(names, [delivery["name"]])
        self.assertEqual(self.product.qty_available, 6)
        self.assertEqual(order.algharb_deliveries()[0]["state"], "done")
        with self.assertRaises(UserError):
            order.algharb_validate_delivery()

    def test_deliver_more_than_on_hand(self):
        order = self._order(15)
        order.algharb_validate_delivery()
        self.assertEqual(self.product.qty_available, -5)
        self.assertEqual(order.picking_ids.filtered(lambda p: p.state != "cancel").mapped("state"), ["done"])

    def test_return_after_invoice_gives_credit_note(self):
        order = self._order(4)
        order.algharb_validate_delivery()
        [invoice] = self.env["account.move"].browse(order.algharb_create_invoice())
        invoice.action_post()
        delivery = order.picking_ids.filtered(lambda p: p.picking_type_code == "outgoing")
        detail = delivery.algharb_picking_detail()
        self.assertTrue(detail["can_return"])
        self.assertEqual(detail["lines"][0]["returnable"], 4)
        with self.assertRaises(UserError):
            delivery.algharb_picking_return({str(delivery.move_ids.id): 5})
        returned = delivery.algharb_picking_return({str(delivery.move_ids.id): 1}, reason="Bouteille cassée")
        back = self.env["stock.picking"].browse(returned["id"])
        self.assertEqual(back.state, "done")
        self.assertEqual(back.return_id, delivery)
        self.assertEqual(self.product.qty_available, 7)
        self.assertEqual(order.order_line.qty_delivered, 3)
        self.assertEqual(delivery.algharb_picking_detail()["lines"][0]["returnable"], 3)
        self.assertTrue(back.algharb_picking_detail()["can_credit_note"])
        refund = self.env["account.move"].browse(back.algharb_return_credit_note())
        self.assertEqual(refund.move_type, "out_refund")
        self.assertEqual(refund.partner_id, order.partner_id)
        self.assertEqual(refund.invoice_line_ids.quantity, 1)
        self.assertEqual(back.algharb_picking_detail()["credit_note"]["id"], refund.id)
        self.assertFalse(back.algharb_picking_detail()["can_credit_note"])
        with self.assertRaises(UserError):
            back.algharb_return_credit_note()
