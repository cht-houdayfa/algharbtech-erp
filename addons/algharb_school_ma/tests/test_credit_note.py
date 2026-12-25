from datetime import date

from odoo.exceptions import AccessError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestSchoolCreditNote(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        S = cls.S = cls.env["algharb.student"]
        cls.env.company.write({"algharb_school_transport_fee": 400, "algharb_school_sibling_discount": 0})
        cls.year = S.algharb_school_year_save({"name": "2092-2093", "date_start": "2092-09-01", "date_end": "2093-06-30"})
        level = S.algharb_school_level_save({"name": "CE2-V", "cycle": "primary", "tuition": 1500, "registration": 1000})
        cls.cls = S.algharb_school_class_save({"name": "CE2-V1", "year_id": cls.year["id"], "level_id": level["id"]})
        cls.adam = S.algharb_school_student_create({
            "name": "Adam V", "class_id": cls.cls["id"], "enrolment_date": "2092-09-01", "transport": True,
            "guardian": {"name": "Famille Avoir", "phone": "0661000881", "lang": "fr_FR"}})
        cls.g = cls.adam["guardian_id"]
        cls.inv = cls.bill("2092-09-01")

    @classmethod
    def bill(cls, month):
        # Invoices are dated today: a credit note cannot come before its invoice.
        return cls.env["algharb.school.charge"]._algharb_bill_month(month, str(date.today()))

    def _rows(self):
        return {r["kind"]: r for r in self.inv.algharb_credit_info()["lines"]}

    def _credit(self, kinds, **kw):
        rows = self._rows()
        lines = [{"id": rows[k]["id"], "amount": a or rows[k]["left"]} for k, a in kinds.items()]
        return self.env["account.move"].browse(self.inv.algharb_credit_create("Erreur", lines=lines, **kw)["id"])

    def _owed(self):
        return {r["kind"]: r["residual"] for r in self.S.algharb_school_family(self.g)["owed"]}

    def test_the_credit_goes_to_its_fee(self):
        self.assertEqual({(r["student"], r["left"]) for r in self._rows().values()},
                         {("Adam V", 1000), ("Adam V", 1500), ("Adam V", 400)})
        self._credit({"transport": 100})
        self.assertEqual(self._owed(), {"registration": 1000, "tuition": 1500, "transport": 300})
        charge = next(c for c in self.S.algharb_school_student_detail(self.adam["id"])["charges"] if c["kind"] == "transport")
        self.assertEqual((charge["net"], charge["credited"]), (400, 100))

    def test_dropped_or_billed_again(self):
        self._credit({"transport": 0}, rebill=False)
        self.assertFalse(self.env["algharb.school.charge"]._algharb_billing_lines("2092-09-01")[2])  # given up for good
        self._credit({"tuition": 0, "registration": 0}, rebill=True)
        self.env["algharb.student"].browse(self.adam["id"]).scholarship = 50
        again = self.bill("2092-09-01")
        self.assertEqual(again.amount_total, 1750)
        plan = self.S.algharb_school_family_plan(self.g, self.year["id"])["schedule"]
        self.assertEqual([i["id"] for i in plan[0]["invoices"]], [self.inv.id, again.id])  # the first still holds the transport

    def test_a_part_credited_is_not_billed_again(self):
        self._credit({"tuition": 500}, rebill=True)
        self.assertFalse(self.env["algharb.school.charge"]._algharb_billing_lines("2092-09-01")[2])

    def test_figures(self):
        S = self.S
        year = self.env["algharb.school.year"].browse(self.year["id"])
        S.algharb_school_pay(self.g, 2900, "cash")
        self._credit({"transport": 0}, rest="keep")
        self.assertEqual(S._algharb_balances(self.env["res.partner"].browse(self.g))[0][self.g], -400)
        by_kind = {r["kind"]: (r["billed"], r["collected"], r["due"]) for r in S._algharb_year_by_kind(year)}
        self.assertEqual(by_kind["transport"], (0, 0, 0))
        self.assertEqual(by_kind["tuition"], (1500, 1500, 0))
        months, _classes = S._algharb_dashboard_money(year, year.class_ids, date.today())
        self.assertEqual((months[0]["billed"], months[0]["collected"]), (2500, 2500))
        # The credit pays part of October: it is not money received again.
        first = date.today().replace(day=1)
        before = sum(S._algharb_collected_by_kind(first, date.today()).values())
        october = self.bill("2092-10-01")
        self.assertEqual((october.amount_total, october.amount_residual), (1900, 1500))
        self.assertEqual(sum(S._algharb_collected_by_kind(first, date.today()).values()), before)
        by_kind = {r["kind"]: (r["billed"], r["collected"], r["due"]) for r in S._algharb_year_by_kind(year)}
        self.assertEqual(sum(b for b, _c, _d in by_kind.values()), 4400)
        self.assertEqual(sum(d for _b, _c, d in by_kind.values()), 1500)

    def test_unpaid_figures(self):
        year = self.env["algharb.school.year"].browse(self.year["id"])
        self._credit({"transport": 0})
        months, _classes = self.S._algharb_dashboard_money(year, year.class_ids, date.today())
        self.assertEqual((months[0]["billed"], months[0]["collected"]), (2500, 0))

    def test_money_to_return_is_not_spent(self):
        self.S.algharb_school_pay(self.g, 2900, "cash")
        note = self._credit({"transport": 0}, rest="refund")
        october = self.bill("2092-10-01")
        self.assertEqual((october.amount_residual, note.amount_residual), (1900, 400))

    def test_statement_and_rights(self):
        note = self._credit({"transport": 0})
        rows = self.env["res.partner"].browse(self.g)._algharb_school_statement()["rows"]
        self.assertIn(self.inv.name, next(r["label"] for r in rows if r["ref"] == note.name))
        teacher = self.env["res.users"].create({
            "name": "Prof Avoir", "login": "prof.avoir@example.ma",
            "group_ids": [(4, self.env.ref("algharb_school_ma.group_school_teacher").id)]})
        with self.assertRaises(AccessError):
            self.inv.with_user(teacher).algharb_credit_create("Non")
