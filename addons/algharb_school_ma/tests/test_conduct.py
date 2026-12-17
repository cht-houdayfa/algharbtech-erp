from datetime import date

from odoo.exceptions import AccessError, UserError, ValidationError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestSchoolLife(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        S = cls.S = cls.env["algharb.student"]
        today = date.today()
        start = date(today.year - (today.month < 9), 9, 1)
        year = S.algharb_school_year_save({"name": "L-year", "date_start": str(start), "date_end": str(date(start.year + 1, 6, 30))})
        level = S.algharb_school_level_save({"name": "CM1-L", "cycle": "primary", "tuition": 1500})
        cls.c1 = S.algharb_school_class_save({"name": "CM1-L1", "year_id": year["id"], "level_id": level["id"]})
        cls.c2 = S.algharb_school_class_save({"name": "CM1-L2", "year_id": year["id"], "level_id": level["id"]})
        maths = S.algharb_school_subject_save({"name": "Maths", "level_id": level["id"], "coefficient": 3})
        karim = S.algharb_school_teacher_save({"name": "Karim L", "email": "karim.l@school.example"})
        S.algharb_school_assignment_save({"class_id": cls.c1["id"], "subject_id": maths["id"], "teacher_id": karim["id"]})
        S.algharb_school_teacher_invite(karim["id"], lang="fr", link_base="https://ecole.example")
        cls.T = S.with_user(cls.env["algharb.school.teacher"].browse(karim["id"]).user_id)
        new = lambda name, cls_: S.algharb_school_student_create({  # noqa: E731
            "name": name, "class_id": cls_["id"], "enrolment_date": str(start), "guardian": {"name": f"Famille {name}"}})
        cls.amine, cls.rim = new("Amine L", cls.c1), new("Rim L", cls.c2)

    def test_teacher_reports_office_decides(self):
        T, S = self.T, self.S
        home = T.algharb_teacher_incidents()
        self.assertEqual([p["name"] for p in home["pupils"]], ["Amine L"])  # only the teacher's classes
        reported = T.algharb_school_incident_report({"student_id": self.amine["id"], "kind": "phone", "description": "Phone in class"})
        self.assertEqual((reported["state"], reported["class_name"]), ("reported", "CM1-L1"))
        with self.assertRaises(AccessError):  # not his class
            T.algharb_school_incident_report({"student_id": self.rim["id"], "kind": "phone", "description": "x"})
        with self.assertRaises(AccessError):  # only the office decides
            T.algharb_school_incident_decide(reported["id"], "decided", "warning")
        life = S.algharb_school_life()
        self.assertEqual([i["id"] for i in life["pending"]], [reported["id"]])
        with self.assertRaises(ValidationError):  # exclusion without its days
            S.algharb_school_incident_decide(reported["id"], "decided", "exclusion", str(date.today()), 0)
        decided = S.algharb_school_incident_decide(reported["id"], "decided", "exclusion", str(date.today()), 2, "Two days")
        self.assertEqual((decided["state"], decided["measure"], decided["exclusion_days"]), ("decided", "exclusion", 2))
        self.assertEqual(S.algharb_school_life()["pending"], [])
        # Three incidents in 30 days flag the pupil.
        for _n in range(2):
            S.algharb_school_incident_report({"student_id": self.amine["id"], "kind": "behaviour", "description": "Talking"})
        self.assertEqual([(r["student_name"], r["count"]) for r in S.algharb_school_life()["repeat"]], [("Amine L", 3)])
        self.assertEqual(len(T.algharb_teacher_incidents()["reports"]), 1)

    def test_exit_and_infirmary(self):
        S = self.S
        with self.assertRaises(UserError):
            S.algharb_school_exit_save({"student_id": self.rim["id"], "reason": "medical", "relation": "mother", "picked_by": ""})
        out = S.algharb_school_exit_save({"student_id": self.rim["id"], "reason": "medical", "relation": "mother",
                                          "picked_by": "Salma L", "id_number": "ab123456", "out_at": f"{date.today()} 00:05"})
        self.assertEqual((out["out_at"][-5:], out["id_number"], out["back_at"]), ("00:05", "AB123456", None))
        self.assertTrue(S.algharb_school_exit_back(out["id"])["back_at"])
        visit = S.algharb_school_infirmary_save({"student_id": self.rim["id"], "complaint": "Headache", "action": "rest",
                                                "care_note": "Paracetamol given"})
        self.assertEqual(visit["care_note"], "Paracetamol given")
        life = S.algharb_school_life(class_id=self.c2["id"])
        self.assertEqual((len(life["exits"]), len(life["visits"]), len(life["incidents"])), (1, 1, 0))
        with self.assertRaises(AccessError):
            self.T.algharb_school_life()
