import json
from unittest.mock import patch

from freezegun import freeze_time

from odoo.exceptions import AccessError, UserError
from odoo.tests import TransactionCase, tagged

DAY = "2095-10-06"  # a Thursday
KEYS = {"p256dh": "BPkey", "auth": "authkey"}


@tagged("post_install", "-at_install")
class TestAbsenceAlerts(TransactionCase):
    """Families are told of an absence ten minutes after the roll, by push or else by email."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        cls.env.company.write({"email": "contact@ecole.example.ma"})
        S = cls.S = cls.env["algharb.student"]
        year = S.algharb_school_year_save({"name": "2095-2096", "date_start": "2095-09-01", "date_end": "2096-06-30"})
        level = S.algharb_school_level_save({"name": "CE2-A", "cycle": "primary", "mark_scale": "20", "tuition": 1200})
        cls.cls_id = S.algharb_school_class_save({"name": "CE2-A", "year_id": year["id"], "level_id": level["id"]})["id"]

        def pupil(name, **guardian):
            return S.algharb_school_student_create({
                "name": name, "class_id": cls.cls_id, "enrolment_date": "2095-09-01",
                "guardian": dict({"name": f"Famille {name}", "lang": "fr"}, **guardian)})
        cls.sara = pupil("Sara")["id"]
        cls.omar = pupil("Omar", email="omar.family@example.ma", phone="0661000001")["id"]
        cls.nada = pupil("Nada", phone="0661000002")["id"]
        guardian = cls.env["algharb.student"].browse(cls.sara).guardian_id
        S.algharb_school_parent_invite(guardian.id, "sara.parent@example.ma", "fr", "https://ecole.algharb.ma")
        cls.parent = cls.env["res.users"].search([("login", "=", "sara.parent@example.ma")])
        cls.P = cls.env["algharb.school.parent"].with_user(cls.parent)
        cls.env["res.users"].with_user(cls.parent).algharb_push_subscribe("https://push.example.com/sara", KEYS)
        cls.director = cls.env["res.users"].create({
            "name": "Directrice A", "login": "directrice.alerts@example.ma",
            "group_ids": [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]})
        cls.env["res.users"].with_user(cls.director).algharb_push_subscribe("https://push.example.com/office-a", KEYS)
        cls.Alert = cls.env["algharb.school.absence.alert"]
        trigger = patch.object(type(cls.env["ir.cron"]), "_trigger")
        trigger.start()
        cls.addClassCleanup(trigger.stop)

    def pushes(self, who="sara"):
        return [json.loads(p.payload) for p in self.env["mail.push"].sudo().search(
            [("mail_push_device_id.endpoint", "=", f"https://push.example.com/{who}")], order="id")]

    def mails(self, to="omar.family@example.ma"):
        return self.env["mail.mail"].sudo().search([("email_to", "=", to)], order="id")

    def roll(self, at, day=DAY, **status):
        with freeze_time(f"{day} {at}"):
            return self.S.algharb_school_roll_save(self.cls_id, day, [
                dict({"student_id": getattr(self, name)}, **(s if isinstance(s, dict) else {"status": s}))
                for name, s in status.items()])

    def cron(self, at, day=DAY):
        with freeze_time(f"{day} {at}"):
            self.Alert._algharb_cron_send()

    def line(self, pupil):
        return self.env["algharb.school.absence"].search([("student_id", "=", pupil), ("date", "=", DAY)])

    def desk(self, day=DAY):
        with freeze_time(f"{DAY} 12:00:00"):
            return self.S.algharb_school_absence_desk(day)

    def test_push_after_ten_minutes(self):
        self.roll("07:10:00", sara="absent")
        self.cron("07:19:00")
        self.assertEqual(self.pushes(), [])  # the teacher may still correct the roll
        self.roll("07:19:00", sara="absent", omar="late")  # another pupil arrives: Sara's family does not wait longer
        self.cron("07:20:00")
        sent = self.pushes()
        self.assertEqual(len(sent), 1)
        self.assertEqual((sent[0]["url"], sent[0]["lang"]), (f"/fr/parent/child/{self.sara}", "fr"))
        self.assertIn("Sara", sent[0]["title"])
        self.cron("07:25:00")
        self.assertEqual(len(self.pushes()), 1)  # told once

    def test_corrected_before_sending(self):
        self.roll("07:10:00", sara="absent")
        self.roll("07:15:00", sara="present")
        self.cron("07:40:00")
        self.assertEqual(self.pushes(), [])

    def test_correction_after_sending(self):
        self.roll("07:10:00", sara="absent", omar="absent")
        self.cron("07:20:00")
        self.assertEqual((len(self.pushes()), len(self.mails())), (1, 1))
        self.roll("07:30:00", sara="late", omar="present")  # good news does not wait
        self.assertEqual((len(self.pushes()), len(self.mails())), (2, 2))
        self.roll("07:31:00", sara="late", omar="present")
        self.cron("08:00:00")
        self.assertEqual((len(self.pushes()), len(self.mails())), (2, 2))  # nothing new
        self.roll("08:10:00", sara="present")  # they pressed late by mistake
        self.assertEqual(len(self.pushes()), 3)
        self.roll("08:20:00", sara="absent")  # absent after all: again ten minutes to correct
        self.assertEqual(len(self.pushes()), 3)
        self.cron("08:30:00")
        self.assertEqual(len(self.pushes()), 4)

    def test_past_day_is_not_announced(self):
        with freeze_time(f"{DAY} 07:00:00"):
            self.S.algharb_school_roll_save(self.cls_id, "2095-10-05", [{"student_id": self.sara, "status": "absent"}])
        self.cron("08:00:00")
        self.assertEqual(self.pushes(), [])
        # Told on the day, corrected the day after: the family is told.
        self.roll("07:10:00", sara="absent")
        self.cron("07:20:00")
        with freeze_time("2095-10-07 07:00:00"):
            self.S.algharb_school_roll_save(self.cls_id, DAY, [{"student_id": self.sara, "status": "present"}])
        self.assertEqual(len(self.pushes()), 2)

    def test_email_then_families_to_call(self):
        before = len(self.mails("sara.parent@example.ma"))  # the invitation
        self.roll("07:10:00", sara="absent", omar="absent", nada="absent")
        self.cron("07:20:00")
        mail = self.mails()
        self.assertEqual(len(mail), 1)
        self.assertIn("Omar", mail.subject)
        self.assertEqual(len(self.mails("sara.parent@example.ma")), before)  # already told on the phone
        desk = self.desk()
        self.assertEqual({r["name"]: r["state"] for r in desk["alerts"]},
                         {"Sara": "push", "Omar": "email", "Nada": "unreached"})
        call = desk["to_call"]
        self.assertEqual([(r["name"], r["phone"]) for r in call],
                         [("Nada", self.env["algharb.student"].browse(self.nada).guardian_id.phone)])
        # An email that could not be delivered reached nobody.
        mail.write({"state": "exception"})
        self.assertEqual({r["name"] for r in self.desk()["to_call"]}, {"Nada", "Omar"})
        self.S.with_user(self.director).algharb_school_absence_called(call[0]["id"])
        desk = self.desk()
        self.assertEqual([r["name"] for r in desk["to_call"]], ["Omar"])
        self.assertEqual({r["name"]: r["called_by"] for r in desk["alerts"]}["Nada"], "Directrice A")

    def test_correction_for_families_not_reached(self):
        self.roll("07:10:00", nada="absent")
        self.cron("07:20:00")
        self.roll("07:30:00", nada="present")  # never told, never called: nothing to correct
        self.assertEqual((self.desk()["to_call"], self.desk()["alerts"]), ([], []))
        self.roll("08:00:00", nada="absent")
        self.cron("08:10:00")
        self.S.algharb_school_absence_called(self.desk()["to_call"][0]["id"])
        self.roll("08:20:00", nada="present")  # called for nothing: to call again
        self.assertEqual([(r["name"], r["kind"]) for r in self.desk()["to_call"]], [("Nada", "present")])

    def test_two_parents_get_separate_emails(self):
        """Separated parents do not see each other's address."""
        guardian = self.S.browse(self.omar).guardian_id
        self.S.algharb_school_guardians_save(guardian.id, {
            "name": guardian.name, "email": "omar.family@example.ma",
            "second": {"name": "Mum Omar", "relation": "mother", "email": "mum.omar@example.ma"}})
        self.S.algharb_school_parent_invite(guardian.id, "mum.omar@example.ma", "fr", "https://ecole.algharb.ma", second=True)
        before = len(self.mails("mum.omar@example.ma"))
        self.roll("07:10:00", omar="absent")
        self.cron("07:20:00")
        self.assertEqual((len(self.mails()), len(self.mails("mum.omar@example.ma")) - before), (1, 1))
        self.mails().write({"state": "exception"})
        self.assertEqual(self.desk()["to_call"], [])  # the mother was told

    def test_reason_of_a_corrected_absence(self):
        self.roll("07:10:00", sara="absent")
        with freeze_time(f"{DAY} 09:00:00"):
            self.P.algharb_parent_absence_reason(self.sara, DAY, "Malade")
        self.assertEqual(len(self.desk()["reasons"]), 1)
        self.roll("09:10:00", sara="late")
        self.assertEqual(self.desk()["reasons"], [])

    def test_already_justified_needs_no_call(self):
        self.roll("07:10:00", nada={"status": "absent", "justified": True})
        self.cron("07:20:00")
        self.assertEqual(self.desk()["to_call"], [])

    def test_family_reason(self):
        self.roll("07:10:00", sara="absent", omar="absent")
        with freeze_time(f"{DAY} 09:00:00"):
            row = self.P.algharb_parent_child(self.sara)["absences"][0]
            self.assertEqual((row["can_explain"], row["reason_state"]), (True, None))
            with self.assertRaises(UserError):  # another family's child
                self.P.algharb_parent_absence_reason(self.omar, DAY, "Malade")
            with self.assertRaises(UserError):
                self.P.algharb_parent_absence_reason(self.sara, DAY, "  ")
            with self.assertRaises(UserError):  # was present
                self.P.algharb_parent_absence_reason(self.sara, "2095-10-05", "Malade")
            self.P.algharb_parent_absence_reason(self.sara, DAY, "Rendez-vous familial")
            row = self.P.algharb_parent_child(self.sara)["absences"][0]
            self.assertEqual((row["reason_state"], row["family_reason"], row["justified"]),
                             ("asked", "Rendez-vous familial", False))
        office = self.pushes("office-a")
        self.assertEqual(len(office), 1)
        self.assertNotIn("Rendez-vous", office[0]["body"])  # a lock screen is not private
        ask = self.desk()["reasons"]
        self.assertEqual([(r["name"], r["family_reason"]) for r in ask], [("Sara", "Rendez-vous familial")])
        # Refused with an answer, written again, then accepted.
        Office = self.S.with_user(self.director)
        with self.assertRaises(UserError):  # the family must know why
            Office.algharb_school_absence_decide(ask[0]["id"], False, "")
        Office.algharb_school_absence_decide(ask[0]["id"], False, "Merci d'envoyer un justificatif")
        with freeze_time(f"{DAY} 10:00:00"):
            row = self.P.algharb_parent_child(self.sara)["absences"][0]
            self.assertEqual((row["reason_state"], row["answer"], row["can_explain"]),
                             ("refused", "Merci d'envoyer un justificatif", True))
            self.P.algharb_parent_absence_reason(self.sara, DAY, "Certificat remis")
        Office.algharb_school_absence_decide(ask[0]["id"], True)
        self.assertTrue(self.line(self.sara).justified)
        self.assertFalse(self.line(self.sara).reason)  # the family's words stay with the office
        self.assertEqual(self.desk()["reasons"], [])
        # A roll saved again from a page opened earlier keeps the office's decision.
        self.roll("11:00:00", sara={"status": "absent", "justified": False}, omar="absent")
        self.assertTrue(self.line(self.sara).justified)
        self.assertFalse(self.line(self.omar).justified)
        with freeze_time(f"{DAY} 12:00:00"), self.assertRaises(UserError):  # already justified
            self.P.algharb_parent_absence_reason(self.sara, DAY, "Encore")
        # The office may change its mind.
        Office.algharb_school_absence_decide(ask[0]["id"], False, "Certificat non valable")
        self.assertFalse(self.line(self.sara).justified)

    def test_office_only(self):
        teacher = self.env["res.users"].create({
            "name": "Prof", "login": "prof.alerts@example.ma",
            "group_ids": [(4, self.env.ref("algharb_school_ma.group_school_teacher").id)]})
        with self.assertRaises(AccessError):
            self.S.with_user(teacher).algharb_school_absence_desk(DAY)
        with self.assertRaises(AccessError):
            self.Alert.with_user(teacher).check_access("read")

    def test_teacher_saves_the_roll(self):
        """The teacher has no access to the alerts; their roll still starts them."""
        user = self.env["res.users"].create({
            "name": "Prof B", "login": "prof.b@example.ma",
            "group_ids": [(4, self.env.ref("algharb_school_ma.group_school_teacher").id)]})
        teacher = self.env["algharb.school.teacher"].create({"name": "Prof B", "user_id": user.id})
        self.env["algharb.school.class"].browse(self.cls_id).main_teacher_id = teacher
        self.S = self.S.with_user(user)
        self.roll("07:10:00", sara="absent")
        self.cron("07:20:00")
        self.assertEqual(len(self.pushes()), 1)
        self.roll("07:30:00", sara="present")
        self.assertEqual(len(self.pushes()), 2)
