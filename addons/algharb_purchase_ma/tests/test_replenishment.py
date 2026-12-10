from odoo.exceptions import UserError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestReplenishment(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.Point = cls.env["stock.warehouse.orderpoint"]
        cls.supplier = cls.env["res.partner"].create({"name": "Sucre du Gharb SA", "is_company": True, "supplier_rank": 1})
        cls.product = cls.env["product.product"].create({
            "name": "Sucre 1kg", "default_code": "SUC-1", "type": "consu", "is_storable": True, "standard_price": 9,
        })
        cls.product.algharb_set_min_qty(100)

    def _row(self):
        rows = [r for r in self.Point.algharb_replenishment()["rows"] if r["product_id"] == self.product.id]
        return rows[0] if rows else None

    def test_order_from_minimum(self):
        data = self.Point.algharb_replenishment()
        self.assertIn(self.supplier.id, [s["id"] for s in data["suppliers"]])
        row = self._row()
        self.assertEqual((row["reason"], row["min"], row["supplier_id"]), ("min", 100, False))
        self.assertGreaterEqual(row["qty"], 100)
        # No supplier known for the product: one must be chosen.
        with self.assertRaises(UserError):
            self.Point.algharb_replenish([{"id": row["id"], "qty": 120}])
        with self.assertRaises(UserError):
            self.Point.algharb_replenish([{"id": row["id"], "qty": 0, "supplier_id": self.supplier.id}])
        orders = self.Point.algharb_replenish([{"id": row["id"], "qty": 120, "supplier_id": self.supplier.id}])
        self.assertEqual(len(orders), 1)
        order = self.env["purchase.order"].browse(orders[0]["id"])
        self.assertEqual((order.state, order.partner_id), ("draft", self.supplier))
        line = order.order_line.filtered(lambda l: l.product_id == self.product)
        self.assertEqual(line.product_qty, 120)
        self.assertEqual(self.product.seller_ids.partner_id, self.supplier)
        # The RFQ now covers the minimum: nothing left to order.
        self.assertIsNone(self._row())
