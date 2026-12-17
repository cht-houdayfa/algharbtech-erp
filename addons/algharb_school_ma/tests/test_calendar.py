from datetime import date, timedelta

from odoo.exceptions import AccessError, UserError, ValidationError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestSchoolCalendar(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        S = cls.S = cls.env["algharb.student"]
        cls.year = S.algharb_school_year_save({"name": "K-2026", "date_start": "2026-09-01", "date_end": "2027-06-30"})
        cls.cp = S.algharb_school_level_save({"name": "CP-K", "cycle": "primary", "tuition": 1000})
        cls.ce1 = S.algharb_school_level_save({"name": "CE1-K", "cycle": "primary", "tuition": 1000})
        cls.c1 = S.algharb_school_class_save({"name": "CP-K1", "year_id": cls.year["id"], "level_id": cls.cp["id"]})
        cls.c2 = S.algharb_school_class_save({"name": "CE1-K1", "year_id": cls.year["id"], "level_id": cls.ce1["id"]})
        cls.maths = S.algharb_school_subject_save({"name": "Maths", "level_id": cls.cp["id"], "coefficient": 2})
        cls.karim = S.algharb_school_teacher_save({"name": "Karim K", "email": "karim.k@school.example"})
        S.algharb_school_assignment_save({"class_id": cls.c1["id"], "subject_id": cls.maths["id"], "teacher_id": cls.karim["id"]})
        for wd in "012345":
            S.algharb_school_slot_save({"class_id": cls.c1["id"], "subject_id": cls.maths["id"], "weekday": wd,
                                        "start": "08:30", "end": "09:30"})
        cls.pupil = S.algharb_school_student_create({"name": "Sami K", "class_id": cls.c1["id"], "enrolment_date": "2026-09-01",
                                                     "guardian": {"name": "Famille K"}})

    def test_official_calendar_and_effects(self):
        S = self.S
        loaded = S.algharb_school_calendar_load(self.year["id"])
        self.assertTrue(loaded["breaks"])
        self.assertGreaterEqual(loaded["added"], 13)
        self.assertEqual(S.algharb_school_calendar_load(self.year["id"])["added"], 0)  # no copies
        cal = S.algharb_school_calendar(self.year["id"])
        first = cal["entries"][0]
        self.assertEqual((first["kind"], first["date_from"], first["date_to"]), ("vacation", "2026-10-18", "2026-10-25"))
        self.assertTrue(cal["days_off"] > 30 and cal["school_days"] < 260)
        # No roll, test or homework due during the October break.
        with self.assertRaises(UserError):
            S.algharb_school_roll_save(self.c1["id"], "2026-10-19", [{"student_id": self.pupil["id"], "status": "present"}])
        with self.assertRaises(UserError):
            S.algharb_school_exam_save({"class_id": self.c1["id"], "subject_id": self.maths["id"], "date": "2026-10-20",
                                        "kind": "test", "test": 1})
        with self.assertRaises(UserError):
            S.algharb_school_diary_save({"class_id": self.c1["id"], "subject_id": self.maths["id"], "date": "2026-10-16",
                                         "homework": "Exercise 3", "due_date": "2026-10-21"})
        S.algharb_school_roll_save(self.c1["id"], "2026-10-16", [{"student_id": self.pupil["id"], "status": "present"}])
        # A teacher away over the break only misses the lessons around it.
        detail = S.algharb_school_absence_save({"teacher_id": self.karim["id"], "date_from": "2026-10-16",
                                                "date_to": "2026-10-26", "reason": "sick"})
        self.assertEqual([lesson["date"] for lesson in detail["lessons"]], ["2026-10-16", "2026-10-17", "2026-10-26"])

    def test_level_closure_and_rights(self):
        S = self.S
        entry = S.algharb_school_calendar_save({"name": "Sortie CE1", "kind": "closure", "date_from": "2026-11-10",
                                                "level_ids": [self.ce1["id"]]})
        self.assertEqual(entry["levels"], ["CE1-K"])
        Cal = self.env["algharb.school.calendar"]
        self.assertFalse(Cal._algharb_closed_on(date(2026, 11, 10), self.env["algharb.school.level"].browse(self.cp["id"])))
        self.assertEqual(Cal._algharb_closed_on(date(2026, 11, 10), self.env["algharb.school.level"].browse(self.ce1["id"])),
                         "Sortie CE1")
        S.algharb_school_roll_save(self.c1["id"], "2026-11-10", [{"student_id": self.pupil["id"], "status": "present"}])
        event = S.algharb_school_calendar_save({"name": "Réunion parents", "kind": "event", "date_from": "2026-11-12"})
        self.assertFalse(event["closed"])
        with self.assertRaises(ValidationError):
            S.algharb_school_calendar_save({"name": "x", "kind": "closure", "date_from": "2026-11-12", "date_to": "2026-11-01"})
        with self.assertRaises(UserError):
            S.algharb_school_calendar_save({"name": " ", "kind": "closure", "date_from": "2026-11-12"})
        S.algharb_school_teacher_invite(self.karim["id"], lang="fr", link_base="https://ecole.example")
        T = S.with_user(self.env["algharb.school.teacher"].browse(self.karim["id"]).user_id)
        self.assertEqual(len(T.algharb_school_calendar(self.year["id"])["entries"]), 2)  # teachers read it
        with self.assertRaises(AccessError):
            T.algharb_school_calendar_save({"name": "x", "kind": "closure", "date_from": "2026-11-13"})
        S.algharb_school_calendar_delete(event["id"])
        self.assertEqual(len(S.algharb_school_calendar(self.year["id"])["entries"]), 1)
        home = T.algharb_teacher_home(date=str(date(2026, 11, 10) + timedelta(days=0)))
        self.assertFalse(home["day_off"])  # his class is CP, the closure is for CE1
