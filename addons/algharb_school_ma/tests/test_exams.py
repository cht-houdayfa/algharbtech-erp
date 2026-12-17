import base64
from datetime import date, timedelta

from odoo.exceptions import UserError
from odoo.tests import TransactionCase, tagged

from .test_ma_massar import massar_like


@tagged("post_install", "-at_install")
class TestExamsAndMassar(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        S = cls.S = cls.env["algharb.student"]
        today = date.today()
        start = date(today.year - (today.month < 9), 9, 1)
        cls.day = min(max(today, start + timedelta(days=30)), date(start.year + 1, 6, 1))
        cls.year = S.algharb_school_year_save({"name": "E-year", "date_start": str(start), "date_end": str(date(start.year + 1, 6, 30))})
        level = S.algharb_school_level_save({"name": "CE2-E", "cycle": "primary", "tuition": 1500})
        cls.cls = S.algharb_school_class_save({"name": "CE2-1", "year_id": cls.year["id"], "level_id": level["id"]})
        cls.maths = S.algharb_school_subject_save({"name": "Maths", "level_id": level["id"], "coefficient": 3})
        cls.french = S.algharb_school_subject_save({"name": "Français", "level_id": level["id"], "coefficient": 2})
        cls.karim = S.algharb_school_teacher_save({"name": "Karim E", "email": "karim.e@school.example"})
        S.algharb_school_assignment_save({"class_id": cls.cls["id"], "subject_id": cls.maths["id"], "teacher_id": cls.karim["id"], "hours": 5})
        S.algharb_school_teacher_invite(cls.karim["id"], lang="fr", link_base="https://ecole.example")
        cls.T = S.with_user(cls.env["algharb.school.teacher"].browse(cls.karim["id"]).user_id)
        new = lambda name, code: S.algharb_school_student_create({  # noqa: E731
            "name": name, "class_id": cls.cls["id"], "enrolment_date": str(start), "massar_code": code,
            "guardian": {"name": f"Famille {name}"}})
        cls.amine, cls.basma, cls.chadi = new("Amine", "G134567890"), new("Basma", "H123456789"), new("Chadi", "")

    def test_teacher_plans_own_tests(self):
        T, day = self.T, self.day
        saved = T.algharb_school_exam_save({"class_id": self.cls["id"], "subject_id": self.maths["id"], "date": str(day),
                                           "start": "09:00", "duration": 45, "test": 1, "topics": "Fractions"})
        self.assertEqual((saved["exam"]["start"], saved["exam"]["teacher_name"], saved["same_day"]), ("09:00", "Karim E", 1))
        with self.assertRaises(UserError):  # mark 1 of the term already has its test
            T.algharb_school_exam_save({"class_id": self.cls["id"], "subject_id": self.maths["id"], "date": str(day), "test": 1})
        with self.assertRaises(UserError):  # not his subject
            T.algharb_school_exam_save({"class_id": self.cls["id"], "subject_id": self.french["id"], "date": str(day), "test": 1})
        # The office adds two more on the same day: the day is flagged as crowded.
        self.S.algharb_school_exam_save({"class_id": self.cls["id"], "subject_id": self.french["id"], "date": str(day), "test": 1})
        third = self.S.algharb_school_exam_save({"class_id": self.cls["id"], "subject_id": self.french["id"], "date": str(day), "test": 2})
        self.assertTrue(third["crowded"])
        listed = T.algharb_school_exams(str(day - timedelta(days=1)), str(day + timedelta(days=1)))
        self.assertEqual(len(listed["exams"]), 3)
        self.assertTrue(all(e["crowded"] for e in listed["exams"]))
        # Moved, then removed.
        moved = T.algharb_school_exam_save({**saved["exam"], "date": str(day + timedelta(days=1)), "start": "10:00"})
        self.assertEqual(moved["same_day"], 1)
        self.assertTrue(T.algharb_school_exam_delete(saved["exam"]["id"]))

    def test_massar_file_filled(self):
        term = "1"
        Grade = self.env["algharb.school.grade"]
        for pupil, mark in ((self.amine, 15.5), (self.chadi, 12)):
            Grade.create({"student_id": pupil["id"], "subject_id": self.maths["id"], "year_id": self.year["id"],
                          "term": term, "test": 1, "mark": mark})
        data = base64.b64encode(massar_like()).decode()
        sheets = self.T.algharb_school_massar_scan(data)["sheets"]
        self.assertEqual(sheets[0]["pupils"], 3)
        out = self.T.algharb_school_massar_fill(data, "CE2-1", 5, self.cls["id"], self.maths["id"], term, 1, filename="CE2-1 maths.xlsx")
        self.assertEqual((out["scale"], out["written"], out["filename"]), (10.0, 1, "CE2-1 maths.xlsx"))
        self.assertEqual([p["name"] for p in out["no_mark"]], ["Basma"])
        self.assertEqual(out["unknown"], 1)
        self.assertEqual(out["no_code"], ["Chadi"])
        with self.assertRaises(UserError):  # not his subject
            self.T.algharb_school_massar_fill(data, "CE2-1", 5, self.cls["id"], self.french["id"], term, 1)
        with self.assertRaises(UserError):
            self.T.algharb_school_massar_scan(base64.b64encode(b"hello").decode())
