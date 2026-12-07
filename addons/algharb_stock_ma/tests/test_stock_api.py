from odoo.exceptions import UserError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestStockApi(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.Product = cls.env["product.product"]
        cls.pid = cls.Product.algharb_create_stock_product({
            "name": "Huile d'olive 1L", "code": "HUI-1L", "price": 85, "cost": 60, "qty": 40, "min_qty": 10,
        })
        cls.product = cls.Product.browse(cls.pid)
        cls.empty = cls.Product.browse(cls.Product.algharb_create_stock_product({"name": "Semoule 5kg", "code": "SEM-5"}))
        cls.service = cls.Product.create({"name": "Livraison", "type": "service"})

    def test_create_with_opening_stock(self):
        self.assertTrue(self.product.is_storable)
        self.assertEqual(self.product.qty_available, 40)
        detail = self.product.algharb_stock_detail()
        self.assertEqual((detail["min_qty"], detail["status"], detail["value"]), (10, "ok", 2400))
        self.assertEqual(detail["moves"][0]["kind"], "inventory")
        self.assertEqual(detail["moves"][0]["qty"], 40)
        with self.assertRaises(UserError):
            self.Product.algharb_create_stock_product({"name": "  "})

    def test_adjust_and_filters(self):
        self.product.algharb_set_quantity(8)
        self.assertEqual(self.product.qty_available, 8)
        data = self.Product.algharb_stock_list("low", "HUI")
        self.assertEqual([r["id"] for r in data["rows"]], [self.pid])
        self.assertEqual(data["rows"][0]["status"], "low")
        everything = self.Product.algharb_stock_list()
        ids = [r["id"] for r in everything["rows"]]
        self.assertIn(self.empty.id, ids)
        self.assertNotIn(self.service.id, ids)
        self.assertGreaterEqual(everything["totals"]["out"], 1)
        out = self.Product.algharb_stock_list("out", "SEM")
        self.assertEqual([r["id"] for r in out["rows"]], [self.empty.id])
        with self.assertRaises(UserError):
            self.product.algharb_set_quantity(-1)
        with self.assertRaises(UserError):
            self.service.algharb_set_quantity(3)

    def test_min_qty_rule(self):
        self.product.algharb_set_min_qty(50)
        self.assertEqual(self.product.algharb_stock_detail()["status"], "low")
        self.product.algharb_set_min_qty(0)
        self.assertEqual(self.product.algharb_stock_detail()["min_qty"], 0)
