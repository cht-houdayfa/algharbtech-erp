import base64

from odoo.exceptions import AccessError, UserError
from odoo.tests import TransactionCase, new_test_user, tagged


def b64(text):
    return base64.b64encode(text.encode("utf-8-sig")).decode()


CONTACTS = b64(
    "Raison sociale;Client ou fournisseur;ICE;E-mail;Ville;Pays\n"
    "Atlas Matériaux SARL;Client;1234567000089;contact@atlas.ma;Fès;\n"
    "Sahara Trans;Fournisseur;;;Agadir;Maroc\n"
    "Rif Négoce;Les deux;;;Tanger;France\n"
    "Bad Row;Client;12AB;;;\n"
    "Lune SA;Client;;;;Atlantide\n"
)
PRODUCTS = b64(
    "Name,Reference,Type,Sale price,Cost,VAT,Quantity\n"
    "Ciment 50kg,CIM-50,Goods,\"45,50\",38,20,120\n"
    "Pose carrelage,POSE,Service,300,,10,\n"
    "Sable fin,SAB-1,Goods,90,70,exonéré,15\n"
    "Brique,BRI-1,Goods,abc,,20,\n"
)


@tagged("post_install", "-at_install")
class TestImportApi(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        company = cls.env["res.company"].create({"name": "Import MA", "country_id": cls.env.ref("base.ma").id})
        cls.env["account.chart.template"].try_loading("ma", company=company, install_demo=False)
        cls.company = company
        cls.user = new_test_user(
            cls.env, login="importer", company_id=company.id, company_ids=[(6, 0, [company.id])],
            groups="base.group_user,base.group_partner_manager,stock.group_stock_manager,product.group_product_manager",
        )
        cls.Import = cls.env["algharb.import"].with_user(cls.user).with_company(company)
        cls.existing = cls.env["res.partner"].create({
            "name": "Sahara Trans", "is_company": True, "company_id": company.id, "phone": "0528000000",
        })

    def test_preview_contacts(self):
        result = self.Import.algharb_import_preview("contacts", "clients.csv", CONTACTS)
        actions = [(r["line"], r["action"]) for r in result["rows"]]
        self.assertEqual(actions, [(2, "create"), (3, "update"), (4, "create"), (5, "error"), (6, "error")])
        self.assertEqual(result["rows"][1]["match"]["id"], self.existing.id)
        self.assertEqual(result["rows"][4]["errors"], ["country"])
        self.assertEqual(result["counts"], {"create": 2, "update": 1, "skip": 0, "error": 2})
        self.assertTrue(result["can_import"])
        self.assertFalse(self.env["res.partner"].search([("name", "=", "Atlas Matériaux SARL")]))
        skip = self.Import.algharb_import_preview("contacts", "clients.csv", CONTACTS, update_existing=False)
        self.assertEqual(skip["counts"]["skip"], 1)

    def test_apply_contacts(self):
        result = self.Import.algharb_import_apply("contacts", "clients.csv", CONTACTS)
        self.assertEqual(result, {"created": 2, "updated": 1, "skipped": 2, "failed": []})
        Partner = self.env["res.partner"]
        atlas = Partner.search([("ma_ice", "=", "001234567000089")])
        self.assertEqual((atlas.name, atlas.customer_rank, atlas.supplier_rank), ("Atlas Matériaux SARL", 1, 0))
        self.assertEqual(atlas.country_id, self.env.ref("base.ma"))
        self.assertTrue(atlas.is_company)
        self.assertEqual((self.existing.supplier_rank, self.existing.city, self.existing.phone), (1, "Agadir", "0528000000"))
        rif = Partner.search([("name", "=", "Rif Négoce")])
        self.assertEqual((rif.customer_rank, rif.supplier_rank, rif.country_id.code), (1, 1, "FR"))
        # importing the same file again creates nothing new
        again = self.Import.algharb_import_apply("contacts", "clients.csv", CONTACTS)
        self.assertEqual((again["created"], again["updated"]), (0, 3))
        self.assertEqual(Partner.search_count([("name", "=", "Rif Négoce")]), 1)

    def test_apply_products_with_taxes_and_stock(self):
        result = self.Import.algharb_import_apply("products", "produits.csv", PRODUCTS)
        self.assertEqual(result, {"created": 3, "updated": 0, "skipped": 1, "failed": []})
        Product = self.env["product.product"].with_company(self.company)
        sale, purchase = self.company.algharb_ma_sale_taxes(), self.company.algharb_ma_purchase_taxes()
        ciment = Product.search([("default_code", "=", "CIM-50")])
        self.assertTrue(ciment.is_storable)
        self.assertEqual((ciment.list_price, ciment.standard_price, ciment.qty_available), (45.5, 38, 120))
        self.assertEqual(ciment.taxes_id.ids, [sale["20"]])
        self.assertEqual(ciment.supplier_taxes_id.ids, [purchase["goods_20"]])
        pose = Product.search([("default_code", "=", "POSE")])
        self.assertEqual(pose.type, "service")
        self.assertEqual(pose.supplier_taxes_id.ids, [purchase["services_10"]])
        sable = Product.search([("default_code", "=", "SAB-1")])
        self.assertEqual(sable.taxes_id.ids, [sale["0"]])
        self.assertFalse(sable.supplier_taxes_id)
        # a second file updates the counted stock and price
        update = b64("Reference;Prix de vente;Quantité\nCIM-50;47;100\n")
        result = self.Import.algharb_import_apply("products", "maj.csv", update)
        self.assertEqual((result["created"], result["updated"]), (0, 1))
        self.assertEqual((ciment.list_price, ciment.qty_available), (47, 100))

    def test_never_matches_own_company_or_staff(self):
        self.company.partner_id.write({"ma_ice": "001234567000089"})
        data = b64("Name;ICE;Email\nImport MA;001234567000089;x@y.ma\nimporter;;\n")
        result = self.Import.algharb_import_preview("contacts", "c.csv", data)
        self.assertEqual([r["action"] for r in result["rows"]], ["create", "create"])

    def test_rights_and_bad_files(self):
        reader = new_test_user(self.env, login="reader", company_id=self.company.id,
                               company_ids=[(6, 0, [self.company.id])], groups="base.group_user")
        Import = self.env["algharb.import"].with_user(reader).with_company(self.company)
        self.assertFalse(Import.algharb_import_preview("contacts", "c.csv", CONTACTS)["can_import"])
        with self.assertRaises(AccessError):
            Import.algharb_import_apply("contacts", "c.csv", CONTACTS)
        for filename, data, code in [("c.pdf", CONTACTS, "file_type"), ("c.csv", "%%%", "file_unreadable"),
                                     ("c.xlsx", b64("x"), "file_unreadable")]:
            with self.assertRaises(UserError) as caught:
                self.Import.algharb_import_preview("contacts", filename, data)
            self.assertEqual(caught.exception.args[0], code)
