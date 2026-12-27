import base64
import io

from PIL import Image

from odoo.exceptions import UserError
from odoo.tests import TransactionCase, tagged


def picture(kind="JPEG", size=(900, 600)):
    out = io.BytesIO()
    Image.new("RGB", size, "green").save(out, kind)
    return base64.b64encode(out.getvalue()).decode()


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

    def test_picture(self):
        self.assertFalse(self.product.algharb_stock_detail()["image"])
        self.assertFalse(self.product.algharb_image())
        self.assertTrue(self.product.algharb_set_image(picture()))
        self.assertTrue(self.product.algharb_stock_detail()["image"])
        self.assertTrue(self.Product.algharb_stock_list("all", "HUI-1L")["rows"][0]["image"])
        small, large = self.product.algharb_image(256), self.product.algharb_image(1024)
        self.assertEqual(small["type"], "jpeg")
        self.assertEqual(Image.open(io.BytesIO(base64.b64decode(small["data"]))).size, (256, 171))
        self.assertEqual(Image.open(io.BytesIO(base64.b64decode(large["data"]))).size, (900, 600))
        for wrong in ("not base64!", base64.b64encode(b"<svg onload=alert(1)>").decode(), base64.b64encode(b"\xff\xd8\xff" + b"0" * (2 * 1024 * 1024)).decode()):
            with self.assertRaises(UserError):
                self.product.algharb_set_image(wrong)
        self.assertFalse(self.product.algharb_set_image(""))
        self.assertFalse(self.product.algharb_image())
        new = self.Product.browse(self.Product.algharb_create_stock_product({"name": "Miel 500g", "image": picture("PNG")}))
        self.assertEqual(new.algharb_image()["type"], "png")

    def test_find_barcode(self):
        self.product.barcode = "036000291452"
        self.assertEqual(self.Product.algharb_find_barcode(["0036000291452", "036000291452"])["id"], self.pid)
        self.assertFalse(self.Product.algharb_find_barcode(["6111242100992"]))
