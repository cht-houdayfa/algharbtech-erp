from odoo.exceptions import UserError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestWarehouses(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.Warehouse = cls.env["stock.warehouse"]
        cls.Picking = cls.env["stock.picking"]
        cls.Product = cls.env["product.product"]
        cls.main = cls.Warehouse.search([("company_id", "=", cls.env.company.id)], limit=1)
        cls.oil = cls.Product.browse(cls.Product.algharb_create_stock_product({"name": "Huile 1L", "code": "HUI-T", "qty": 50}))
        cls.milk = cls.Product.browse(cls.Product.algharb_create_stock_product({
            "name": "Lait 1L", "code": "LAIT-T", "tracking": "lot", "qty": 30, "lot": "L-A"}))

    def test_create_warehouse_and_transfer(self):
        for bad in ({"name": "", "code": "TNG"}, {"name": "Tanger", "code": "TANGER"}, {"name": "X", "code": self.main.code}):
            with self.assertRaises(UserError):
                self.Warehouse.algharb_warehouse_create(bad)
        wid = self.Warehouse.algharb_warehouse_create({"name": "Dépôt Tanger", "code": "tng", "city": "Tanger"})
        tanger = self.Warehouse.browse(wid)
        self.assertEqual((tanger.code, tanger.partner_id.city), ("TNG", "Tanger"))
        self.assertTrue(self.env.user.has_group("stock.group_stock_multi_warehouses"))
        rows = {r["code"]: r for r in self.Warehouse.algharb_warehouses()["rows"]}
        self.assertEqual(rows[self.main.code]["products"], 2)
        self.assertEqual(rows["TNG"]["products"], 0)

        with self.assertRaises(UserError):
            self.Picking.algharb_transfer_create(self.main.id, self.main.id, [{"product_id": self.oil.id, "qty": 1}])
        with self.assertRaises(UserError):
            self.Picking.algharb_transfer_create(self.main.id, wid, [])
        pid = self.Picking.algharb_transfer_create(self.main.id, wid, [
            {"product_id": self.oil.id, "qty": 20}, {"product_id": self.milk.id, "qty": 10}], note="Réassort Tanger")
        transfer = self.Picking.browse(pid)
        detail = transfer.algharb_picking_detail()
        self.assertEqual((detail["kind"], detail["warehouse"], detail["to_warehouse"]), ("internal", self.main.name, "Dépôt Tanger"))
        self.assertFalse(detail["can_return"])
        listing = self.Picking.algharb_operations("internal", "todo")
        self.assertIn(pid, [r["id"] for r in listing["rows"]])
        self.assertEqual(listing["waiting"]["internal"], 1)
        oil_move = transfer.move_ids.filtered(lambda m: m.product_id == self.oil)
        milk_move = transfer.move_ids - oil_move
        lot = self.env["stock.lot"].search([("name", "=", "L-A")])
        self.assertEqual([lot_["name"] for lot_ in next(l for l in detail["lines"] if l["move_id"] == milk_move.id)["available_lots"]], ["L-A"])
        transfer.algharb_picking_validate({str(oil_move.id): 20}, lots={str(milk_move.id): [{"lot_id": lot.id, "qty": 10}]})
        self.assertEqual(transfer.state, "done")

        self.assertEqual(self.oil.with_context(warehouse_id=wid).qty_available, 20)
        self.assertEqual(self.oil.with_context(warehouse_id=self.main.id).qty_available, 30)
        self.assertEqual(self.oil.qty_available, 50)
        per = {w["code"]: w["qty"] for w in self.oil.algharb_stock_detail()["warehouses"]}
        self.assertEqual(per, {self.main.code: 30, "TNG": 20})
        tanger_list = {r["code"]: r["qty"] for r in self.Product.algharb_stock_list(query="-T", warehouse_id=wid)["rows"]}
        self.assertEqual(tanger_list, {"HUI-T": 20, "LAIT-T": 10})
        # Counting in Tanger leaves the main warehouse alone.
        self.oil.algharb_set_quantity(18, warehouse_id=wid)
        self.assertEqual(self.oil.with_context(warehouse_id=wid).qty_available, 18)
        self.assertEqual(self.oil.with_context(warehouse_id=self.main.id).qty_available, 30)
        self.milk.algharb_set_lot_quantity("L-A", 9, warehouse_id=wid)
        self.assertEqual(self.milk.with_context(warehouse_id=wid).qty_available, 9)
        self.assertEqual(self.milk.with_context(warehouse_id=self.main.id).qty_available, 20)

    def test_stock_alerts(self):
        self.oil.algharb_set_min_qty(80)
        lot = self.env["stock.lot"].search([("product_id", "=", self.milk.id), ("name", "=", "L-A")])
        lot.expiration_date = "2020-01-01 00:00:00"
        alerts = self.Warehouse.algharb_stock_alerts()
        self.assertIn("L-A", [i["lot"] for i in alerts["expired"]["items"]])
        low = {i["product_id"]: i for i in alerts["low"]["items"]}
        self.assertEqual((low[self.oil.id]["forecast"], low[self.oil.id]["min"]), (50, 80))
        self.oil.algharb_set_min_qty(10)
        self.assertNotIn(self.oil.id, [i["product_id"] for i in self.Warehouse.algharb_stock_alerts()["low"]["items"]])
