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
