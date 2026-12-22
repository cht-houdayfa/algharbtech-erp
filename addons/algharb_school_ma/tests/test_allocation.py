from datetime import date
from unittest.mock import patch

from odoo import fields
from odoo.exceptions import UserError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestPaymentSplit(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        S = cls.S = cls.env["algharb.student"]
        cls.env.company.write({"algharb_school_transport_fee": 400, "algharb_school_sibling_discount": 0})
        cls.year = S.algharb_school_year_save({"name": "2093-2094", "date_start": "2093-09-01", "date_end": "2094-06-30"})
        level = S.algharb_school_level_save({"name": "CE2-S", "cycle": "primary", "tuition": 1500, "registration": 0})
        cls.cls = S.algharb_school_class_save({"name": "CE2-S1", "year_id": cls.year["id"], "level_id": level["id"]})
        cls.adam = S.algharb_school_student_create({
            "name": "Adam S", "class_id": cls.cls["id"], "enrolment_date": "2093-09-01", "transport": True,
            "guardian": {"name": "Famille Split", "phone": "0661000991", "lang": "fr_FR"}})
        cls.g = cls.adam["guardian_id"]
        cls.lina = S.algharb_school_student_create({
            "name": "Lina S", "class_id": cls.cls["id"], "enrolment_date": "2093-09-01", "guardian_id": cls.g})
        cls.bank = cls.env["account.journal"].search([("company_id", "=", cls.env.company.id), ("type", "=", "bank")], limit=1)
        S.algharb_school_bill("2093-09-01", "2093-09-01")
        S.algharb_school_bill("2093-10-01", "2093-10-01")

    def _owed(self):
        return {(r["student"], r["kind"]): r["residual"] for r in self.S.algharb_school_family(self.g)["owed"]}

    def test_split_payment_by_pupil_and_fee(self):
        S = self.S
        self.assertEqual(self._owed(), {("Adam S", "tuition"): 3000, ("Adam S", "transport"): 800,
                                        ("Lina S", "tuition"): 3000})
        with self.assertRaises(UserError):  # more than owed
            S.algharb_school_pay(self.g, None, "cash", split=[{"student_id": self.lina["id"], "kind": "tuition", "amount": 3500}])
        with self.assertRaises(UserError):  # the total differs from the split
            S.algharb_school_pay(self.g, 100, "cash", split=[{"student_id": self.adam["id"], "kind": "transport", "amount": 400}])
        # Adam's transport for both months, and half of Lina's September.
        res = S.algharb_school_pay(self.g, 1550, "cash", split=[
            {"student_id": self.adam["id"], "kind": "transport", "amount": 800},
            {"student_id": self.lina["id"], "kind": "tuition", "amount": 750}])
        self.assertEqual(len(res["payments"]), 2)  # one per invoice (September, October)
        self.assertEqual(self._owed(), {("Adam S", "tuition"): 3000, ("Lina S", "tuition"): 2250})
        first = self.env["account.payment"].browse(res["payments"][0]["id"])
        rows = {(r["student"], r["kind"]): r["amount"] for r in first._algharb_split_rows()}
        self.assertEqual(rows, {("Adam S", "transport"): 400, ("Lina S", "tuition"): 750})
        self.assertEqual(first._algharb_school_receipt()["split"][0]["student"], "Adam S")
        # A plain payment then settles the oldest invoice in the usual order (tuition first).
        S.algharb_school_pay(self.g, 1600, "cash")
        self.assertEqual(self._owed(), {("Adam S", "tuition"): 1500, ("Lina S", "tuition"): 2150})
        # The statement and the collected-by-fee figures follow.
        partner = self.env["res.partner"].browse(self.g)
        self.assertEqual(len(partner._algharb_school_owed()), 2)
        today = date.today()
        collected = S._algharb_collected_by_kind(today.replace(day=1), today)
        self.assertGreaterEqual(collected.get("transport", 0), 800)
        family = S.algharb_school_family(self.g)
        self.assertTrue(any(p.get("split") for p in family["payments"]))

    def test_cheque_for_a_fee(self):
        S = self.S
        with self.assertRaises(UserError):  # the split must equal the cheque
            S.algharb_school_cheque_save({"partner_id": self.g, "bank": "CIH", "number": "771", "amount": 500,
                                          "due_date": str(date.today()),
                                          "split": [{"student_id": self.adam["id"], "kind": "transport", "amount": 400}]})
        res = S.algharb_school_cheque_save({"partner_id": self.g, "bank": "CIH", "number": "772", "amount": 800,
                                            "due_date": str(date.today()),
                                            "split": [{"student_id": self.adam["id"], "kind": "transport", "amount": 800}]})
        self.assertEqual(S.algharb_school_cheque(res["ids"][0])["split"][0]["kind"], "transport")
        S.algharb_school_cheque_deposit(res["ids"], self.bank.id, str(date.today()))
        self.assertNotIn(("Adam S", "transport"), self._owed())
        self.assertEqual(self._owed()[("Adam S", "tuition")], 3000)

    def test_revenue_account_and_year_per_fee(self):
        S = self.S
        # The Moroccan chart opens one services account per fee at the next billing.
        self.env.company.chart_template = "ma"
        S.algharb_school_bill("2093-11-01", "2093-11-01")
        charges = self.env["algharb.school.charge"].search([("guardian_id", "=", self.g)])
        november = charges.filtered(lambda c: c.month == date(2093, 11, 1))
        self.assertEqual({c.kind: c.move_line_id.account_id.code for c in november},
                         {"tuition": "712431", "transport": "712433"})
        self.assertEqual(self.env.company.algharb_school_income_transport_id.code, "712433")
        november.move_id.button_draft()
        november.move_id.button_cancel()
        year = self.env["algharb.school.year"].browse(self.year["id"])
        def figures():
            return {r["kind"]: (r["billed"], r["collected"], r["due"]) for r in S._algharb_year_by_kind(year)}
        # Invoices dated 2093 are not yet due.
        self.assertEqual([(r["overdue"], r["late"]) for r in S._algharb_year_by_kind(year)], [(0, []), (0, [])])
        self.assertEqual([r["overdue"] for r in S._algharb_owed(self.env["res.partner"].browse(self.g))], [0, 0, 0])
        self.assertEqual(figures(), {"tuition": (6000, 0, 6000), "transport": (800, 0, 800)})
        S.algharb_school_pay(self.g, 400, "cash", split=[{"student_id": self.adam["id"], "kind": "transport", "amount": 400}])
        self.assertEqual(figures(), {"tuition": (6000, 0, 6000), "transport": (800, 400, 400)})
        # A credit note lowers what was billed; it is not money collected.
        move = charges.move_id.filtered(lambda m: m.invoice_date == date(2093, 10, 1))
        move._reverse_moves([{"invoice_date": move.invoice_date}], cancel=True)
        after = figures()
        self.assertEqual(after["tuition"], (3000, 0, 3000))
        self.assertEqual(after["transport"][1], 400)

    def test_overdue_per_fee_and_family(self):
        S = self.S
        year = self.env["algharb.school.year"].browse(self.year["id"])
        guardian = self.env["res.partner"].browse(self.g)
        with patch.object(fields.Date, "context_today", return_value=date(2093, 9, 20)):
            rows = {r["kind"]: r for r in S._algharb_year_by_kind(year)}
            owed = {(r["student"], r["kind"]): r["overdue"] for r in S._algharb_owed(guardian)}
        # Only September is past its due date (the 10th); October is still to come.
        self.assertEqual((rows["transport"]["due"], rows["transport"]["overdue"]), (800, 400))
        self.assertEqual(rows["tuition"]["late"], [{"family_id": self.g, "family": "Famille Split", "amount": 3000}])
        self.assertEqual(owed, {("Adam S", "tuition"): 1500, ("Adam S", "transport"): 400, ("Lina S", "tuition"): 1500})

    def test_reminder_by_pupil_and_fee(self):
        S = self.S
        guardian = self.env["res.partner"].browse(self.g)
        guardian.write({"lang": "en_US", "email": "split@example.com"})
        self.env.company.email = "school@example.com"
        with self.assertRaises(UserError):  # the 2093 invoices are not yet due
            S.algharb_school_reminder_whatsapp(self.g)
        self.assertEqual(S.algharb_school_family(self.g)["reminder_text"], "")
        with patch.object(fields.Date, "context_today", return_value=date(2093, 9, 20)):
            rows = guardian._algharb_school_late_rows("en_US")
            text = S.algharb_school_family(self.g)["reminder_text"]
            S.algharb_school_reminder_whatsapp(self.g)
            S.algharb_school_remind([self.g])
        self.assertEqual([(r["student"], r["label"], r["amount"]) for r in rows],
                         [("Adam S", "Tuition", 1500), ("Adam S", "Transport", 400), ("Lina S", "Tuition", 1500)])
        self.assertIn("Adam S · Transport", text)
        history = S.algharb_school_family(self.g)["reminders"]
        self.assertEqual(sorted((r["channel"], r["amount"]) for r in history), [("email", 3400), ("whatsapp", 3400)])
        mail = self.env["mail.mail"].search([("res_id", "=", self.g), ("model", "=", "res.partner")], limit=1)
        self.assertIn("Lina S", mail.body_html)

        # Billed to a second guardian: WhatsApp goes to them when they have a phone, else to the guardian.
        guardian.write({"phone": "0611111111", "algharb_payer": "second", "algharb_guardian2_name": "Nora Payer",
                        "algharb_guardian2_phone": "0622222222"})
        with patch.object(fields.Date, "context_today", return_value=date(2093, 9, 20)):
            billed = S.algharb_school_family(self.g)
            guardian.algharb_guardian2_phone = False
            fallback = S.algharb_school_family(self.g)
        self.assertEqual(billed["reminder_phone"], "0622222222")
        self.assertTrue(billed["reminder_text"].startswith("Dear Nora Payer,"))
        self.assertEqual(fallback["reminder_phone"], "0611111111")
        self.assertTrue(fallback["reminder_text"].startswith("Dear Famille Split,"))

    def test_promise_to_pay(self):
        S = self.S
        guardian = self.env["res.partner"].browse(self.g)
        with self.assertRaises(UserError):  # nothing overdue yet
            S.algharb_school_promise_save(self.g, {"date": "2099-01-01"})
        with patch.object(fields.Date, "context_today", return_value=date(2093, 9, 20)):
            with self.assertRaises(UserError):
                S.algharb_school_promise_save(self.g, {"date": "2093-09-19"})
            with self.assertRaises(UserError):
                S.algharb_school_promise_save(self.g, {"date": "2093-09-25", "amount": "abc"})
            S.algharb_school_promise_save(self.g, {"date": "2093-09-21"})
            S.algharb_school_promise_save(self.g, {"date": "2093-09-25", "amount": "1 000", "note": "Friday"})
            rows = S.algharb_school_family(self.g)["promises"]
        self.assertEqual([(r["amount"], r["status"]) for r in rows], [(1000, "pending"), (3400, "replaced")])
        with patch.object(fields.Date, "context_today", return_value=date(2093, 9, 26)):
            self.assertEqual(S.algharb_school_family(self.g)["promises"][0]["status"], "broken")
            S.algharb_school_pay(self.g, 1000, "cash")
            kept = S.algharb_school_family(self.g)["promises"][0]
            self.assertEqual((kept["status"], kept["received"]), ("kept", 1000))
        S.algharb_school_promise_cancel(kept["id"])
        self.assertEqual(S.algharb_school_family(self.g)["promises"][0]["status"], "cancelled")

