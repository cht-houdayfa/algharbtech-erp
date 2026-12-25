from datetime import date, timedelta

from odoo.exceptions import AccessError, UserError
from odoo.tests import HttpCase, TransactionCase, new_test_user, tagged


class CashCase:
    @classmethod
    def _school(cls):
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        S = cls.S = cls.env["algharb.student"]
        cls.env.company.write({"algharb_school_transport_fee": 0, "algharb_school_sibling_discount": 0})
        year = S.algharb_school_year_save({"name": "2094-2095", "date_start": "2094-09-01", "date_end": "2095-06-30"})
        level = S.algharb_school_level_save({"name": "CE2-Q", "cycle": "primary", "tuition": 3000})
        klass = S.algharb_school_class_save({"name": "CE2-Q1", "year_id": year["id"], "level_id": level["id"]})
        cls.g = S.algharb_school_student_create({
            "name": "Sami Q", "class_id": klass["id"], "enrolment_date": "2094-09-01",
            "guardian": {"name": "Famille Caisse", "lang": "fr_FR"}})["guardian_id"]
        S.algharb_school_bill("2094-09-01", str(date.today() - timedelta(days=5)))
        cls.today = date.today()
        cls.clerk = new_test_user(cls.env, login="caisse.sec", name="Secrétaire Caisse",
                                  groups="algharb_school_ma.group_school_user")

    def _close(self, counts, day=None, reason="", env=None):
        S = self.S if env is None else env
        seen = S.algharb_school_cash(str(day or self.today))
        return S.algharb_school_cash_close(str(day or self.today), counts, reason, seen["expected"])


