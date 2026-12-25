from datetime import date, timedelta

from odoo.exceptions import AccessError, UserError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestHealthRecords(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        S = cls.S = cls.env["algharb.student"]
        today = date.today()
        start = date(today.year - (today.month < 9), 9, 1)
        year = S.algharb_school_year_save({"name": "H-year", "date_start": str(start), "date_end": str(date(start.year + 1, 6, 30))})
        level = S.algharb_school_level_save({"name": "CE1-H", "cycle": "primary", "tuition": 1000})
        cls.c1 = S.algharb_school_class_save({"name": "CE1-H1", "year_id": year["id"], "level_id": level["id"]})
        maths = S.algharb_school_subject_save({"name": "Maths", "level_id": level["id"], "coefficient": 2})
        karim = S.algharb_school_teacher_save({"name": "Karim H", "email": "karim.h@school.example"})
        S.algharb_school_assignment_save({"class_id": cls.c1["id"], "subject_id": maths["id"], "teacher_id": karim["id"]})
        S.algharb_school_teacher_invite(karim["id"], lang="fr", link_base="https://ecole.example")
        cls.T = S.with_user(cls.env["algharb.school.teacher"].browse(karim["id"]).user_id)
        new = lambda name: S.algharb_school_student_create({  # noqa: E731
            "name": name, "class_id": cls.c1["id"], "enrolment_date": str(start), "guardian": {"name": f"Famille {name}"}})
        cls.lina, cls.omar = new("Lina H"), new("Omar H")

    def test_office_record_and_what_teachers_see(self):
        S, T = self.S, self.T
        vals = {"allergy_level": "severe", "allergies": "Arachides", "epipen": True, "asthma": True,
                "contact1_name": "Tante Nadia", "contact1_phone": "0661 22 33 44", "blood_group": "O+"}
        row = S.algharb_school_health_save(self.lina["id"], vals)
        self.assertEqual(row["alerts"][:2], ["Severe allergy: Arachides · auto-injector at school", "Asthma"])
        self.assertTrue(row["severe"])
        self.assertFalse(row["confirmed"])  # the family has not checked it
        roll = {p["name"]: p for p in T.algharb_school_roll(self.c1["id"])["pupils"]}
        self.assertEqual(roll["Lina H"]["health"], [])  # the family did not agree to share
        S.algharb_school_health_save(self.lina["id"], dict(vals, share_alerts=True))
        roll = {p["name"]: p for p in T.algharb_school_roll(self.c1["id"])["pupils"]}
        self.assertEqual(len(roll["Lina H"]["health"]), 2)
        self.assertTrue(roll["Lina H"]["severe"])
        self.assertEqual(roll["Omar H"]["health"], [])
        record = self.env["algharb.school.health"].search([("student_id", "=", self.lina["id"])])
        self.assertEqual(record.consent_by_id, self.env.user)
        with self.assertRaises(AccessError):  # the whole record is for the office
            T.algharb_school_health(self.lina["id"])
        overview = S.algharb_school_health_overview(self.c1["id"])
        self.assertEqual((overview["counts"]["records"], overview["counts"]["severe"], overview["counts"]["shared"]), (1, 1, 1))
        with self.assertRaises(UserError):
            S.algharb_school_health_save(self.omar["id"], {"allergy_level": "mild"})  # allergic to what?
        with self.assertRaises(UserError):
            S.algharb_school_health_save(self.omar["id"], {"contact1_name": "X", "contact1_phone": "abc"})

    def test_deleted_a_year_after_leaving(self):
        S = self.S
        S.algharb_school_health_save(self.omar["id"], {"diabetes": True})
        omar = S.browse(self.omar["id"])
        omar.action_leave(date.today() - timedelta(days=400))
        Health = self.env["algharb.school.health"]
        self.assertEqual(Health._algharb_cron_purge(), 1)
        self.assertFalse(Health.search([("student_id", "=", omar.id)]))

    def test_canteen_allergies_are_for_the_office(self):
        lina = self.S.browse(self.lina["id"])
        self.S.algharb_school_canteen_assign(lina.id, "month", "Arachides")
        self.assertEqual(lina.allergies, "Arachides")
        mine = self.T.browse(lina.id)
        self.assertEqual(mine.name, "Lina H")  # the teacher's own class
        with self.assertRaises(AccessError):
            mine.read(["allergies"])
        with self.assertRaises(AccessError):
            self.T.search([("allergies", "ilike", "arachide")])

    def test_special_needs(self):
        row = self.S.algharb_school_health_save(self.lina["id"], {"special_needs": "Suivi orthophonique", "share_alerts": True})
        self.assertEqual((row["special_needs"], row["alerts"]), ("Suivi orthophonique", []))
        overview = self.S.algharb_school_health_overview(self.c1["id"])["pupils"]
        self.assertEqual({p["name"]: p["special_needs"] for p in overview}, {"Lina H": True, "Omar H": False})
