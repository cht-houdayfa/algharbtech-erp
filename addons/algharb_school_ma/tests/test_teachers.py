from datetime import date

from odoo.exceptions import AccessError, UserError, ValidationError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestTeachers(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        S = cls.S = cls.env["algharb.student"]
        today = date.today()
        start = date(today.year - (today.month < 9), 9, 1)
        cls.year = S.algharb_school_year_save({"name": "T-year", "date_start": str(start),
                                               "date_end": str(date(start.year + 1, 6, 30))})
        level = S.algharb_school_level_save({"name": "6AP-T", "cycle": "primary", "mark_scale": "20", "tuition": 2000})
        cls.a = S.algharb_school_class_save({"name": "6-A", "year_id": cls.year["id"], "level_id": level["id"]})
        cls.b = S.algharb_school_class_save({"name": "6-B", "year_id": cls.year["id"], "level_id": level["id"]})
        cls.maths = S.algharb_school_subject_save({"name": "Maths", "level_id": level["id"], "coefficient": 3})
        cls.french = S.algharb_school_subject_save({"name": "Français", "level_id": level["id"], "coefficient": 2})
        cls.karim = S.algharb_school_teacher_save({"name": "Karim Idrissi", "email": "karim@school.example",
                                                   "specialty": "Maths", "weekly_hours": 20})
        cls.nadia = S.algharb_school_teacher_save({"name": "Nadia Berrada", "specialty": "Français"})
        cls.room = S.algharb_school_room_save({"name": "Salle 1", "capacity": 30})
        cls.room2 = S.algharb_school_room_save({"name": "Salle 2", "capacity": 30})
        family = {"name": "Famille Alaoui"}
        cls.pa = S.algharb_school_student_create({"name": "Yassine", "class_id": cls.a["id"],
                                                  "enrolment_date": str(start), "guardian": family})
        cls.pb = S.algharb_school_student_create({"name": "Salma", "class_id": cls.b["id"],
                                                  "enrolment_date": str(start), "guardian": {"name": "Famille Bennani"}})
        S.algharb_school_assignment_save({"class_id": cls.a["id"], "subject_id": cls.maths["id"],
                                          "teacher_id": cls.karim["id"], "hours": 5})
        S.algharb_school_assignment_save({"class_id": cls.a["id"], "subject_id": cls.french["id"],
                                          "teacher_id": cls.nadia["id"], "hours": 6})
        S.algharb_school_assignment_save({"class_id": cls.b["id"], "subject_id": cls.french["id"],
                                          "teacher_id": cls.karim["id"], "hours": 6})

    def test_timetable_and_clashes(self):
        S = self.S
        S.algharb_school_class_save({**self.a, "room_id": self.room["id"]})
        monday = S.algharb_school_slot_save({"class_id": self.a["id"], "subject_id": self.maths["id"], "weekday": "0",
                                             "start": "08:30", "end": "10:30"})
        # The subject's teacher and the class's room come by default.
        self.assertEqual((monday["teacher_name"], monday["room_name"], monday["hours"]), ("Karim Idrissi", "Salle 1", 2))
        with self.assertRaises(ValidationError):  # the class already has a lesson then
            S.algharb_school_slot_save({"class_id": self.a["id"], "subject_id": self.french["id"], "weekday": "0",
                                        "start": "10:00", "end": "11:00"})
        with self.assertRaises(ValidationError):  # Karim teaches 6-A then
            S.algharb_school_slot_save({"class_id": self.b["id"], "subject_id": self.french["id"], "weekday": "0",
                                        "start": "09:00", "end": "10:00", "room_id": self.room2["id"]})
        with self.assertRaises(ValidationError):  # Salle 1 is taken
            S.algharb_school_slot_save({"class_id": self.b["id"], "subject_id": self.maths["id"], "weekday": "0",
                                        "start": "09:00", "end": "10:00", "teacher_id": False, "room_id": self.room["id"]})
        with self.assertRaises(UserError):
            S.algharb_school_slot_save({"class_id": self.a["id"], "subject_id": self.maths["id"], "weekday": "1",
                                        "start": "8h", "end": "9:00"})
        with self.assertRaises(ValidationError):  # outside the school day
            S.algharb_school_slot_save({"class_id": self.a["id"], "subject_id": self.maths["id"], "weekday": "1",
                                        "start": "06:00", "end": "07:30"})
        # Back to back is fine.
        S.algharb_school_slot_save({"class_id": self.b["id"], "subject_id": self.french["id"], "weekday": "0",
                                    "start": "10:30", "end": "12:00", "room_id": self.room2["id"]})
        week = S.algharb_school_timetable(self.year["id"], class_id=self.a["id"])
        self.assertEqual(len(week["lessons"]), 1)
        maths = next(s for s in week["subjects"] if s["id"] == self.maths["id"])
        self.assertEqual((maths["teacher_name"], maths["hours"], maths["scheduled"]), ("Karim Idrissi", 5, 2))
        karim = S.algharb_school_timetable(self.year["id"], teacher_id=self.karim["id"])
        self.assertEqual([lesson["class_name"] for lesson in karim["lessons"]], ["6-A", "6-B"])
        self.assertEqual((karim["teacher"]["assigned"], karim["teacher"]["scheduled"]), (11, 3.5))
        # A new teacher for the subject takes its lessons over.
        S.algharb_school_assignment_save({"class_id": self.a["id"], "subject_id": self.maths["id"],
                                          "teacher_id": self.nadia["id"], "hours": 5})
        self.assertEqual(S.algharb_school_timetable(self.year["id"], class_id=self.a["id"])["lessons"][0]["teacher_name"],
                         "Nadia Berrada")

    def _invite_karim(self):
        result = self.S.algharb_school_teacher_invite(self.karim["id"], lang="fr", link_base="https://ecole.example")
        self.assertIn("/fr/invite?token=", result["url"])
        self.assertTrue(result["teacher"]["login"]["invite"]["expires"])
        row = self.S.algharb_school_teacher_invite_cancel(self.karim["id"])["teacher"]
        self.assertEqual((row["login"]["state"], row["login"]["invite"]), ("invited", None))
        user = self.env["algharb.school.teacher"].browse(self.karim["id"]).user_id
        self.assertTrue(user.has_group("algharb_school_ma.group_school_teacher"))
        self.assertFalse(user.has_group("algharb_school_ma.group_school_user"))
        self.assertEqual(user._algharb_frontend_area(), "teacher")
        return user

    def test_teacher_sees_only_own_classes_and_subjects(self):
        S = self.S
        S.algharb_school_slot_save({"class_id": self.a["id"], "subject_id": self.maths["id"],
                                    "weekday": str(date.today().weekday() if date.today().weekday() < 6 else 0),
                                    "start": "08:00", "end": "09:00"})
        user = self._invite_karim()
        T = S.with_user(user)
        home = T.algharb_teacher_home()
        self.assertEqual(sorted(c["name"] for c in home["classes"]), ["6-A", "6-B"])
        a = next(c for c in home["classes"] if c["name"] == "6-A")
        self.assertEqual([s["name"] for s in a["subjects"]], ["Maths"])

        # The roll of a class taught; the record rules show only the classes' pupils.
        roll = T.algharb_school_roll(self.a["id"])
        self.assertEqual([p["name"] for p in roll["pupils"]], ["Yassine"])
        T.algharb_school_roll_save(self.a["id"], roll["date"], [{"student_id": self.pa["id"], "status": "late"}])
        self.assertEqual(sorted(self.env["algharb.student"].with_user(user).search([]).mapped("name")), ["Salma", "Yassine"])

        # Marks: only Maths in 6-A, French in 6-B.
        book = T.algharb_school_gradebook(self.a["id"], "1")
        self.assertEqual([s["name"] for s in book["subjects"]], ["Maths"])
        T.algharb_school_grades_save(self.a["id"], "1", self.maths["id"], {str(self.pa["id"]): [15]})
        with self.assertRaises(AccessError):
            T.algharb_school_grades_save(self.a["id"], "1", self.french["id"], {str(self.pa["id"]): [12]})
        self.assertEqual([s["name"] for s in T.algharb_school_gradebook(self.b["id"], "1")["subjects"]], ["Français"])

        # Not the office's screens.
        with self.assertRaises(AccessError):
            T.algharb_school_billing()
        with self.assertRaises(AccessError):
            T.algharb_school_results(self.a["id"], "1")

    def test_teacher_cannot_reach_another_class(self):
        S = self.S
        other_level = S.algharb_school_level_save({"name": "CE1-T", "cycle": "primary", "mark_scale": "20", "tuition": 1500})
        c = S.algharb_school_class_save({"name": "CE1-X", "year_id": self.year["id"], "level_id": other_level["id"]})
        S.algharb_school_student_create({"name": "Omar", "class_id": c["id"], "enrolment_date": self.year["date_start"],
                                         "guardian": {"name": "Famille Omari"}})
        user = self._invite_karim()
        T = S.with_user(user)
        with self.assertRaises(AccessError):
            T.algharb_school_roll(c["id"])
        with self.assertRaises(AccessError):
            T.algharb_school_gradebook(c["id"], "1")
        names = self.env["algharb.student"].with_user(user).search([]).mapped("name")
        self.assertNotIn("Omar", names)
        self.assertIn("Salma", names)

    def test_director_who_teaches_keeps_everything_and_revoke(self):
        S = self.S
        director = self.env["res.users"].create({
            "name": "Directrice", "login": "directrice@school.example", "email": "directrice@school.example",
            "group_ids": [(6, 0, [self.env.ref("base.group_user").id,
                                  self.env.ref("algharb_school_ma.group_school_manager").id])]})
        S.algharb_school_teacher_save({**self.nadia, "email": "directrice@school.example"})
        result = S.algharb_school_teacher_invite(self.nadia["id"], lang="ar", link_base="https://ecole.example")
        self.assertEqual(self.env["algharb.school.teacher"].browse(self.nadia["id"]).user_id, director)
        self.assertIsNone(director._algharb_frontend_area())  # stays on the staff's dashboard
        self.assertTrue(result["url"])  # never signed in yet
        names = self.env["algharb.student"].with_user(director).search([]).mapped("name")
        self.assertIn("Salma", names)  # 6-B is not hers, the office sees it all the same
        S.with_user(director).algharb_teacher_home()
        S.algharb_school_teacher_revoke(self.nadia["id"])
        self.assertTrue(director.active)
        self.assertFalse(director.has_group("algharb_school_ma.group_school_teacher"))

        user = self._invite_karim()
        S.algharb_school_teacher_revoke(self.karim["id"])
        self.assertFalse(user.active)

    def test_secretary_cannot_plan(self):
        secretary = self.env["res.users"].create({
            "name": "Secrétaire", "login": "secretaire@school.example",
            "group_ids": [(6, 0, [self.env.ref("algharb_school_ma.group_school_user").id])]})
        S = self.S.with_user(secretary)
        self.assertTrue(S.algharb_school_timetable(self.year["id"])["lessons"] is not None)
        with self.assertRaises(AccessError):
            S.algharb_school_slot_save({"class_id": self.a["id"], "subject_id": self.maths["id"], "weekday": "2",
                                        "start": "08:00", "end": "09:00"})
        with self.assertRaises(AccessError):
            S.algharb_school_teacher_save({"name": "X"})
