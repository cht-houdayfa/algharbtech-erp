from odoo.exceptions import UserError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestPickingApi(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.Picking = cls.env["stock.picking"]
        cls.Product = cls.env["product.product"]
        cls.oil = cls.Product.browse(cls.Product.algharb_create_stock_product({"name": "Huile d'olive 1L", "code": "HUI-1L", "qty": 10}))
        cls.tea = cls.Product.browse(cls.Product.algharb_create_stock_product({"name": "Thé vert 500g", "code": "THE-500"}))
        cls.partner = cls.env["res.partner"].create({"name": "Coopérative Al Baraka", "is_company": True})
        cls.warehouse = cls.env["stock.warehouse"].search([("company_id", "=", cls.env.company.id)], limit=1)

    def _picking(self, kind, lines):
        ptype = self.warehouse.in_type_id if kind == "incoming" else self.warehouse.out_type_id
        picking = self.Picking.create({
            "picking_type_id": ptype.id, "partner_id": self.partner.id, "origin": "P00099",
            "location_id": ptype.default_location_src_id.id or self.env.ref("stock.stock_location_suppliers").id,
            "location_dest_id": ptype.default_location_dest_id.id or self.env.ref("stock.stock_location_customers").id,
            "move_ids": [(0, 0, {"product_id": p.id, "product_uom_qty": q, "product_uom": p.uom_id.id,
                                 "location_id": ptype.default_location_src_id.id or self.env.ref("stock.stock_location_suppliers").id,
                                 "location_dest_id": ptype.default_location_dest_id.id or self.env.ref("stock.stock_location_customers").id})
                         for p, q in lines],
        })
        picking.action_confirm()
        return picking

    def test_partial_receipt_with_backorder(self):
        receipt = self._picking("incoming", [(self.oil, 100), (self.tea, 50)])
        listed = self.Picking.algharb_operations("incoming", "todo", "P00099")
        self.assertIn(receipt.id, [r["id"] for r in listed["rows"]])
        self.assertGreaterEqual(listed["waiting"]["incoming"], 1)
        detail = receipt.algharb_picking_detail()
        moves = {l["product"]: l["move_id"] for l in detail["lines"]}
        oil_move = next(v for k, v in moves.items() if "HUI-1L" in k)
        result = receipt.algharb_picking_validate({str(oil_move): 60})
        self.assertEqual(receipt.state, "done")
        self.assertTrue(result["backorder"])
        self.assertEqual(self.oil.qty_available, 70)
        self.assertEqual(self.tea.qty_available, 0)
        backorder = self.Picking.browse(result["backorder"]["id"])
        self.assertEqual(backorder.backorder_id, receipt)
        remaining = {m.product_id: m.product_uom_qty for m in backorder.move_ids}
        self.assertEqual((remaining[self.oil], remaining[self.tea]), (40, 50))
        # The rest of the backorder will not come: cancelled.
        backorder.algharb_picking_cancel()
        self.assertEqual(backorder.state, "cancel")
        self.assertFalse(self.Picking.algharb_operations("incoming", "todo", backorder.name)["rows"])

    def test_partial_delivery_without_backorder(self):
        delivery = self._picking("outgoing", [(self.oil, 8)])
        move = delivery.move_ids
        result = delivery.algharb_picking_validate({str(move.id): 5}, backorder=False)
        self.assertFalse(result["backorder"])
        self.assertEqual(delivery.state, "done")
        self.assertEqual(self.oil.qty_available, 5)
        done = delivery.algharb_picking_detail()
        self.assertEqual(done["lines"][0]["done"], 5)
        self.assertFalse(done["can_validate"])
        self.assertIn(delivery.id, [r["id"] for r in self.Picking.algharb_operations("outgoing", "done")["rows"]])

    def test_refusals(self):
        receipt = self._picking("incoming", [(self.oil, 10)])
        move = receipt.move_ids
        for bad in ({}, {str(move.id): 0}, {str(move.id): -1}, {"999999": 3}, {str(move.id): "x"}):
            with self.assertRaises(UserError):
                receipt.algharb_picking_validate(bad)
        receipt.algharb_picking_validate({str(move.id): 10})
        self.assertEqual(self.oil.qty_available, 20)
        with self.assertRaises(UserError):
            receipt.algharb_picking_validate({str(move.id): 1})
        with self.assertRaises(UserError):
            receipt.algharb_picking_cancel()

    def test_return_to_supplier(self):
        receipt = self._picking("incoming", [(self.oil, 30)])
        receipt.algharb_picking_validate({str(receipt.move_ids.id): 30})
        self.assertEqual(self.oil.qty_available, 40)
        self.assertEqual(receipt.algharb_picking_detail()["lines"][0]["returnable"], 30)
        for bad in ({}, {str(receipt.move_ids.id): 31}, {str(receipt.move_ids.id): -1}, {"999999": 1}):
            with self.assertRaises(UserError):
                receipt.algharb_picking_return(bad)
        result = receipt.algharb_picking_return({str(receipt.move_ids.id): 12}, reason="Huile rance")
        back = self.Picking.browse(result["id"])
        self.assertEqual((back.state, back.picking_type_code, back.return_id), ("done", "outgoing", receipt))
        self.assertEqual(self.oil.qty_available, 28)
        detail = receipt.algharb_picking_detail()
        self.assertEqual(detail["lines"][0]["returnable"], 18)
        self.assertEqual([r["id"] for r in detail["returns"]], [back.id])
        self.assertEqual(back.algharb_picking_detail()["return_of"]["id"], receipt.id)
        # An open operation cannot be returned.
        with self.assertRaises(UserError):
            self._picking("incoming", [(self.oil, 1)]).algharb_picking_return({"1": 1})
