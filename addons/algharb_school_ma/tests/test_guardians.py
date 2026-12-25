import base64
from datetime import date, timedelta

from odoo import fields
from odoo.exceptions import AccessError, UserError
from odoo.tests import TransactionCase, new_test_user, tagged


@tagged("post_install", "-at_install")
class TestSchoolGuardians(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        S = cls.S = cls.env["algharb.student"]
        cls.env.company.email = "school@example.com"
        cls.year = S.algharb_school_year_save({"name": "2093-2094", "date_start": "2093-09-01", "date_end": "2094-06-30"})
        level = S.algharb_school_level_save({"name": "CM1-G", "cycle": "primary", "tuition": 1000, "registration": 0})
        cls.cls = S.algharb_school_class_save({"name": "CM1-G1", "year_id": cls.year["id"], "level_id": level["id"]})
        row = S.algharb_school_student_create({
            "name": "Sami G", "class_id": cls.cls["id"], "enrolment_date": "2093-09-01",
            "guardian": {"name": "Omar Garde", "phone": "0661000991", "email": "omar@example.com", "lang": "fr",
                         "relation": "father", "cin": "be 123456"}})
        cls.student = S.browse(row["id"])
        cls.family = cls.student.guardian_id
        cls.base = {"name": "Omar Garde", "phone": "0661000991", "email": "omar@example.com", "relation": "father", "cin": "BE123456"}
        cls.second = {"name": "Mona Garde", "relation": "mother", "phone": "0661000992", "email": "mona@example.com", "cin": "BK654321"}

    def _bill(self, month):
        return self.env["algharb.school.charge"]._algharb_bill_month(month, month).filtered(lambda m: m.partner_id == self.family)

    def _html(self, report, record):
        return self.env["ir.actions.report"]._render_qweb_html(report, record.ids)[0].decode()

    def test_new_family_keeps_relation_and_card(self):
        g = self.S.algharb_school_family(self.family.id)["guardians"]
        self.assertEqual((g["relation"], g["cin"], g["payer"], g["billed_name"]), ("father", "BE123456", "guardian", "Omar Garde"))

    def test_payer_on_invoice_receipt_and_account(self):
        first = self._bill("2093-09-01")
        self.assertFalse(first.algharb_billed_name)
        self.S.algharb_school_guardians_save(self.family.id, {**self.base, "second": self.second, "payer": "second",
                                                              "payer_address": "12 rue Atlas, Rabat"})
        second = self._bill("2093-10-01")
        self.assertEqual((second.algharb_billed_name, second.algharb_billed_cin), ("Mona Garde", "BK654321"))
        self.assertEqual(second.partner_id, self.family, "the family's account stays one")
        html = self._html("account.report_invoice", second)
        self.assertIn("Mona Garde", html)
        self.assertIn("BK654321", html)
        self.assertIn("12 rue Atlas, Rabat", html)
        self.assertNotIn("Omar Garde", html)
        old = self._html("account.report_invoice", first)
        self.assertIn("Omar Garde", old)
        self.assertNotIn("Mona Garde", old)

        self.S.algharb_school_pay(self.family.id, 1000)
        pay = self.S.algharb_school_pay(self.family.id, 1000)["payments"][0]
        payment = self.env["account.payment"].browse(pay["id"])
        self.assertEqual(payment.algharb_received_from, "Mona Garde")
        self.assertIn("Mona Garde", self._html("algharb_school_ma.report_school_receipt", payment))
        self.assertEqual(self.S.algharb_school_family(self.family.id)["balance"], 0)

        # Back to the guardian: what was issued does not change, its credit note goes to the same person.
        self.S.algharb_school_guardians_save(self.family.id, {**self.base, "second": self.second, "payer": "guardian"})
        self.assertEqual(second.algharb_billed_name, "Mona Garde")
        refund = second._reverse_moves()
        refund.action_post()
        self.assertEqual(refund.algharb_billed_name, "Mona Garde")
        self.assertFalse(self._bill("2093-11-01").algharb_billed_name)

    def test_reminder_goes_to_the_person_billed(self):
        self._bill("2093-09-01").invoice_date_due = "2020-01-10"
        save = self.S.algharb_school_guardians_save
        save(self.family.id, {**self.base, "payer": "other", "other": {"name": "Said Oncle", "email": "said@example.com"}})
        self.family._algharb_school_remind(force=True)
        mail = self.env["mail.mail"].search([("model", "=", "res.partner"), ("res_id", "=", self.family.id)], order="id desc", limit=1)
        self.assertIn("said@example.com", mail.email_to)
        self.assertIn("Said Oncle", mail.body_html)
        save(self.family.id, {**self.base, "payer": "other", "other": {"name": "Said Oncle"}})
        self.assertEqual(self.family._algharb_reminder_contact()["email"], "omar@example.com")

    def test_checks(self):
        save = self.S.algharb_school_guardians_save
        for wrong in ({"name": ""}, {"cin": "??"}, {"phone": "12"}, {"second": {"phone": "0661000992"}}, {"payer": "second"},
                      {"payer": "other"}, {"second": {"name": "Mona", "email": "x"}}):
            with self.assertRaises(UserError, msg=str(wrong)):
                save(self.family.id, {**self.base, **wrong})
        teacher = new_test_user(self.env, "guardians-teacher", groups="algharb_school_ma.group_school_teacher")
        with self.assertRaises(AccessError):
            self.S.with_user(teacher).algharb_school_guardians_save(self.family.id, self.base)
        with self.assertRaises(AccessError):
            self.family.with_user(teacher).read(["algharb_cin"])

    def test_contract_names_both_guardians(self):
        year = self.env["algharb.school.year"].browse(self.year["id"])
        before = self.student._algharb_contract_content(year, "en_US")
        self.assertNotIn("guardian2", before)
        self.S.algharb_school_guardians_save(self.family.id, {**self.base, "second": self.second})
        content = self.student._algharb_contract_content(year, "en_US")
        self.assertEqual((content["guardian_relation"], content["guardian_cin"], content["guardian2"], content["guardian2_relation"]),
                         ("Father", "BE123456", "Mona Garde", "Mother"))

    def test_second_guardian_is_found(self):
        self.S.algharb_school_guardians_save(self.family.id, {**self.base, "second": self.second})
        self.assertEqual([f["id"] for f in self.S.algharb_school_families("Mona Garde")], [self.family.id])
        found = self.env["algharb.school.application"]._algharb_find_family(self.env.company, "06 61 00 09 92", "")
        self.assertEqual(found, self.family)

    def test_import_completes_the_guardians(self):
        rows = ["name;guardian;guardian phone;relation;cin;second guardian;second guardian's relation;second guardian's phone",
                "Lina G;Omar Garde;0661000991;mother;ZZ999999;Mona Garde;mother;0661000992",
                "Adam H;Aicha Hafid;0661000995;kafil;AB112233;;;"]
        self.family.phone = "06 61 00 09 91"
        result = self.S.algharb_school_import_apply("students", "p.csv", base64.b64encode("\n".join(rows).encode()).decode())
        self.assertEqual((result["created"], result["failed"]), (2, []))
        g = self.family._algharb_guardians()
        self.assertEqual((g["relation"], g["cin"]), ("father", "BE123456"), "what the school had is kept")
        self.assertEqual((g["second"]["name"], g["second"]["relation"], g["second"]["phone"]), ("Mona Garde", "mother", "06 61 00 09 92"))
        new = self.S.search([("name", "=", "Adam H")]).guardian_id._algharb_guardians()
        self.assertEqual((new["relation"], new["cin"], new["second"]["name"]), ("kafil", "AB112233", ""))

    def test_identity_numbers_deleted_a_year_after_the_family_left(self):
        S = self.env["algharb.student"]
        Partner = self.env["res.partner"]
        cins = ("algharb_cin", "algharb_guardian2_cin", "algharb_payer_cin")

        def family(name, *left, **vals):
            partner = Partner.create({"name": name, "algharb_cin": "AB123456", "algharb_guardian2_cin": "CD123456",
                                      "algharb_payer_cin": "EF123456", **vals})
            for days in left:
                pupil = S.create({"name": f"{name} {days}", "guardian_id": partner.id})
                if days:
                    pupil.action_leave(date.today() - timedelta(days=days))
            return partner

        gone, recent, staying = family("Gone", 400, 800), family("Recent", 400, 100), family("Staying", 400, 0)
        owing, stranger = family("Owing", 400), family("No pupil")
        exits = self.env["algharb.school.exit"].create([
            {"student_id": f.algharb_student_ids.sorted("state")[:1].id, "picked_by": "Oncle", "id_number": "GH123456",
             "reason": "family", "out_at": fields.Datetime.now()} for f in (gone, staying)])
        self.env["account.move"].create({
            "move_type": "out_invoice", "partner_id": owing.id, "invoice_date": date.today(),
            "invoice_line_ids": [(0, 0, {"name": "Frais", "quantity": 1, "price_unit": 100, "tax_ids": []})]}).action_post()
        Partner._algharb_cron_purge_cin()
        self.assertFalse(any(gone[f] for f in cins))
        for kept in (recent, staying, owing, stranger):
            self.assertTrue(all(kept[f] for f in cins), kept.name)
        self.assertEqual([bool(e.id_number) for e in exits], [False, True])
