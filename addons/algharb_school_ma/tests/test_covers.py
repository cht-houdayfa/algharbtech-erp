from datetime import date, timedelta

from odoo.exceptions import AccessError, UserError, ValidationError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestTeacherAbsences(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        S = cls.S = cls.env["algharb.student"]
        today = date.today()
        start = date(today.year - (today.month < 9), 9, 1)
        cls.year = S.algharb_school_year_save({"name": "C-year", "date_start": str(start), "date_end": str(date(start.year + 1, 6, 30))})
        level = S.algharb_school_level_save({"name": "CE2-C", "cycle": "primary", "tuition": 1500})
        cls.c1 = S.algharb_school_class_save({"name": "CE2-C1", "year_id": cls.year["id"], "level_id": level["id"]})
        cls.c2 = S.algharb_school_class_save({"name": "CE2-C2", "year_id": cls.year["id"], "level_id": level["id"]})
        cls.maths = S.algharb_school_subject_save({"name": "Maths", "level_id": level["id"], "coefficient": 3})
        cls.french = S.algharb_school_subject_save({"name": "Français", "level_id": level["id"], "coefficient": 2})
        teacher = lambda name, email: S.algharb_school_teacher_save({"name": name, "email": email})  # noqa: E731
        cls.karim = teacher("Karim C", "karim.c@school.example")
        cls.nadia = teacher("Nadia C", "nadia.c@school.example")   # maths in the other class: best substitute
        cls.omar = teacher("Omar C", "omar.c@school.example")      # French, free
        cls.hind = teacher("Hind C", "hind.c@school.example")      # busy at the time
        assign = lambda c, s, t: S.algharb_school_assignment_save({"class_id": c["id"], "subject_id": s["id"], "teacher_id": t["id"]})  # noqa: E731
        assign(cls.c1, cls.maths, cls.karim)
        assign(cls.c2, cls.maths, cls.nadia)
        assign(cls.c1, cls.french, cls.omar)
        assign(cls.c2, cls.french, cls.hind)
        # A Monday of the school year, a month in.
        cls.monday = start + timedelta(days=28 - start.weekday())
        slot = lambda c, s, wd, a, b: S.algharb_school_slot_save({"class_id": c["id"], "subject_id": s["id"], "weekday": wd, "start": a, "end": b})  # noqa: E731
        cls.mon_maths = slot(cls.c1, cls.maths, "0", "08:30", "10:30")
        cls.tue_maths = slot(cls.c1, cls.maths, "1", "10:30", "12:00")
        slot(cls.c2, cls.french, "0", "09:00", "10:00")   # Hind busy on Monday morning
        slot(cls.c2, cls.maths, "1", "10:30", "12:00")    # Nadia busy on Tuesday at the same time

    def test_lessons_substitutes_and_report(self):
        S, monday = self.S, self.monday
        detail = S.algharb_school_absence_save({"teacher_id": self.karim["id"], "date_from": str(monday),
                                                "date_to": str(monday + timedelta(days=1)), "reason": "sick"})
        lessons = detail["lessons"]
        self.assertEqual([(lesson["date"], lesson["start"]) for lesson in lessons],
                         [(str(monday), "08:30"), (str(monday + timedelta(days=1)), "10:30")])
        mon, tue = lessons
        self.assertEqual([c["name"] for c in mon["candidates"]], ["Nadia C", "Omar C"])  # Hind teaches then
        self.assertTrue(mon["candidates"][0]["same_subject"])
        self.assertEqual([c["name"] for c in tue["candidates"]], ["Omar C", "Hind C"])  # Nadia teaches then; Omar knows the class
        # Monday covered by Nadia, Tuesday cancelled.
        absence = detail["absence"]["id"]
        S.algharb_school_cover_set(absence, mon["slot_id"], mon["date"], "covered", self.nadia["id"])
        detail = S.algharb_school_cover_set(absence, tue["slot_id"], tue["date"], "cancelled")
        self.assertEqual((detail["absence"]["covered"], detail["absence"]["cancelled"], detail["absence"]["open"]), (1, 1, 0))
        # Nadia cannot be in two places: a second absence on Monday morning does not offer her.
        other = S.algharb_school_absence_save({"teacher_id": self.omar["id"], "date_from": str(monday), "reason": "training"})
        self.assertEqual(other["lessons"], [])  # Omar has no lesson on Monday
        with self.assertRaises(ValidationError):
            self.env["algharb.school.cover"].create({"absence_id": absence, "slot_id": tue["slot_id"], "date": str(monday),
                                                     "state": "covered", "substitute_id": self.karim["id"]})
        with self.assertRaises(UserError):  # not one of the absent teacher's lessons
            S.algharb_school_cover_set(absence, mon["slot_id"], str(monday + timedelta(days=7)), "cancelled")
        report = S.algharb_school_cover_report(monday.strftime("%Y-%m"))
        rows = {r["teacher_name"]: r for r in report["rows"]}
        if monday.month == (monday + timedelta(days=1)).month:
            self.assertEqual((rows["Karim C"]["days"], rows["Karim C"]["missed"], rows["Karim C"]["covered"],
                              rows["Karim C"]["cancelled"]), (2, 3.5, 2.0, 1.5))
        self.assertEqual((rows["Nadia C"]["given"], rows["Nadia C"]["given_count"]), (2.0, 1))
        # Shortened to Monday morning only: Tuesday's decision goes.
        detail = S.algharb_school_absence_save({"id": absence, "teacher_id": self.karim["id"], "date_from": str(monday),
                                                "partial": True, "start": "08:00", "end": "09:00", "reason": "sick"})
        self.assertEqual(len(detail["lessons"]), 1)
        self.assertEqual(self.env["algharb.school.cover"].search_count([("absence_id", "=", absence)]), 1)
        with self.assertRaises(ValidationError):  # overlapping absence
            S.algharb_school_absence_save({"teacher_id": self.karim["id"], "date_from": str(monday), "reason": "other"})

    def test_teachers_see_their_covers_only(self):
        S, monday = self.S, self.monday
        detail = S.algharb_school_absence_save({"teacher_id": self.karim["id"], "date_from": str(monday), "reason": "sick"})
        S.algharb_school_cover_set(detail["absence"]["id"], self.mon_maths["id"], str(monday), "covered", self.omar["id"])
        S.algharb_school_teacher_invite(self.omar["id"], lang="fr", link_base="https://ecole.example")
        omar = S.with_user(self.env["algharb.school.teacher"].browse(self.omar["id"]).user_id)
        home = omar.algharb_teacher_home(str(monday))
        self.assertEqual([(c["class_name"], c["start"], c["absent_name"]) for c in home["covers"]], [("CE2-C1", "08:30", "Karim C")])
        with self.assertRaises(AccessError):
            omar.algharb_school_absences()
