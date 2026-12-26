from odoo.exceptions import AccessError, UserError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestPos(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.Config = cls.env["pos.config"]
        # Invoices of a Moroccan company need them.
        cls.env.company.partner_id.write({"ma_ice": "001234567000089", "ma_if": "12345678"})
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

    def test_lots_customer_invoice_refund_cash_moves(self):
        m = self._methods()
        milk = self.env["product.product"].browse(self.env["product.product"].algharb_create_stock_product({
            "name": "Lait 1L", "code": "LAIT-P", "tracking": "lot", "use_expiry": True, "qty": 4, "lot": "L-OLD", "price": 10}))
        milk.algharb_set_lot_quantity("L-NEW", 10, expiry="2099-01-01")
        old = self.env["stock.lot"].search([("product_id", "=", milk.id), ("name", "=", "L-OLD")])
        old.expiration_date = "2098-01-01 00:00:00"
        expired = self.env["stock.lot"].create({"product_id": milk.id, "name": "L-EXP", "expiration_date": "2020-01-01"})
        self.env["stock.quant"]._update_available_quantity(milk, self.config.picking_type_id.default_location_src_id, 50, lot_id=expired)
        session = self.env["pos.session"].browse(self.config.algharb_pos_open(0))
        customer = self.env["res.partner"].create({"name": "Client Comptoir", "phone": "0612345678"})
        self.assertEqual([c["id"] for c in session.algharb_pos_customers("0612345")], [customer.id])
        with self.assertRaises(UserError):
            session.algharb_pos_sell([{"product_id": milk.id, "qty": 20}], [{"method_id": m["cash"], "amount": 500}])
        with self.assertRaises(UserError):  # invoice without customer
            session.algharb_pos_sell([{"product_id": milk.id, "qty": 1}], [{"method_id": m["cash"], "amount": 100}], invoice=True)
        ticket = session.algharb_pos_sell([{"product_id": milk.id, "qty": 6}], [{"method_id": m["bank"], "amount": 60}],
                                          partner_id=customer.id, invoice=True)
        self.assertEqual([l["lot"] for l in ticket["lines"]], ["L-OLD", "L-NEW"])
        self.assertEqual([l["qty"] for l in ticket["lines"]], [4, 2])
        self.assertTrue(ticket["invoice"])
        order = self.env["pos.order"].browse(ticket["id"])
        self.assertEqual(order.picking_ids.state, "done")
        self.assertEqual(milk.with_context(lot_id=old.id).qty_available, 0)
        # Two bottles of the newest lot come back, refunded in cash.
        with self.assertRaises(UserError):
            order.algharb_pos_refund({str(ticket["lines"][1]["id"]): 3}, m["cash"])
        refund = order.algharb_pos_refund({str(ticket["lines"][1]["id"]): 2}, m["cash"])
        self.assertTrue(refund["refund"])
        self.assertEqual(refund["total"], -ticket["lines"][1]["total"])
        self.assertEqual(refund["lines"][0]["total"], refund["total"])
        self.assertEqual(refund["lines"][0]["unit"], ticket["lines"][1]["unit"])
        self.assertAlmostEqual(sum(t["base"] + t["amount"] for t in refund["taxes"]), refund["total"])
        self.assertEqual([l["refundable"] for l in order.algharb_pos_ticket()["lines"]], [4, 0])
        # Cash moves.
        with self.assertRaises(UserError):
            session.algharb_pos_cash_move("out", 1000, "Banque")
        session.algharb_pos_cash_move("in", 300, "Monnaie")
        detail = session.algharb_pos_cash_move("out", 100, "Achat fournitures")
        self.assertEqual([c["amount"] for c in detail["cash_moves"]], [300, -100])
        self.assertEqual(detail["cash_expected"], 300 - 100 + refund["total"])


    def _customer(self, session, name="Fatima", phone="0661 11 22 33"):
        return session.algharb_pos_customer_create(name, phone)["id"]

    def test_credit_needs_the_option_and_a_customer(self):
        self.config.algharb_pos_set_credit(True)
        self.config.algharb_pos_set_credit(True)  # twice changes nothing
        methods = {m.type: m.id for m in self.config._algharb_methods()}
        self.assertEqual(list(methods), ["cash", "bank", "pay_later"])
        self.assertTrue(self.config._algharb_row()["credit"])
        session = self.env["pos.session"].browse(self.config.algharb_pos_open(100))
        with self.assertRaises(UserError):  # not while the till is open
            self.config.algharb_pos_set_credit(False)
        tea = [{"product_id": self.tea.id, "qty": 1}]  # 60 MAD
        with self.assertRaises(UserError):
            session.algharb_pos_sell(tea, [{"method_id": methods["pay_later"], "amount": 60}])
        customer = self._customer(session)
        with self.assertRaises(UserError):  # more credit than the total would hand out cash
            session.algharb_pos_sell(tea, [{"method_id": methods["pay_later"], "amount": 60},
                                           {"method_id": methods["cash"], "amount": 20}], partner_id=customer)
        self.assertEqual(self.env["res.partner"].browse(customer)._algharb_debt_balance(), 0)
        with self.assertRaises(UserError):  # the same phone, typed another way
            session.algharb_pos_customer_create("Autre", "+212 661-112233")
        with self.assertRaises(UserError):
            session.algharb_pos_customer_create("", "0661000000")

    def test_credit_sale_paid_back(self):
        self.config.algharb_pos_set_credit(True)
        methods = {m.type: m.id for m in self.config._algharb_methods()}
        session = self.env["pos.session"].browse(self.config.algharb_pos_open(100))
        Partner = self.env["res.partner"]
        customer = Partner.browse(self._customer(session))
        # 3 teas = 180: 30 in cash, 150 on credit.
        ticket = session.algharb_pos_sell([{"product_id": self.tea.id, "qty": 3}], [
            {"method_id": methods["cash"], "amount": 30}, {"method_id": methods["pay_later"], "amount": 150}],
            partner_id=customer.id)
        self.assertEqual((ticket["change"], ticket["balance"]), (0, 150))
        self.assertEqual(session.algharb_pos_customers("Fatima")[0]["balance"], 150)
        with self.assertRaises(UserError):
            customer.algharb_debt_pay(session.id, methods["cash"], 151)
        with self.assertRaises(UserError):
            customer.algharb_debt_pay(session.id, methods["pay_later"], 10)
        self.assertEqual(customer.algharb_debt_pay(session.id, methods["cash"], 50)["balance"], 100)
        self.assertEqual(customer.algharb_debt_pay(session.id, methods["bank"], 20)["balance"], 80)
        # One tea comes back, taken off the account.
        order = self.env["pos.order"].browse(ticket["id"])
        order.algharb_pos_refund({str(ticket["lines"][0]["id"]): 1}, methods["pay_later"])
        self.assertEqual(customer._algharb_debt_balance(), 20)
        listed = Partner.algharb_debt_list("fatima")
        self.assertEqual([(r["id"], r["balance"], r["last_amount"]) for r in listed["rows"]], [(customer.id, 20, 20)])
        today = self.env["pos.config"].algharb_pos_today()
        self.assertEqual((today["sales"], today["orders"], today["cash"], today["credit"], today["debts_paid"]),
                         (120, 1, 30, 90, 70))
        # The drawer: 100 + 30 + the 50 paid back in cash (not the card's 20, not the credit).
        detail = session.algharb_pos_session_detail()
        self.assertEqual(detail["cash_expected"], 180)
        self.assertEqual(detail["cash_moves"], [])
        self.assertEqual(sorted(p["amount"] for p in detail["debt_payments"]), [20, 50])
        closed = session.algharb_pos_close(180)
        self.assertEqual((closed["state"], closed["cash_difference"]), ("closed", 0))
        # Closing moves the debt into accounting: the balance must not change, and payments are matched.
        self.assertEqual(customer._algharb_debt_balance(), 20)
        entries = customer.algharb_debt_detail()["entries"]
        self.assertEqual(sorted(e["amount"] for e in entries), [-60, -50, -20, 150])
        self.assertAlmostEqual(sum(e["amount"] for e in entries), 20)
        receivable = self.env["account.move.line"].search([
            ("partner_id", "=", customer.id), ("account_id.account_type", "=", "asset_receivable")])
        self.assertAlmostEqual(sum(receivable.mapped("amount_residual")), 20)
        self.assertFalse(receivable.filtered(lambda l: l.amount_residual < 0))
        # The rest is paid the next day.
        session = self.env["pos.session"].browse(self.config.algharb_pos_open(180))
        self.assertEqual(customer.algharb_debt_pay(session.id, methods["cash"], 20)["balance"], 0)
        self.assertFalse(receivable.filtered(lambda l: not l.reconciled))
        self.assertFalse(Partner.algharb_debt_list("fatima")["rows"])
        self.assertEqual(session.algharb_pos_close(200)["cash_difference"], 0)

    def test_invoiced_credit_sale(self):
        self.config.algharb_pos_set_credit(True)
        methods = {m.type: m.id for m in self.config._algharb_methods()}
        session = self.env["pos.session"].browse(self.config.algharb_pos_open(0))
        customer = self.env["res.partner"].browse(self._customer(session))
        ticket = session.algharb_pos_sell([{"product_id": self.tea.id, "qty": 1}],
                                          [{"method_id": methods["pay_later"], "amount": 60}], customer.id, invoice=True)
        self.assertEqual(ticket["balance"], 60)  # once: on the invoice, not also as a sale
        customer.algharb_debt_pay(session.id, methods["cash"], 60)
        invoice = self.env["account.move"].browse(ticket["invoice"]["id"])
        self.assertIn(invoice.payment_state, ("paid", "in_payment"))
        session.algharb_pos_close(60)
        self.assertEqual(customer._algharb_debt_balance(), 0)
        self.assertEqual(sorted(e["amount"] for e in customer.algharb_debt_detail()["entries"]), [-60, 60])

    def test_cashier_without_accounting_rights(self):
        self.config.algharb_pos_set_credit(True)
        methods = {m.type: m.id for m in self.config._algharb_methods()}
        cashier = self.env["res.users"].with_context(no_reset_password=True).create({
            "name": "Caissier", "login": "caissier-test", "tz": "Africa/Casablanca",
            "group_ids": [(6, 0, [self.env.ref("base.group_user").id, self.env.ref("point_of_sale.group_pos_user").id])]})
        session = self.env["pos.session"].with_user(cashier).browse(
            self.config.with_user(cashier).algharb_pos_open(0))
        customer = session.env["res.partner"].browse(self._customer(session, "Brahim", ""))
        session.algharb_pos_sell([{"product_id": self.tea.id, "qty": 1}],
                                 [{"method_id": methods["pay_later"], "amount": 60}], customer.id)
        self.assertEqual(customer.algharb_debt_pay(session.id, methods["cash"], 10)["balance"], 50)
        self.assertEqual(customer.algharb_debt_detail()["balance"], 50)
        self.assertTrue(session.env["pos.config"].algharb_pos_today()["tills"])
        self.assertEqual(session.algharb_pos_close(10)["state"], "closed")
        # Someone without the till sees no customer's debts.
        clerk = self.env["res.users"].with_context(no_reset_password=True).create({
            "name": "Autre", "login": "autre-test", "group_ids": [(6, 0, [self.env.ref("base.group_user").id])]})
        with self.assertRaises(AccessError):
            customer.with_user(clerk).algharb_debt_detail()

    def test_weight_and_categories(self):
        Product = self.env["product.product"]
        olives = Product.browse(Product.algharb_create_stock_product(
            {"name": "Olives vertes", "uom": "kg", "price": 24, "qty": 10, "shelf": "Vrac"}))
        self.assertEqual(olives.uom_id, self.env.ref("uom.product_uom_kgm"))
        Product.algharb_create_stock_product({"name": "Lentilles", "uom": "kg", "price": 18, "shelf": "vrac"})
        self.assertEqual(Product.algharb_shelves().count("Vrac"), 1)
        session = self.env["pos.session"].browse(self.config.algharb_pos_open(0))
        shelf = next(c for c in session.algharb_pos_categories() if c["name"] == "Vrac")
        found = session.algharb_pos_catalog(category_id=shelf["id"])
        self.assertEqual([(p["name"], p["weighed"]) for p in found], [("Lentilles", True), ("Olives vertes", True)])
        self.assertFalse(session.algharb_pos_catalog("THE-T")[0]["weighed"])
        ticket = session.algharb_pos_sell([{"product_id": olives.id, "qty": 0.35}],
                                          [{"method_id": self._methods()["cash"], "amount": 8.4}])
        self.assertEqual(ticket["total"], 8.4)
        self.assertAlmostEqual(olives.qty_available, 9.65)
        olives.algharb_update_product({"name": "Olives", "price": 26, "cost": 15, "shelf": ""})
        self.assertEqual((olives.name, olives.list_price, olives.standard_price), ("Olives", 26, 15))
        self.assertFalse(olives.pos_categ_ids)
        self.assertEqual(olives.algharb_stock_detail()["shelf"], "")
