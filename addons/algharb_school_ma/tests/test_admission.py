from datetime import timedelta

from odoo import fields
from odoo.exceptions import AccessError, UserError
from odoo.tests import TransactionCase, new_test_user, tagged


@tagged("post_install", "-at_install")
class TestAdmission(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        S = cls.S = cls.env["algharb.student"]
        cls.env.company.write({"algharb_school_sibling_discount": 0, "algharb_school_vat_tuition": "0",
                               "email": "contact@ecole.example"})
        y = S.algharb_school_year_save({"name": "2091-2092", "date_start": "2091-09-01", "date_end": "2092-06-30"})
        cls.year = y["id"]
        cls.ps = S.algharb_school_level_save({"name": "PS", "cycle": "preschool", "tuition": 1200, "registration": 1500, "sequence": 1})
        cls.cp = S.algharb_school_level_save({"name": "CP", "cycle": "primary", "tuition": 1500, "registration": 2000, "sequence": 10})
        cls.ps_a = S.algharb_school_class_save({"name": "PS-A", "year_id": cls.year, "level_id": cls.ps["id"], "capacity": 1})
        cls.cp_a = S.algharb_school_class_save({"name": "CP-A", "year_id": cls.year, "level_id": cls.cp["id"], "capacity": 25})
        cls.known = S.algharb_school_student_create({"name": "Yasmine Tazi", "class_id": cls.cp_a["id"], "enrolment_date": "2091-09-01",
                                                     "guardian": {"name": "Karim Tazi", "phone": "+212 661-23-45-67", "lang": "ar"}})
        S.algharb_school_admission_settings_save({"year_id": cls.year, "note": "Bring the birth certificate."})
        cls.public = cls.env(user=cls.env.ref("base.public_user"))["algharb.school.application"].sudo()

    def _form(self, **kw):
        return {"level_id": self.cp["id"], "child_name": "Omar Tazi", "birth_date": "2085-03-02",
                "guardian_name": "Karim Tazi", "guardian_phone": "0661234567", "guardian_email": "karim@example.ma",
                "guardian_lang": "ar", "gender": "male", "consent": True, **kw}

    def test_public_apply_accept(self):
        info = self.public._algharb_public_info()
        self.assertTrue(info["open"])
        self.assertEqual(info["year"]["name"], "2091-2092")
        self.assertEqual(info["note"], "Bring the birth certificate.")
        levels = {lv["name"]: lv for lv in info["levels"]}
        self.assertFalse(levels["CP"]["full"])
        self.assertEqual(set(levels["CP"]), {"id", "name", "cycle", "full"})  # no price reaches the public page
        self.assertFalse({"fees", "transport_fee", "canteen_fee", "insurance"} & set(info))

        mails = self.env["mail.mail"].search_count([])
        done = self.public._algharb_public_apply(self._form(), "https://ecole.example", "ar")
        self.assertEqual(done["state"], "new")
        self.assertTrue(done["ref"].startswith("ADM/"))
        self.assertEqual(self.env["mail.mail"].search_count([]), mails + 1)  # "received" email to the family
        app = self.env["algharb.school.application"].search([("name", "=", done["ref"])])
        self.assertEqual(app.guardian_phone, "06 61 23 45 67")
        self.assertEqual(app.family_id.id, self.known["guardian_id"])  # same phone: the Tazi family
        self.assertIn("/ar/admission/status?ref=", app.sudo().status_url)

        status = self.public._algharb_public_status(done["ref"], done["token"])
        self.assertEqual((status["state"], status["child_name"]), ("new", "Omar Tazi"))
        self.assertIsNone(self.public._algharb_public_status(done["ref"], "wrong"))

        with self.assertRaises(UserError):  # same child twice
            self.public._algharb_public_apply(self._form(child_name="omar tazi"), "", "fr")

        detail = self.S.algharb_school_admission_detail(app.id)
        self.assertEqual(detail["family"]["name"], "Karim Tazi")
        self.assertEqual([c["name"] for c in detail["classes"]], ["CP-A"])
        res = self.S.algharb_school_admission_accept(app.id, self.cp_a["id"])
        app.invalidate_recordset()
        self.assertEqual(res["application"]["state"], "accepted")
        pupil = self.S.browse(res["student_id"])
        self.assertEqual((pupil.guardian_id.id, pupil.class_id.id, str(pupil.enrolment_date)),
                         (self.known["guardian_id"], self.cp_a["id"], "2091-09-01"))
        self.assertEqual((app.invoice_id.state, app.invoice_id.amount_total), ("posted", 2000))
        # The registration is billed: September's billing leaves it out.
        _y, _m, plan = self.env["algharb.school.charge"]._algharb_billing_lines(
            self.env["algharb.school.year"].browse(self.year).date_start)
        kinds = [l["kind"] for lines in plan.values() for l in lines if l["student"] == pupil]
        self.assertEqual(kinds, ["tuition"])
        self.assertEqual(self.public._algharb_public_status(done["ref"], done["token"])["class_name"], "CP-A")
        with self.assertRaises(UserError):
            self.S.algharb_school_admission_action(app.id, "refuse")

    def test_waitlist_refuse_office(self):
        first = self.public._algharb_public_apply(self._form(level_id=self.ps["id"], child_name="Lina Alaoui",
                                                             birth_date="2088-05-01", guardian_phone="0700112233",
                                                             guardian_email=""), "", "fr")
        self.assertEqual(first["state"], "new")
        app1 = self.env["algharb.school.application"].search([("name", "=", first["ref"])])
        self.assertFalse(app1.family_id)
        self.S.algharb_school_admission_accept(app1.id, self.ps_a["id"])  # new family created
        self.assertEqual(app1.student_id.guardian_id.phone, "07 00 11 22 33")
        # PS-A (one seat) is now full: the next family is put on the waiting list.
        self.assertTrue(next(lv for lv in self.public._algharb_public_info()["levels"] if lv["name"] == "PS")["full"])
        second = self.public._algharb_public_apply(self._form(level_id=self.ps["id"], child_name="Nour Bennani",
                                                              birth_date="2088-01-10", guardian_phone="+33612345678",
                                                              guardian_email=""), "", "fr")
        self.assertEqual(second["state"], "waitlist")
        app2 = self.env["algharb.school.application"].search([("name", "=", second["ref"])])
        self.assertEqual(app2.guardian_phone, "+33612345678")
        with self.assertRaises(UserError):  # no seat left
            self.S.algharb_school_admission_accept(app2.id, self.ps_a["id"])
        view = self.S.algharb_school_admissions()
        ps = next(r for r in view["seats"] if r["level_name"] == "PS")
        self.assertEqual((ps["capacity"], ps["pupils"], ps["left"], ps["waitlist"]), (1, 1, 0, 1))
        self.assertEqual(next(a for a in view["applications"] if a["id"] == app2.id)["position"], 1)

        self.S.algharb_school_admission_action(app2.id, "refuse", "No seat this year.")
        self.assertEqual((app2.state, app2.refusal_reason), ("refused", "No seat this year."))
        self.S.algharb_school_admission_action(app2.id, "reopen")
        self.assertEqual(app2.state, "review")

        with self.assertRaises(UserError):  # bad phone
            self.S.algharb_school_admission_create(self._form(child_name="Sara", guardian_phone="123"))
        office = self.S.algharb_school_admission_create(self._form(child_name="Sara Tazi", birth_date="2085-07-07"))
        self.assertEqual((office["application"]["state"], office["application"]["source"]), ("review", "office"))

    def test_closed_and_rights(self):
        self.S.algharb_school_admission_settings_save({"year_id": False})
        self.assertFalse(self.public._algharb_public_info()["open"])
        with self.assertRaises(UserError):
            self.public._algharb_public_apply(self._form(), "", "fr")
        secretary = new_test_user(self.env, "sec.adm", groups="base.group_user,algharb_school_ma.group_school_user")
        with self.assertRaises(AccessError):
            self.S.with_user(secretary).algharb_school_admission_settings_save({"year_id": self.year})
        self.assertEqual(self.S.with_user(secretary).algharb_school_admissions()["counts"]["new"], 0)

    def test_health_details_go_to_the_health_record(self):
        done = self.public._algharb_public_apply(self._form(needs="Asthme, traitement à midi"), "", "fr")
        app = self.env["algharb.school.application"].search([("name", "=", done["ref"])])
        pupil = self.S.browse(self.S.algharb_school_admission_accept(app.id, self.cp_a["id"])["student_id"])
        self.assertFalse(pupil.note)  # teachers can read the note
        row = self.S.algharb_school_health(pupil.id)
        self.assertEqual(row["special_needs"], "Asthme, traitement à midi")
        self.assertFalse(row["share_alerts"])  # the family has not agreed to share anything
        self.assertEqual(row["alerts"], [])
        self.assertFalse(app.needs)  # one copy only

    def test_consent_and_notice(self):
        self.S.algharb_school_admission_settings_save({"year_id": self.year, "cndp_number": "A-123/2027", "hosting": "FI"})
        settings = self.S.algharb_school_admission_settings_save({"year_id": self.year, "note": "x"})  # kept when not sent
        self.assertEqual((settings["cndp_number"], settings["hosting"]), ("A-123/2027", "FI"))
        info = self.public._algharb_public_info()
        notice = "\n".join(info["privacy"])
        for text in ("09-08", "Finland", "A-123/2027", "contact@ecole.example"):
            self.assertIn(text, notice)
        with self.assertRaises(UserError):
            self.public._algharb_public_apply(self._form(consent=False), "", "fr")
        done = self.public._algharb_public_apply(self._form(), "", "fr")
        app = self.env["algharb.school.application"].search([("name", "=", done["ref"])])
        self.assertTrue(app.consent_on)
        self.assertEqual(app.consent_notice, "\n".join([notice, *info["privacy_details"]]))  # all that was shown is kept
        self.assertTrue(self.S.algharb_school_admission_detail(app.id)["application"]["consent_on"])
        office = self.S.algharb_school_admission_create(self._form(child_name="Sara Tazi", birth_date="2085-07-07"))
        self.assertIsNone(office["application"]["consent_on"])  # nobody ticked the box

    def test_health_details_of_refused_applications_are_deleted(self):
        apps = self.env["algharb.school.application"]
        for name, birth in (("Sara Tazi", "2085-07-07"), ("Adam Tazi", "2084-07-07"), ("Rim Tazi", "2083-07-07")):
            apps |= apps.browse(self.S.algharb_school_admission_create(
                self._form(child_name=name, birth_date=birth, needs="Diabète"))["application"]["id"])
        old, recent, still_open = apps
        self.S.algharb_school_admission_action(old.id, "refuse")
        self.S.algharb_school_admission_action(recent.id, "cancel")
        old.decided_on = fields.Date.today() - timedelta(days=31)
        apps._algharb_cron_purge()
        self.assertEqual([bool(a.needs) for a in (old, recent, still_open)], [False, True, True])
