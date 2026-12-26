from odoo.exceptions import UserError, ValidationError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestSchool(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        cls.Student = cls.env["algharb.student"]
        cls.company = cls.env.company
        cls.company.write({"algharb_school_transport_fee": 300, "algharb_school_canteen_fee": 400,
                           "algharb_school_sibling_discount": 10})
        cls.Student.algharb_school_year_save({"name": "2091-2092", "date_start": "2091-09-01", "date_end": "2092-06-30"})
        setup = cls.Student.algharb_school_setup()
        cls.year_id = setup["year_id"] or cls.env["algharb.school.year"].search([("name", "=", "2091-2092")]).id
        cls.ce1 = cls.Student.algharb_school_level_save({"name": "CE1", "cycle": "primary", "mark_scale": "20", "tuition": 1500, "registration": 2000})
        cls.ms = cls.Student.algharb_school_level_save({"name": "MS", "cycle": "preschool", "tuition": 1000, "sequence": 5})
        cls.cls_a = cls.Student.algharb_school_class_save({"name": "CE1-A", "year_id": cls.year_id, "level_id": cls.ce1["id"], "capacity": 25})
        cls.cls_m = cls.Student.algharb_school_class_save({"name": "MS-1", "year_id": cls.year_id, "level_id": cls.ms["id"]})

    def test_massar_and_years(self):
        with self.assertRaises(ValidationError):
            self.Student.algharb_school_year_save({"name": "x", "date_start": "2092-01-01", "date_end": "2092-12-31"})
        with self.assertRaises(ValidationError):
            self.Student.algharb_school_student_create({"name": "Bad", "massar_code": "123", "guardian": {"name": "P"}})
        row = self.Student.algharb_school_student_create(
            {"name": "Adam", "massar_code": " g1345678 90", "guardian": {"name": "Parent", "lang": "fr"}, "class_id": self.cls_a["id"]})
        self.assertEqual(row["massar_code"], "G134567890")
        with self.assertRaises(UserError):
            self.Student.algharb_school_student_create({"name": "Twin", "massar_code": "G134567890", "guardian_id": row["guardian_id"]})

    def test_bill_family_and_pay(self):
        first = self.Student.algharb_school_student_create({
            "name": "Yasmine", "class_id": self.cls_a["id"], "enrolment_date": "2091-09-01", "transport": True,
            "guardian": {"name": "Famille Idrissi", "phone": "0661000000", "lang": "fr"}})
        self.Student.algharb_school_student_create({
            "name": "Ilyas", "class_id": self.cls_m["id"], "enrolment_date": "2091-09-02", "canteen": True,
            "scholarship": 50, "guardian_id": first["guardian_id"]})
        self.Student.algharb_school_student_create({
            "name": "Late", "class_id": self.cls_a["id"], "enrolment_date": "2091-11-03",
            "guardian": {"name": "Famille Late"}})

        preview = self.Student.algharb_school_billing("2091-09-15")
        self.assertEqual(len(preview["families"]), 1)
        family = preview["families"][0]
        # Yasmine: registration 2000 + tuition 1500 + transport 300; Ilyas: tuition 1000 at 55% off + canteen 400.
        self.assertEqual(family["total"], 2000 + 1500 + 300 + 450 + 400)
        ilyas_tuition = [l for l in family["lines"] if l["student"] == "Ilyas" and l["kind"] == "tuition"][0]
        self.assertEqual(ilyas_tuition["discount"], 55.0)

        result = self.Student.algharb_school_bill("2091-09-01", "2091-09-01")
        self.assertEqual(result["count"], 1)
        self.assertAlmostEqual(result["total"], 4650)
        with self.assertRaises(UserError):
            self.Student.algharb_school_bill("2091-09-01")
        invoice = self.env["account.move"].search([("partner_id", "=", first["guardian_id"])])
        self.assertEqual(invoice.state, "posted")
        self.assertFalse(invoice.invoice_line_ids.tax_ids)
        self.assertTrue(invoice.narration)
        self.assertEqual(str(invoice.invoice_date_due), "2091-09-10")

        # October: no registration again.
        october = self.Student.algharb_school_billing("2091-10-01")
        self.assertNotIn("registration", [l["kind"] for l in october["families"][0]["lines"]])
        self.Student.algharb_school_bill("2091-10-01", "2091-10-01")

        # A cancelled invoice frees its fees.
        oct_invoice = self.env["account.move"].search([("partner_id", "=", first["guardian_id"])], order="id desc", limit=1)
        oct_invoice.button_draft()
        oct_invoice.button_cancel()
        self.assertEqual(len(self.Student.algharb_school_billing("2091-10-01")["families"]), 1)
        self.Student.algharb_school_bill("2091-10-01", "2091-10-02")

        family = self.Student.algharb_school_family(first["guardian_id"])
        self.assertEqual(family["balance"], 4650 + 2650)
        with self.assertRaises(UserError):
            self.Student.algharb_school_pay(first["guardian_id"], 99999)
        paid = self.Student.algharb_school_pay(first["guardian_id"], 5000, "cheque", reference="CHQ 1234")
        self.assertEqual(len(paid["payments"]), 2)
        self.assertEqual(paid["balance"], 4650 + 2650 - 5000)
        self.assertEqual(invoice.payment_state in ("paid", "in_payment"), True)
        families = self.Student.algharb_school_families("Idrissi")
        self.assertEqual(families[0]["balance"], 2300)

        # Leaving pupils are billed for the month they leave, not after.
        late = self.Student.search([("name", "=", "Late")])
        self.Student.algharb_school_student_leave(late.id, "2091-12-20")
        names = [f["guardian_name"] for f in self.Student.algharb_school_billing("2091-12-01")["families"]]
        self.assertIn("Famille Late", names)
        names = [f["guardian_name"] for f in self.Student.algharb_school_billing("2092-01-01")["families"]]
        self.assertNotIn("Famille Late", names)
        overview = self.Student.algharb_school_overview()
        self.assertIn("families", overview)

    def test_secretary_cannot_set_fees(self):
        user = self.env["res.users"].create({
            "name": "Secrétaire", "login": "secretaire@example.ma",
            "group_ids": [(4, self.env.ref("algharb_school_ma.group_school_user").id)]})
        with self.assertRaises(UserError):
            self.Student.with_user(user).algharb_school_level_save({"name": "X", "cycle": "primary", "mark_scale": "20", "tuition": 1})
        self.assertTrue(self.Student.with_user(user).algharb_school_setup()["levels"])
        # The secretary enrols a pupil of a new family, bills the month and records the payment.
        Sec = self.Student.with_user(user)
        row = Sec.algharb_school_student_create({"name": "Omar", "class_id": self.cls_a["id"], "enrolment_date": "2091-09-01",
                                                "guardian": {"name": "Famille Secrétariat", "lang": "ar"}})
        Sec.algharb_school_bill("2091-09-01", "2091-09-01")
        paid = Sec.algharb_school_pay(row["guardian_id"], 3500, "cash")
        self.assertEqual(paid["balance"], 0)
        director = self.env["res.users"].create({
            "name": "Directrice", "login": "directrice@example.ma",
            "group_ids": [(4, self.env.ref("algharb_school_ma.group_school_manager").id)]})
        settings = self.Student.with_user(director).algharb_school_settings_save(
            {"transport_fee": 350, "canteen_fee": 0, "sibling_discount": 5, "vat_transport": "20"})
        self.assertEqual(settings["vat_transport"], "20")
        with self.assertRaises(UserError):
            self.Student.with_user(user).algharb_school_settings_save({"transport_fee": 1})


@tagged("post_install", "-at_install")
class TestSchoolLife(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        cls.env.company.email = "contact@ecole.example.ma"
        S = cls.Student = cls.env["algharb.student"]
        S.algharb_school_year_save({"name": "2024-2025", "date_start": "2024-09-01", "date_end": "2025-06-30"})
        cls.year = cls.env["algharb.school.year"].search([("name", "=", "2024-2025")])
        level = S.algharb_school_level_save({"name": "CM1", "cycle": "primary", "mark_scale": "20", "tuition": 1000})
        cls.cls = S.algharb_school_class_save({"name": "CM1-B", "year_id": cls.year.id, "level_id": level["id"]})
        cls.math = S.algharb_school_subject_save({"name": "Maths", "level_id": level["id"], "coefficient": 4})
        cls.arabic = S.algharb_school_subject_save({"name": "Arabe", "level_id": level["id"], "coefficient": 2})
        cls.a = S.algharb_school_student_create({"name": "Aya", "class_id": cls.cls["id"], "enrolment_date": "2024-09-01",
                                                 "guardian": {"name": "Famille Aya", "email": "aya@example.ma", "lang": "fr"}})
        cls.b = S.algharb_school_student_create({"name": "Badr", "class_id": cls.cls["id"], "enrolment_date": "2024-09-01",
                                                 "guardian": {"name": "Famille Badr", "lang": "ar"}})

    def test_roll_call(self):
        S, cid = self.Student, self.cls["id"]
        roll = S.algharb_school_roll(cid, "2024-10-05")
        self.assertFalse(roll["taken"])
        self.assertEqual({p["status"] for p in roll["pupils"]}, {"present"})
        roll = S.algharb_school_roll_save(cid, "2024-10-05", [
            {"student_id": self.a["id"], "status": "absent", "justified": True, "reason": "Malade"},
            {"student_id": self.b["id"], "status": "late"}])
        self.assertTrue(roll["taken"])
        # Correcting the roll replaces it.
        S.algharb_school_roll_save(cid, "2024-10-05", [{"student_id": self.a["id"], "status": "absent"},
                                                       {"student_id": self.b["id"], "status": "present"}])
        detail = S.algharb_school_student_detail(self.a["id"])
        self.assertEqual((detail["absent"], detail["unjustified"], detail["late"]), (1, 1, 0))
        with self.assertRaises(UserError):
            S.algharb_school_roll_save(cid, "2999-01-01", [])

    def test_roll_sent_later(self):
        """A roll taken without signal and sent later: applied once, never over a newer roll."""
        import time
        S, cid = self.Student, self.cls["id"]
        now_ms = time.time() * 1000
        first = [{"student_id": self.a["id"], "status": "absent"}]
        roll = S.algharb_school_roll_save(cid, "2024-10-07", first, request_id="r-1", taken_at=now_ms - 600_000)
        self.assertTrue(roll["taken"])
        again = S.algharb_school_roll_save(cid, "2024-10-07", first, request_id="r-1", taken_at=now_ms - 600_000)
        self.assertTrue(again.get("duplicate"))
        # The office corrects it now; a phone then sends a roll taken before that correction: it is not applied.
        S.algharb_school_roll_save(cid, "2024-10-07", [{"student_id": self.b["id"], "status": "late"}])
        late = S.algharb_school_roll_save(cid, "2024-10-07", first, request_id="r-2", taken_at=now_ms - 300_000)
        self.assertTrue(late.get("conflict"))
        statuses = {p["id"]: p["status"] for p in late["pupils"]}
        self.assertEqual((statuses[self.a["id"]], statuses[self.b["id"]]), ("present", "late"))
        # A pupil no longer in the class is skipped instead of refusing the whole roll; a time in the future counts as now.
        roll = S.algharb_school_roll_save(cid, "2024-10-08", first + [{"student_id": 999999, "status": "absent"}],
                                          request_id="r-3", taken_at=now_ms + 86_400_000)
        self.assertEqual({p["id"]: p["status"] for p in roll["pupils"]}[self.a["id"]], "absent")
        with self.assertRaises(UserError):
            S.algharb_school_roll_save(cid, "2024-10-09", first, request_id="r-4", taken_at="yesterday")

    def test_grades_and_report_card(self):
        S, cid = self.Student, self.cls["id"]
        book = S.algharb_school_gradebook(cid, "1", self.math["id"])
        self.assertEqual(len(book["pupils"]), 2)
        S.algharb_school_grades_save(cid, "1", self.math["id"], {str(self.a["id"]): [15, 17, None, None],
                                                                 str(self.b["id"]): [12, "", "", ""]})
        S.algharb_school_grades_save(cid, "1", self.arabic["id"], {str(self.a["id"]): [10], str(self.b["id"]): [18]})
        with self.assertRaises(UserError):
            S.algharb_school_grades_save(cid, "1", self.math["id"], {str(self.a["id"]): [21]})
        results = S.algharb_school_results(cid, "1")
        rows = {p["name"]: p for p in results["pupils"]}
        # Aya: maths 16 x4, arabic 10 x2 -> 14.00; Badr: 12 x4, 18 x2 -> 14.00: same rank.
        self.assertEqual(rows["Aya"]["average"], 14.0)
        self.assertEqual(rows["Aya"]["rank"], rows["Badr"]["rank"])
        self.assertEqual(rows["Aya"]["mention"], "very_good")
        S.algharb_school_remarks_save(cid, "1", {str(self.a["id"]): "Bon trimestre"})
        card = S.browse(self.a["id"])._algharb_report_card("1")
        self.assertEqual(card["remark"], "Bon trimestre")
        pdf, _t = self.env["ir.actions.report"]._render_qweb_pdf(
            "algharb_school_ma.action_report_card", [self.a["id"]], data={"term": "1", "lang": "fr_FR"})
        self.assertTrue(pdf.startswith(b"%PDF") or pdf)

    def test_receipt_statement_reminder(self):
        S = self.Student
        S.algharb_school_bill("2024-09-01", "2024-09-01")
        paid = S.algharb_school_pay(self.a["guardian_id"], 400, "cash")
        payment = self.env["account.payment"].browse(paid["payments"][0]["id"])
        receipt = payment._algharb_school_receipt()
        pdf, _t = self.env["ir.actions.report"]._render_qweb_pdf(
            "algharb_school_ma.action_report_school_receipt", payment.ids, data={"lang": "ar_001"})
        self.assertTrue(pdf)
        self.assertEqual(receipt["children"], ["Aya"])
        self.assertEqual(receipt["balance"], 600)
        family = self.env["res.partner"].browse(self.a["guardian_id"])
        st = family._algharb_school_statement(self.year.date_start)
        self.assertEqual(st["closing"], 600)
        self.assertEqual(len(st["rows"]), 2)
        started = S.algharb_school_remind_all()
        self.assertEqual((started["state"], started["sent"]), ("running", 0))  # nothing is printed during the request
        with self.enter_registry_test_mode():
            self.env.ref("algharb_school_ma.ir_cron_remind_families").method_direct_trigger()
        result = S.algharb_school_remind_status()
        self.assertEqual((result["state"], result["left"], result["sent"]), ("done", 0, 1))
        self.assertEqual(result["no_email"], ["Famille Badr"])
        self.assertTrue(family.algharb_school_reminded_on)
        self.assertEqual(S.algharb_school_remind([family.id])["skipped"], {"recent": 1})
        mail = self.env["mail.mail"].search([("res_id", "=", family.id), ("model", "=", "res.partner")], limit=1)
        self.assertIn("Aya", mail.body_html)
        self.assertTrue(mail.attachment_ids)
