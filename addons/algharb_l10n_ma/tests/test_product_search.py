from odoo.tests import TransactionCase, new_test_user, tagged


@tagged("post_install", "-at_install")
class TestProductSearch(TransactionCase):
    def test_sale_and_purchase_views(self):
        Tax = self.env["account.tax"]
        sale10 = Tax.create({"name": "Algharb test sale 10", "amount": 10, "type_tax_use": "sale"})
        buy10 = Tax.create({"name": "Algharb test purchase 10", "amount": 10, "type_tax_use": "purchase"})
        product = self.env["product.product"].create({
            "name": "Algharb Test Honey", "default_code": "ALG-HONEY", "list_price": 120, "standard_price": 78,
            "taxes_id": [(6, 0, sale10.ids)], "supplier_taxes_id": [(6, 0, buy10.ids)],
        })
        service = self.env["product.product"].create({"name": "Algharb Test Audit", "type": "service", "list_price": 900,
                                                      "taxes_id": [(5, 0, 0)]})
        Product = self.env["product.product"]
        [sale] = Product.algharb_product_search("ALG-HONEY")
        self.assertEqual((sale["id"], sale["price"], sale["vat"], sale["nature"]), (product.id, 120, 0.1, "goods"))
        [buy] = Product.algharb_product_search("ALG-HONEY", "purchase")
        self.assertEqual((buy["price"], buy["vat"]), (78, 0.1))
        # A user without accounting rights (a buyer, a salesperson) still gets the rates.
        clerk = new_test_user(self.env, "algharb_clerk", groups="base.group_user")
        [seen] = Product.with_user(clerk).algharb_product_search("ALG-HONEY", "purchase")
        self.assertEqual(seen["vat"], 0.1)
        [svc] = Product.algharb_product_search("Algharb Test Audit")
        self.assertEqual((svc["nature"], svc["vat"]), ("services", None))
        product.sale_ok = False
        self.assertEqual(Product.algharb_product_search("ALG-HONEY"), [])
        self.assertEqual(len(Product.algharb_product_search("ALG-HONEY", "purchase")), 1)
        self.assertEqual(Product.algharb_product_search("zz-nothing-zz"), [])
        service.unlink()
