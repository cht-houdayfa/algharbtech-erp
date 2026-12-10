from datetime import timedelta

from odoo import fields
from odoo.exceptions import UserError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestMrp(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("mrp.group_mrp_manager").id),
                                  (4, cls.env.ref("stock.group_stock_manager").id)]
        cls.Bom = cls.env["mrp.bom"]
        cls.Production = cls.env["mrp.production"]
        category = cls.env["product.category"].create({"name": "Huilerie", "property_cost_method": "average"})
        Product = cls.env["product.product"]
        cls.bulk = Product.browse(Product.algharb_create_stock_product({
            "name": "Huile d'olive vrac (L)", "code": "HV", "tracking": "lot", "use_expiry": True, "cost": 40}))
        cls.bottle = Product.create({"name": "Bouteille verre 1L", "default_code": "BT1", "type": "consu",
                                     "is_storable": True, "standard_price": 3})
        cls.label = Product.create({"name": "Étiquette", "default_code": "ET", "type": "consu",
                                    "is_storable": True, "standard_price": 0.5})
        cls.oil = Product.create({"name": "Huile d'olive extra 1L", "default_code": "HO1", "type": "consu",
                                  "is_storable": True, "tracking": "lot", "use_expiration_date": True,
                                  "list_price": 75, "categ_id": category.id})
        (cls.bulk | cls.bottle | cls.label).categ_id = category
        today = fields.Date.today()
        cls.bulk.algharb_set_lot_quantity("V-OLD", 5, fields.Date.to_string(today - timedelta(days=3)))
        cls.bulk.algharb_set_lot_quantity("V-A", 30, fields.Date.to_string(today + timedelta(days=60)))
        cls.bulk.algharb_set_lot_quantity("V-B", 50, fields.Date.to_string(today + timedelta(days=200)))
        cls.bottle.algharb_set_quantity(100)
        cls.label.algharb_set_quantity(100)

    def test_bom_and_production(self):
        with self.assertRaises(UserError):
            self.Bom.algharb_bom_save({"product_id": self.oil.id, "lines": []})
        with self.assertRaises(UserError):
            self.Bom.algharb_bom_save({"product_id": self.oil.id, "lines": [{"product_id": self.oil.id, "qty": 1}]})
        bom = self.Bom.browse(self.Bom.algharb_bom_save({
            "product_id": self.oil.id, "quantity": 10, "code": "MISE-1L", "lines": [
                {"product_id": self.bulk.id, "qty": 10}, {"product_id": self.bottle.id, "qty": 10},
                {"product_id": self.label.id, "qty": 10}]}))
        detail = bom.algharb_bom_detail()
        self.assertEqual((detail["total_cost"], detail["unit_cost"]), (435, 43.5))
        self.assertIn(bom.id, [r["id"] for r in self.Bom.algharb_boms("HO1")["rows"]])
        # 40 bottles: needs 40 L of bulk oil, 35 in good lots -> refused, then 30 made.
        order = self.Production.browse(self.Production.algharb_production_create(bom.id, 40, extra_cost=2))
        self.assertEqual(order.state, "confirmed")
        info = order.algharb_production_detail()
        bulk_row = next(c for c in info["components"] if c["product"]["id"] == self.bulk.id)
        self.assertEqual((bulk_row["needed"], bulk_row["available"]), (40, 80))
        self.assertEqual([l["name"] for l in bulk_row["available_lots"]], ["V-OLD", "V-A", "V-B"])
        self.assertEqual(info["estimated_cost"], 40 * 43.5 + 80)
        with self.assertRaises(UserError):
            order.algharb_production_produce(50)
        done = order.algharb_production_produce(36, lot_name="HO-2612")
        self.assertEqual(done["state"], "done")
        bulk_done = next(c for c in done["components"] if c["product"]["id"] == self.bulk.id)
        self.assertEqual(sorted((l["name"], l["qty"]) for l in bulk_done["lots"]), [("V-A", 30), ("V-B", 6)])
        self.assertEqual(done["lot_details"][0]["name"], "HO-2612")
        self.assertEqual(self.oil.qty_available, 36)
        self.assertEqual(self.bottle.qty_available, 64)
        # Cost: 36 L at 40 + 36 bottles at 3 + 36 labels at 0.5 + 2 per unit.
        self.assertAlmostEqual(done["unit_cost"], 45.5)
        # The 4 left stay as a new order; the expired lot is never used.
        self.assertEqual(len(done["related"]), 1)
        rest = self.Production.browse(done["related"][0]["id"])
        self.assertEqual(rest.product_qty, 4)
        with self.assertRaises(UserError):
            rest.algharb_production_produce(4, lots={str(rest.move_raw_ids.filtered(
                lambda m: m.product_id == self.bulk).id): [
                    {"lot_id": self.env["stock.lot"].search([("name", "=", "V-OLD")]).id, "qty": 4}]})
        rest.algharb_production_cancel()
        self.assertEqual(rest.state, "cancel")
        self.assertEqual(self.Production.algharb_productions("done")["rows"][0]["id"], order.id)

    def test_short_component_refused(self):
        bom = self.Bom.browse(self.Bom.algharb_bom_save({
            "product_id": self.oil.id, "lines": [{"product_id": self.label.id, "qty": 1},
                                                 {"product_id": self.bottle.id, "qty": 1}]}))
        order = self.Production.browse(self.Production.algharb_production_create(bom.id, 150))
        self.assertEqual(order.algharb_production_detail()["status"], "waiting")
        with self.assertRaises(UserError):
            order.algharb_production_produce(150)
        done = order.algharb_production_produce(100, backorder=False)
        self.assertEqual((done["state"], done["related"]), ("done", []))
        self.assertTrue(done["lots"])
