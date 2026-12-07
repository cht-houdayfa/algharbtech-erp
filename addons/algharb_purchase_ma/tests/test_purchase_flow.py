from odoo.exceptions import UserError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestPurchaseFlow(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.supplier = cls.env["res.partner"].create({"name": "Atlas Fournitures SARL", "is_company": True})
        cls.product = cls.env["product.product"].create({
            "name": "Carton 40x30", "default_code": "CT-4030", "type": "consu", "is_storable": True,
            "standard_price": 12,
        })
        cls.free = cls.env["product.product"].browse(cls.env["purchase.order"].algharb_frontend_product())

    def _order(self):
        return self.env["purchase.order"].create({
            "partner_id": self.supplier.id,
            "order_line": [
                (0, 0, {"product_id": self.product.id, "name": "Carton 40x30", "product_qty": 50, "price_unit": 12}),
                (0, 0, {"product_id": self.free.id, "name": "Transport Casablanca", "product_qty": 1,
                        "price_unit": 300}),
            ],
        })

    def test_receive_then_bill(self):
        order = self._order()
        with self.assertRaises(UserError):
            order.algharb_create_bill()
        order.button_confirm()
        [receipt] = order.algharb_receipts()
        self.assertEqual(receipt["lines"][0]["qty"], 50)
        self.assertEqual(len(receipt["lines"]), 1)  # the free-text service line is not received
        names = order.algharb_validate_receipt()
        self.assertEqual(names, [receipt["name"]])
        self.assertEqual(self.product.qty_available, 50)
        self.assertEqual(order.algharb_receipts()[0]["state"], "done")
        with self.assertRaises(UserError):
            order.algharb_validate_receipt()

        bill_ids = order.algharb_create_bill(ref="FA-2026-118", bill_date="2026-12-05")
        bill = self.env["account.move"].browse(bill_ids)
        self.assertEqual(bill.move_type, "in_invoice")
        self.assertEqual(bill.ref, "FA-2026-118")
        self.assertEqual(str(bill.invoice_date), "2026-12-05")
        lines = bill.invoice_line_ids
        self.assertEqual(sorted(lines.mapped("name")), ["Transport Casablanca", "[CT-4030] Carton 40x30"])
        self.assertAlmostEqual(sum(lines.mapped("price_subtotal")), 900)
        with self.assertRaises(UserError):
            order.algharb_create_bill()

    def test_bill_before_receipt_refused(self):
        order = self.env["purchase.order"].create({
            "partner_id": self.supplier.id,
            "order_line": [(0, 0, {"product_id": self.product.id, "product_qty": 5, "price_unit": 12})],
        })
        order.button_confirm()
        with self.assertRaises(UserError):
            order.algharb_create_bill()
