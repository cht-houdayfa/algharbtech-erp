from odoo.exceptions import UserError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestPos(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.Config = cls.env["pos.config"]
        cls.env.user.group_ids = [(4, cls.env.ref("point_of_sale.group_pos_manager").id)]
        tax = cls.env["account.tax"].create({"name": "TVA 20% test", "amount": 20, "type_tax_use": "sale",
                                             "company_id": cls.env.company.id})
        cls.tea = cls.env["product.product"].create({
            "name": "Thé vert 500g", "default_code": "THE-T", "type": "consu", "is_storable": True,
            "list_price": 50, "taxes_id": [(6, 0, tax.ids)], "available_in_pos": True,
        })
        cls.tea.algharb_set_quantity(30)
        warehouse = cls.env["stock.warehouse"].search([("company_id", "=", cls.env.company.id)], limit=1)
        cls.config = cls.Config.browse(cls.Config.algharb_pos_create("Magasin Test", warehouse.id))

    def _methods(self):
        methods = {m.type: m.id for m in self.config._algharb_methods()}
        self.assertEqual(set(methods), {"cash", "bank"})
        return methods

    def test_sell_and_close(self):
        with self.assertRaises(UserError):
            self.Config.algharb_pos_create("magasin test")
        overview = {r["id"]: r for r in self.Config.algharb_pos_overview()["registers"]}
        self.assertFalse(overview[self.config.id]["session"])
        session = self.env["pos.session"].browse(self.config.algharb_pos_open(200))
        self.assertEqual(session.state, "opened")
        catalog = {p["id"]: p for p in session.algharb_pos_catalog("THE-T")}
        self.assertEqual((catalog[self.tea.id]["price"], catalog[self.tea.id]["qty"]), (60, 30))
        m = self._methods()
        # 2 teas (120) with 10% off one line -> 108; 100 card + 20 cash -> 12 change.
        with self.assertRaises(UserError):
            session.algharb_pos_sell([{"product_id": self.tea.id, "qty": 2}], [{"method_id": m["cash"], "amount": 50}])
        with self.assertRaises(UserError):
            session.algharb_pos_sell([{"product_id": self.tea.id, "qty": 2}], [{"method_id": m["bank"], "amount": 130}])
        ticket = session.algharb_pos_sell([{"product_id": self.tea.id, "qty": 2, "discount": 10}],
                                          [{"method_id": m["bank"], "amount": 100}, {"method_id": m["cash"], "amount": 20}])
        self.assertEqual((ticket["total"], ticket["change"]), (108, 12))
        self.assertEqual(ticket["taxes"], [{"rate": 20, "base": 90, "amount": 18}])
        self.assertEqual(self.tea.qty_available, 28)
        ticket2 = session.algharb_pos_sell([{"product_id": self.tea.id, "qty": 1}], [{"method_id": m["cash"], "amount": 60}])
        self.assertEqual(ticket2["change"], 0)
        detail = session.algharb_pos_session_detail()
        self.assertEqual((detail["orders"], detail["total"], detail["cash_expected"]), (2, 168, 268))
        methods = {r["type"]: r for r in detail["methods"]}
        self.assertEqual((methods["cash"]["amount"], methods["bank"]["amount"]), (68, 100))
        closed = session.algharb_pos_close(263)
        self.assertEqual((closed["state"], closed["cash_expected"], closed["cash_counted"], closed["cash_difference"]),
                         ("closed", 268, 263, -5))
        self.assertTrue(session.move_id)
        with self.assertRaises(UserError):
            session.algharb_pos_sell([{"product_id": self.tea.id, "qty": 1}], [{"method_id": m["cash"], "amount": 60}])
        self.assertEqual(self.env["pos.session"].algharb_pos_sessions()["rows"][0]["id"], session.id)
