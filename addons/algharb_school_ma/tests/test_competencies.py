import base64
import io
import time
from datetime import date, timedelta

from odoo.exceptions import AccessError, UserError, ValidationError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestCompetencies(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        S = cls.S = cls.env["algharb.student"]
        today = date.today()
        start = date(today.year - (today.month < 9), 9, 1)
        year = S.algharb_school_year_save({"name": "C-year", "date_start": str(start),
                                           "date_end": str(date(start.year + 1, 6, 30))})
        cls.level = S.algharb_school_level_save({"name": "4AP-C", "cycle": "primary", "tuition": 2000})
        cls.a = S.algharb_school_class_save({"name": "4-A", "year_id": year["id"], "level_id": cls.level["id"]})
        cls.maths = S.algharb_school_subject_save({"name": "Maths C", "level_id": cls.level["id"], "coefficient": 3})
        cls.french = S.algharb_school_subject_save({"name": "Français C", "level_id": cls.level["id"], "coefficient": 2})
        karim = S.algharb_school_teacher_save({"name": "Karim C", "email": "karim.comp@school.example"})
        S.algharb_school_assignment_save({"class_id": cls.a["id"], "subject_id": cls.maths["id"],
                                          "teacher_id": karim["id"], "hours": 5})
        cls.p1 = S.algharb_school_student_create({"name": "Amine", "class_id": cls.a["id"], "enrolment_date": str(start),
                                                  "guardian": {"name": "Famille Amine C"}})
        cls.p2 = S.algharb_school_student_create({"name": "Badr", "class_id": cls.a["id"], "enrolment_date": str(start),
                                                  "guardian": {"name": "Famille Badr C"}})
        S.algharb_school_teacher_invite(karim["id"], lang="fr", link_base="https://ecole.example")
        cls.T = S.with_user(cls.env["algharb.school.teacher"].browse(karim["id"]).user_id)

    def _grid(self):
        S = self.S
        grid = S.algharb_school_comp_save({"subject_id": self.maths["id"], "term": "1", "code": "M1",
                                           "names": {"fr": "Calculer une somme", "en": "Add numbers"}})
        grid = S.algharb_school_comp_save({"subject_id": self.maths["id"], "term": "1", "code": "M2",
                                           "names": {"fr": "Résoudre un problème"}})
        return [c["id"] for s in grid["subjects"] if s["id"] == self.maths["id"] for c in s["competencies"]]

    def test_grid_published_and_rated(self):
        S, T = self.S, self.T
        m1, m2 = self._grid()
        row = next(s for s in S.algharb_school_comp_grid(self.level["id"])["subjects"] if s["id"] == self.maths["id"])
        self.assertEqual(row["competencies"][0]["names"]["en"], "Add numbers")
        # Teachers rate only once the director has published the grid.
        sheet = T.algharb_school_comp_sheet(self.a["id"], self.maths["id"], "1")
        self.assertEqual(sheet["competencies"], [])
        with self.assertRaises(UserError):
            T.algharb_school_comp_rate(self.a["id"], self.maths["id"], "1", [])
        with self.assertRaises(AccessError):
            T.algharb_school_comp_publish(self.maths["id"])
        with self.assertRaises(UserError):
            S.algharb_school_comp_publish(self.french["id"])  # no competency yet
        S.algharb_school_comp_publish(self.maths["id"])
        now = time.time() * 1000
        sheet = T.algharb_school_comp_rate(self.a["id"], self.maths["id"], "1", [
            {"student_id": self.p1["id"], "competency_id": m1, "level": "3"},
            {"student_id": self.p2["id"], "competency_id": m1, "level": "2"},
            {"student_id": 999999, "competency_id": m2, "level": "1"}], taken_at=now)
        self.assertEqual((sheet["rated"], sheet["expected"], sheet["skipped"]), (2, 4, 1))
        self.assertEqual(sheet["levels"][str(self.p1["id"])][str(m1)], "3")
        # A rating sent later from a phone that stayed offline does not replace a newer one; clearing works.
        sheet = T.algharb_school_comp_rate(self.a["id"], self.maths["id"], "1", [
            {"student_id": self.p1["id"], "competency_id": m1, "level": "1"}], taken_at=now - 3600000)
        self.assertEqual((sheet["levels"][str(self.p1["id"])][str(m1)], sheet["skipped"]), ("3", 1))
        sheet = T.algharb_school_comp_rate(self.a["id"], self.maths["id"], "1", [
            {"student_id": self.p2["id"], "competency_id": m1, "level": ""}])
        self.assertEqual(sheet["rated"], 1)
        with self.assertRaises(AccessError):
            T.algharb_school_comp_sheet(self.a["id"], self.french["id"], "1")
        with self.assertRaises(UserError):
            T.algharb_school_comp_rate(self.a["id"], self.maths["id"], "1",
                                       [{"student_id": self.p1["id"], "competency_id": m1, "level": "9"}])
        # The report card prints the published grid with the pupil's mastery.
        card = self.env["algharb.student"].browse(self.p1["id"])._algharb_report_card("1")
        self.assertEqual([(i["code"], i["level"]) for i in card["competencies"][0]["items"]], [("M1", "3"), ("M2", None)])
        self.assertTrue(self.env.ref("algharb_school_ma.action_report_card")._render_qweb_html(
            "algharb_school_ma.report_card", [self.p1["id"]], data={"term": "1"})[0])
        # Evidence beside the marks: observations and mastery, no suggested mark.
        ev = T.algharb_school_comp_evidence(self.a["id"], self.maths["id"], "1")
        self.assertEqual(ev["competencies"], 2)
        self.assertEqual(next(p for p in ev["pupils"] if p["id"] == self.p1["id"])["mastery"], {"1": 0, "2": 0, "3": 1})
        self.assertNotIn("mark", str(ev.keys()))

    def test_limits(self):
        S = self.S
        for i in range(12):
            S.algharb_school_comp_save({"subject_id": self.french["id"], "term": "2", "code": f"F{i}", "names": {"fr": f"C{i}"}})
        with self.assertRaises(ValidationError):
            S.algharb_school_comp_save({"subject_id": self.french["id"], "term": "2", "code": "F99", "names": {"fr": "Trop"}})
        with self.assertRaises(UserError):
            S.algharb_school_comp_save({"subject_id": self.french["id"], "term": "2", "code": "", "names": {"fr": "x"}})

    def test_import_and_alerts(self):
        S = self.S
        try:
            import xlsxwriter
        except ImportError:
            self.skipTest("xlsxwriter")
        buf = io.BytesIO()
        book = xlsxwriter.Workbook(buf)
        sheet = book.add_worksheet()
        for r, row in enumerate([["Niveau", "Matière", "Semestre", "Code", "Compétence (français)", "Compétence (arabe)"],
                                 ["4AP-C", "Maths C", "1er semestre", "G1", "Reconnaître les formes", "التعرف على الأشكال"],
                                 ["4AP-C", "Inconnue", "1", "G2", "x", ""]]):
            sheet.write_row(r, 0, row)
        book.close()
        data = base64.b64encode(buf.getvalue()).decode()
        preview = S.algharb_school_import_preview("competencies", "grille.xlsx", data)
        self.assertEqual(preview["counts"]["create"], 1)
        self.assertEqual(preview["counts"]["error"], 1)
        result = S.algharb_school_import_apply("competencies", "grille.xlsx", data)
        self.assertEqual(result["created"], 1)
        comp = self.env["algharb.school.competency"].search([("code", "=", "G1")])
        self.assertEqual(comp.with_context(lang="fr_FR").name, "Reconnaître les formes")
        # Alerts: homework not done three times in a subject; a pupil nobody observed for two weeks.
        cats = {c.code: c for c in self.env["algharb.school.obs.category"]._algharb_for(self.env.company)}
        Obs = self.env["algharb.school.observation"]
        for d in (1, 3, 5):
            Obs.create({"student_id": self.p1["id"], "class_id": self.a["id"], "subject_id": self.maths["id"],
                        "date": date.today() - timedelta(days=d), "category_id": cats["homework_missing"].id})
        alerts = S._algharb_obs_alerts(self.env["algharb.school.class"].browse(self.a["id"]), date.today())
        self.assertIn(("homework", self.p1["id"]), [(a["kind"], a["student_id"]) for a in alerts])
        self.assertIn(("unobserved", self.p2["id"]), [(a["kind"], a["student_id"]) for a in alerts])
        # Daily observations are deleted one year after their school year.
        Obs.search([("class_id", "=", self.a["id"])])
        self.assertEqual(Obs._algharb_cron_purge(), 0)

    def test_school_switches(self):
        S, T = self.S, self.T
        self._grid()
        S.algharb_school_comp_publish(self.maths["id"])
        self.assertEqual(T.algharb_teacher_home()["features"], {"observations": True, "competencies": True})
        with self.assertRaises(AccessError):
            T.algharb_school_features_save({"competencies": False})
        S.algharb_school_features_save({"competencies": False, "observations": False})
        self.assertEqual(T.algharb_teacher_home()["features"], {"observations": False, "competencies": False})
        with self.assertRaises(UserError):
            T.algharb_school_comp_sheet(self.a["id"], self.maths["id"], "1")
        with self.assertRaises(UserError):
            T.algharb_school_obs_sheet(self.a["id"], self.maths["id"])
        self.assertEqual(self.env["algharb.student"].browse(self.p1["id"])._algharb_report_card("1")["competencies"], [])
        ev = T.algharb_school_comp_evidence(self.a["id"], self.maths["id"], "1")
        self.assertEqual((ev["competencies"], ev["categories"]), (0, []))
        self.assertEqual(S._algharb_obs_alerts(self.env["algharb.school.class"].browse(self.a["id"]), date.today()), [])
        # Turned back on: nothing was lost.
        S.algharb_school_features_save({"competencies": True})
        self.assertEqual(len(T.algharb_school_comp_sheet(self.a["id"], self.maths["id"], "1")["competencies"]), 2)