@tagged("post_install", "-at_install")
class TestSchoolCash(CashCase, TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls._school()

    def test_cash_always_goes_to_the_register(self):
        self.env["res.lang"]._activate_lang("fr_FR")
        S = self.S.with_context(lang="fr_FR")
        bank = self.env["account.journal"].search([("type", "=", "bank"), ("company_id", "=", self.env.company.id)], limit=1)
        res = S.algharb_school_pay(self.g, 500, "cash", journal_id=bank.id)
        payment = self.env["account.payment"].browse(res["payments"][0]["id"])
        register = self.env.company.algharb_school_cash_journal_id
        self.assertEqual((payment.journal_id, register.type, payment.state), (register, "cash", "paid"))
        self.assertIn(register.default_account_id, payment.move_id.line_ids.account_id)
        self.assertEqual(register.with_context(lang="en_US").name, "School Cash Register")
        for method in ("cheque", "transfer"):
            res = S.algharb_school_pay(self.g, 100, method)
            self.assertEqual(self.env["account.payment"].browse(res["payments"][0]["id"]).journal_id.type, "bank")
            with self.assertRaises(UserError):
                S.algharb_school_pay(self.g, 100, method, journal_id=register.id)

    def test_the_day(self):
        S = self.S.with_user(self.clerk)
        S.algharb_school_pay(self.g, 1000, "cash")
        S.algharb_school_pay(self.g, 300, "cheque")
        S.algharb_school_pay(self.g, 200, "transfer")
        S.algharb_school_cash_move("expense", 150, "Papier", category="office")
        S.algharb_school_cash_move("deposit", 600, "Remise 12")
        S.algharb_school_cash_move("topup", 50, "Monnaie")
        day = S.algharb_school_cash()
        self.assertEqual((day["opening"], day["cash_in"], day["cash_out"], day["expected"]), (0, 1050, 750, 300))
        self.assertEqual([(m["kind"], m["in"], m["out"], m["balance"], m["by"]) for m in day["movements"]], [
            ("payment", 1000, 0, 1000, "Secrétaire Caisse"), ("expense", 0, 150, 850, "Secrétaire Caisse"),
            ("deposit", 0, 600, 250, "Secrétaire Caisse"), ("topup", 50, 0, 300, "Secrétaire Caisse")])
        self.assertEqual(day["movements"][0]["label"], "Famille Caisse")
        self.assertEqual((day["other"]["cheque"], day["other"]["transfer"]),
                         ({"count": 1, "total": 300}, {"count": 1, "total": 200}))

    def test_moves_refused(self):
        S = self.S
        S.algharb_school_pay(self.g, 100, "cash")
        for args in (("expense", 10, "", "office"), ("expense", 0, "x", "office"), ("expense", 10, "x", "bad"),
                     ("expense", 101, "x", "office"), ("deposit", 100.5, "x"), ("other", 1, "x")):
            with self.assertRaises(UserError):
                S.algharb_school_cash_move(*args[:3], category=args[3] if len(args) > 3 else None)
        with self.assertRaises(UserError):
            S.algharb_school_cash_move("topup", 5, "x", date=str(self.today + timedelta(days=1)))

    def test_wrong_move_cancelled_before_closing(self):
        S = self.S
        S.algharb_school_pay(self.g, 500, "cash")
        move = S.algharb_school_cash_move("expense", 200, "Erreur", category="other")["id"]
        self.assertTrue(S.algharb_school_cash()["movements"][1]["can_cancel"])
        S.algharb_school_cash_cancel(move)
        self.assertEqual(S.algharb_school_cash()["expected"], 500)
        self.assertEqual(self.env["account.move"].browse(move).state, "cancel")
        payment = self.env["account.payment"].search([("partner_id", "=", self.g)], limit=1)
        with self.assertRaises(UserError):  # not a movement typed on this page
            S.algharb_school_cash_cancel(payment.move_id.id)

    def test_closing(self):
        S = self.S.with_user(self.clerk)
        S.algharb_school_pay(self.g, 1000, "cash")
        with self.assertRaises(UserError):  # 990 counted: explain the difference
            self._close({"200": 4, "100": 1, "20": 4, "10": 1}, env=S)
        with self.assertRaises(UserError):  # what was seen is no longer true
            S.algharb_school_cash_close(str(self.today), {"200": 5}, "", 900)
        closing = self._close({"200": 4, "100": 1, "20": 4, "10": 1}, reason="Rendu en trop", env=S)["closing"]
        self.assertEqual((closing["counted"], closing["difference"], closing["reason"], closing["by"], closing["state"]),
                         (990, -10, "Rendu en trop", "Secrétaire Caisse", "closed"))
        day = S.algharb_school_cash()
        self.assertEqual((day["expected"], day["cash_out"], len(day["movements"])), (1000, 0, 1))  # as it was closed
        tomorrow = S.algharb_school_cash(str(self.today + timedelta(days=1)))
        self.assertEqual(tomorrow["opening"], 990)
        with self.assertRaises(UserError):
            self._close({"200": 5}, env=S)  # already closed

    def test_a_closed_day_is_locked(self):
        S = self.S
        S.algharb_school_pay(self.g, 1000, "cash")
        expense = S.algharb_school_cash_move("expense", 100, "Colle", category="office")["id"]
        self._close({"200": 4, "100": 1})
        for day in (self.today, self.today - timedelta(days=2)):
            with self.assertRaises(UserError):
                S.algharb_school_pay(self.g, 100, "cash", date=str(day))
            with self.assertRaises(UserError):
                S.algharb_school_cash_move("topup", 5, "x", date=str(day))
        with self.assertRaises(UserError):
            S.algharb_school_cash_cancel(expense)
        payment = self.env["account.payment"].search([("partner_id", "=", self.g), ("journal_id.type", "=", "cash")])
        with self.assertRaises(UserError):
            payment.action_draft()
        S.algharb_school_pay(self.g, 100, "transfer")  # the bank is not concerned

    def test_only_the_director_reopens(self):
        S = self.S
        S.algharb_school_pay(self.g, 1000, "cash")
        closing = self._close({"200": 4}, reason="Manque")["closing"]
        with self.assertRaises(AccessError):
            S.with_user(self.clerk).algharb_school_cash_reopen(closing["id"], "Erreur")
        with self.assertRaises(UserError):
            S.algharb_school_cash_reopen(closing["id"], " ")
        S.algharb_school_cash_reopen(closing["id"], "Billet retrouvé")
        day = S.algharb_school_cash()
        self.assertEqual((day["expected"], day["closing"]), (1000, None))
        S.algharb_school_pay(self.g, 200, "cash")
        self._close({"200": 6})
        rows = S.algharb_school_cash_closings()["closings"]
        self.assertEqual([(r["state"], r["counted"], r["reopen_reason"]) for r in rows],
                         [("closed", 1200, ""), ("reopened", 800, "Billet retrouvé")])
        self.assertEqual(rows[1]["reopened_by"], self.env.user.name)

    def test_days_closed_in_order(self):
        S = self.S
        yesterday = self.today - timedelta(days=1)
        S.algharb_school_pay(self.g, 400, "cash", date=str(yesterday))
        S.algharb_school_pay(self.g, 200, "cash")
        self.assertEqual(S.algharb_school_cash()["pending"], str(yesterday))
        with self.assertRaises(UserError):
            self._close({"200": 3})
        first = self._close({"200": 2}, day=yesterday)["closing"]
        with self.assertRaises(UserError):
            self._close({}, day=self.today + timedelta(days=1))
        self._close({"200": 3})
        with self.assertRaises(UserError):  # only the last closing is reopened
            S.algharb_school_cash_reopen(first["id"], "Trop tard")

    def test_first_amount_in_the_drawer(self):
        S = self.S
        self.assertTrue(S.algharb_school_cash()["can_start"])
        with self.assertRaises(AccessError):
            S.with_user(self.clerk).algharb_school_cash_start(700)
        S.algharb_school_cash_start(700)
        S.algharb_school_cash_start(800)  # corrected
        S.algharb_school_pay(self.g, 200, "cash")
        day = S.algharb_school_cash()
        self.assertEqual((day["opening"], day["cash_in"], day["expected"]), (800, 200, 1000))
        self._close({"200": 5})
        self.assertFalse(S.algharb_school_cash()["can_start"])
        with self.assertRaises(UserError):
            S.algharb_school_cash_start(100)

    def test_the_first_amount_is_not_a_day_to_close(self):
        S = self.S
        S.algharb_school_cash_start(700, str(self.today - timedelta(days=1)))
        S.algharb_school_pay(self.g, 200, "cash")
        self.assertIsNone(S.algharb_school_cash()["pending"])
        self.assertEqual(self._close({"200": 4, "100": 1})["closing"]["counted"], 900)

    def test_teachers_have_no_access(self):
        teacher = new_test_user(self.env, login="caisse.prof", groups="algharb_school_ma.group_school_teacher")
        with self.assertRaises(AccessError):
            self.S.with_user(teacher).algharb_school_cash()


@tagged("post_install", "-at_install")
class TestSchoolCashReport(CashCase, HttpCase):
    def test_report(self):
        self._school()
        for lang in ("fr_FR", "ar_001"):
            self.env["res.lang"]._activate_lang(lang)
        self.S.algharb_school_pay(self.g, 1000, "cash")
        self.S.algharb_school_pay(self.g, 300, "cheque")
        closing = self._close({"200": 4}, reason="Billet manquant")["closing"]
        html = self.env["ir.actions.report"]._render_qweb_html(
            "algharb_school_ma.report_school_cash_closing", [closing["id"]], {"lang": "en_US"})[0].decode()
        for text in ("Daily Cash Closing", "Famille Caisse", "Billet manquant", "Cheques received"):
            self.assertIn(text, html)
        key = self.env["res.users.apikeys"].with_user(self.clerk).sudo()._generate("rpc", "caisse", False)
        res = self.url_open(f"/algharb/school/cash-closing/{closing['id']}/pdf?lang=ar",
                            headers={"Authorization": f"Bearer {key}"}, allow_redirects=False)
        self.assertEqual((res.status_code, res.headers["Content-Type"]), (200, "application/pdf"))
        self.S.algharb_school_cash_reopen(closing["id"], "Erreur")
        res = self.url_open(f"/algharb/school/cash-closing/{closing['id']}/pdf",
                            headers={"Authorization": f"Bearer {key}"}, allow_redirects=False)
        self.assertEqual(res.status_code, 404)
