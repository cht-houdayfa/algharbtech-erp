import time
from datetime import date, timedelta

from odoo.exceptions import AccessError, UserError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestObservations(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        S = cls.S = cls.env["algharb.student"]
        today = date.today()
        start = date(today.year - (today.month < 9), 9, 1)
        year = S.algharb_school_year_save({"name": "O-year", "date_start": str(start),
                                           "date_end": str(date(start.year + 1, 6, 30))})
        level = S.algharb_school_level_save({"name": "5AP-O", "cycle": "primary", "tuition": 2000})
        cls.a = S.algharb_school_class_save({"name": "5-A", "year_id": year["id"], "level_id": level["id"]})
        cls.b = S.algharb_school_class_save({"name": "5-B", "year_id": year["id"], "level_id": level["id"]})
        cls.maths = S.algharb_school_subject_save({"name": "Maths", "level_id": level["id"], "coefficient": 3})
        cls.french = S.algharb_school_subject_save({"name": "Français", "level_id": level["id"], "coefficient": 2})
        karim = S.algharb_school_teacher_save({"name": "Karim O", "email": "karim.obs@school.example"})
        S.algharb_school_assignment_save({"class_id": cls.a["id"], "subject_id": cls.maths["id"],
                                          "teacher_id": karim["id"], "hours": 5})
        cls.p1 = S.algharb_school_student_create({"name": "Amine", "class_id": cls.a["id"], "enrolment_date": str(start),
                                                  "guardian": {"name": "Famille Amine"}})
        cls.p2 = S.algharb_school_student_create({"name": "Badr", "class_id": cls.a["id"], "enrolment_date": str(start),
                                                  "guardian": {"name": "Famille Badr"}})
        cls.other = S.algharb_school_student_create({"name": "Chaima", "class_id": cls.b["id"], "enrolment_date": str(start),
                                                     "guardian": {"name": "Famille Chaima"}})
        S.algharb_school_teacher_invite(karim["id"], lang="fr", link_base="https://ecole.example")
        cls.teacher = cls.env["algharb.school.teacher"].browse(karim["id"]).user_id
        cls.T = S.with_user(cls.teacher)

    def _cat(self, sheet, code):
        return next(c["id"] for c in sheet["categories"] if c["code"] == code)

    def test_teacher_records_a_lesson(self):
        T = self.T
        sheet = T.algharb_school_obs_sheet(self.a["id"], self.maths["id"])
        self.assertEqual([c["code"] for c in sheet["categories"]],
                         ["participation", "good_answer", "homework_missing", "materials_missing", "behaviour"])
        self.assertEqual([p["name"] for p in sheet["pupils"]], ["Amine", "Badr"])
        part, hw = self._cat(sheet, "participation"), self._cat(sheet, "homework_missing")
        sheet = T.algharb_school_obs_save(self.a["id"], self.maths["id"], None, [
            {"student_id": self.p1["id"], "category_id": part},
            {"student_id": self.p1["id"], "category_id": part},
            {"student_id": self.p2["id"], "category_id": hw, "note": "Exercice 3", "inform": True}])
        self.assertEqual(len(sheet["observations"]), 3)
        self.assertTrue(all(o["mine"] for o in sheet["observations"]))
        # Not their class or subject, a future day, a lesson of last month, an unknown pupil.
        with self.assertRaises(AccessError):
            T.algharb_school_obs_sheet(self.b["id"])
        with self.assertRaises(AccessError):
            T.algharb_school_obs_sheet(self.a["id"], self.french["id"])
        with self.assertRaises(UserError):
            T.algharb_school_obs_save(self.a["id"], self.maths["id"], str(date.today() + timedelta(days=1)), [])
        with self.assertRaises(UserError):
            T.algharb_school_obs_sheet(self.a["id"], self.maths["id"], str(date.today() - timedelta(days=30)))
        with self.assertRaises(UserError):
            T.algharb_school_obs_save(self.a["id"], self.maths["id"], None,
                                      [{"student_id": self.other["id"], "category_id": part}])
        # Removing: their own of today only; the office any.
        first = sheet["observations"][0]["id"]
        T.algharb_school_obs_delete(first)
        obs = self.env["algharb.school.observation"].search([("class_id", "=", self.a["id"])], limit=1)
        obs.date = date.today() - timedelta(days=1)
        with self.assertRaises(AccessError):
            T.algharb_school_obs_delete(obs.id)
        self.S.algharb_school_obs_delete(obs.id)
        self.assertEqual(self.env["algharb.school.observation"].search_count([("class_id", "=", self.a["id"])]), 1)

    def test_sent_later_once(self):
        T = self.T
        part = self._cat(T.algharb_school_obs_sheet(self.a["id"], self.maths["id"]), "participation")
        items = [{"student_id": self.p1["id"], "category_id": part}, {"student_id": 999999, "category_id": part}]
        now = time.time() * 1000
        T.algharb_school_obs_save(self.a["id"], self.maths["id"], None, items, request_id="o-1", taken_at=now - 60000)
        again = T.algharb_school_obs_save(self.a["id"], self.maths["id"], None, items, request_id="o-1", taken_at=now)
        self.assertTrue(again.get("duplicate"))
        self.assertEqual(len(again["observations"]), 1)  # the pupil who left skipped, the sending applied once

    def test_summary_and_settings(self):
        S, T = self.S, self.T
        sheet = T.algharb_school_obs_sheet(self.a["id"], self.maths["id"])
        good = self._cat(sheet, "good_answer")
        T.algharb_school_obs_save(self.a["id"], self.maths["id"], None, [{"student_id": self.p1["id"], "category_id": good}])
        summary = S.algharb_school_obs_summary(self.a["id"])
        amine = next(p for p in summary["pupils"] if p["name"] == "Amine")
        self.assertEqual((amine["counts"], amine["total"]), ({str(good): 1}, 1))
        self.assertEqual(summary["unobserved"], [self.p2["id"]])
        self.assertEqual(T.algharb_school_obs_summary(self.a["id"])["pupils"][0]["total"], 1)  # the class's teacher reads it
        self.assertEqual(len(S.algharb_school_obs_pupil(self.p1["id"])["observations"]), 1)
        # The director renames a kind, changes its threshold, turns one off and adds one.
        cats = S.algharb_school_obs_category_save({"id": good, "name": "Bravo", "threshold_count": 5})["categories"]
        self.assertEqual(next(c for c in cats if c["id"] == good)["name"], "Bravo")
        behaviour = next(c["id"] for c in cats if c["code"] == "behaviour")
        S.algharb_school_obs_category_save({"id": behaviour, "active": False})
        S.algharb_school_obs_category_save({"name": "Entraide", "icon": "🤝", "polarity": "positive"})
        codes = [c["name"] for c in T.algharb_school_obs_sheet(self.a["id"], self.maths["id"])["categories"]]
        self.assertIn("Entraide", codes)
        self.assertNotIn("Behaviour", codes)
        with self.assertRaises(AccessError):
            T.algharb_school_obs_category_save({"name": "X"})
        with self.assertRaises(UserError):
            S.algharb_school_obs_category_save({"name": ""})
