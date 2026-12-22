from datetime import date, timedelta

from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestDirectorDashboard(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        S = cls.S = cls.env["algharb.student"]
        today = date.today()
        start = cls.start = date(today.year - (today.month < 9), 9, 1)
        cls.year = S.algharb_school_year_save({"name": "K-year", "date_start": str(start),
                                               "date_end": str(date(start.year + 1, 6, 30))})
        level = S.algharb_school_level_save({"name": "4AP-K", "cycle": "primary", "mark_scale": "20", "tuition": 1000})
        cls.cls = S.algharb_school_class_save({"name": "4-K", "year_id": cls.year["id"], "level_id": level["id"], "capacity": 4})
        cls.maths = S.algharb_school_subject_save({"name": "Maths", "level_id": level["id"], "coefficient": 1})
        cls.a = S.algharb_school_student_create({"name": "Amine", "class_id": cls.cls["id"], "enrolment_date": str(start),
                                                 "guardian": {"name": "Famille Amine"}})
        cls.b = S.algharb_school_student_create({"name": "Basma", "class_id": cls.cls["id"], "enrolment_date": str(start),
                                                 "guardian": {"name": "Famille Basma"}})

    def test_dashboard(self):
        S, cid = self.S, self.cls["id"]
        # September billed (1000 per family, due on the 10th), Amine's family paid in full.
        S.algharb_school_bill(str(self.start), str(self.start))
        S.algharb_school_pay(self.a["guardian_id"], 1000)
        # A roll inside the last 30 days of the window (or the year's start when today is outside it).
        d = S.algharb_school_dashboard()
        day = d["window"]["end"]
        S.algharb_school_roll_save(cid, day, [{"student_id": self.b["id"], "status": "absent"}])
        S.algharb_school_grades_save(cid, "1", self.maths["id"], {self.a["id"]: [14, 16, None, None], self.b["id"]: [6, 8, None, None]})
        d = S.algharb_school_dashboard()
        k = d["kpis"]
        self.assertEqual((k["students"], k["capacity"], k["families"]), (2, 4, 2))
        self.assertEqual((k["billed"], k["collected"], k["collection_rate"]), (2000, 1000, 50.0))
        self.assertEqual(k["overdue"], 1000 if date.today() > self.start + timedelta(days=9) else 0)
        self.assertEqual(d["months"][0], {"month": str(self.start), "billed": 2000.0, "collected": 1000.0})
        self.assertEqual(len(d["months"]), 10)
        row = d["classes"][0]
        self.assertEqual((row["rolls"], row["absent"], row["unjustified"], row["absence_rate"]), (1, 1, 1, 50.0))
        self.assertEqual((row["average"], row["pass_rate"], row["below"]), (11.0, 50.0, 1))
        self.assertEqual([p["name"] for p in d["at_risk"]], ["Basma"])
        self.assertEqual(d["absentees"][0]["name"], "Basma")
        self.assertEqual((row["due"], row["collection_rate"]), (1000.0, 50.0))
        self.assertEqual(d["term"], "1")
        self.assertIsInstance(row["average"], float)  # JSON numbers, not Decimal strings
