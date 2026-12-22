from datetime import date, timedelta

from odoo.exceptions import UserError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestAssessment(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        S = cls.S = cls.env["algharb.student"]
        today = date.today()
        start = date(today.year - (today.month < 9), 9, 1)
        cls.year = S.algharb_school_year_save({"name": "A-year", "date_start": str(start),
                                               "date_end": str(date(start.year + 1, 6, 30))})
        cls.middle = S.algharb_school_level_save({"name": "1AC-A", "cycle": "middle", "tuition": 2500})
        cls.primary = S.algharb_school_level_save({"name": "CE2-A", "cycle": "primary", "tuition": 1500})
        cls.c = S.algharb_school_class_save({"name": "1AC-1", "year_id": cls.year["id"], "level_id": cls.middle["id"]})
        cls.p = S.algharb_school_class_save({"name": "CE2-1", "year_id": cls.year["id"], "level_id": cls.primary["id"]})
        cls.maths = S.algharb_school_subject_save({"name": "Maths", "level_id": cls.middle["id"], "coefficient": 4})
        cls.arabic = S.algharb_school_subject_save({"name": "Arabe", "level_id": cls.primary["id"], "coefficient": 3})
        cls.pupils = [S.algharb_school_student_create({
            "name": name, "class_id": cls.c["id"], "enrolment_date": str(start), "guardian": {"name": "Famille " + name}})
            for name in ("Amine", "Basma", "Chama")]
        cls.kid = S.algharb_school_student_create({"name": "Driss", "class_id": cls.p["id"], "enrolment_date": str(start),
                                                   "guardian": {"name": "Famille Driss"}})
        cls.karim = S.algharb_school_teacher_save({"name": "Karim Assess", "email": "karim.assess@school.example"})
        S.algharb_school_assignment_save({"class_id": cls.c["id"], "subject_id": cls.maths["id"],
                                          "teacher_id": cls.karim["id"], "hours": 4})
        S.algharb_school_assessment_save({"levels": {str(cls.middle["id"]): {
            "tests": 2, "scale": "auto", "activity_weight": 1, "oral_weight": 0}}})

    def _save(self, marks, term="1", reason=None, who=None):
        S = self.S.with_user(who) if who else self.S
        return S.algharb_school_grades_save(self.c["id"], term, self.maths["id"],
                                            {str(self.pupils[i]["id"]): v for i, v in marks.items()}, reason=reason)

    def test_scheme_absences_and_scale(self):
        book = self._save({0: {"tests": [14, {"status": "absent"}], "activity": 16},
                           1: {"tests": [12, {"status": "exempt"}], "activity": 15}})
        self.assertEqual((book["tests"], book["scale"], book["activity"], book["oral"]), (2, 20, True, False))
        a, b = book["pupils"][0], book["pupils"][1]
        self.assertEqual(a["average"], 10.0)  # the absence without make-up counts 0
        self.assertEqual(b["average"], 13.5)  # the exempted test is left out
        self.assertEqual(book["makeup_pending"], 1)
        book = self._save({0: {"tests": [14, {"status": "absent", "makeup": 13}]}})
        self.assertEqual(book["pupils"][0]["cells"][1], {"status": "absent", "mark": None, "makeup": 13.0})
        self.assertEqual(book["pupils"][0]["average"], 14.33)
        self.env.company.algharb_school_absent_zero = False
        book = self._save({0: {"tests": [14, {"status": "absent"}]}})
        self.assertEqual(book["pupils"][0]["average"], 15.0)
        # Primary school is marked out of 10 as in Massar, and kept out of 20.
        S = self.S
        res = S.algharb_school_grades_save(self.p["id"], "1", self.arabic["id"], {str(self.kid["id"]): ["7,5"]})
        self.assertEqual((res["scale"], res["pupils"][0]["cells"][0]["mark"], res["pupils"][0]["average"]), (10, 7.5, 7.5))
        self.assertEqual(self.env["algharb.school.grade"].search([("student_id", "=", self.kid["id"])]).mark, 15.0)
        with self.assertRaises(UserError):
            S.algharb_school_grades_save(self.p["id"], "1", self.arabic["id"], {str(self.kid["id"]): [11]})
        card = self.env["algharb.student"].browse(self.kid["id"])._algharb_report_card("1")
        self.assertEqual((card["scale"], card["tests"]), (10, 4))
        html = self.env["ir.actions.report"]._render_qweb_html(
            "algharb_school_ma.action_report_card", [self.kid["id"]], data={"term": "1"})[0]
        self.assertIn(b"7.50", html)

    def test_hand_in_validate_and_log(self):
        result = self.S.algharb_school_teacher_invite(self.karim["id"], lang="fr", link_base="https://ecole.example")
        self.assertTrue(result["url"])
        user = self.env["algharb.school.teacher"].browse(self.karim["id"]).user_id
        book = self._save({0: [12, 13]}, who=user)
        self.assertEqual(book["markbook"]["state"], "open")
        self.assertFalse(book["markbook"]["can_validate"])
        T = self.S.with_user(user)
        book = T.algharb_school_markbook_action(self.c["id"], "1", self.maths["id"], "submit")
        self.assertEqual((book["markbook"]["state"], book["markbook"]["can_edit"]), ("submitted", False))
        with self.assertRaises(UserError):
            self._save({0: [15, 13]}, who=user)
        with self.assertRaises(UserError):
            T.algharb_school_markbook_action(self.c["id"], "1", self.maths["id"], "validate")
        self.S.algharb_school_markbook_action(self.c["id"], "1", self.maths["id"], "reopen")
        # After the deadline, the teacher asks the office.
        year = self.env["algharb.school.year"].browse(self.year["id"])
        yesterday = max(year.date_start, date.today() - timedelta(days=1))
        self.S.algharb_school_assessment_save({"years": {str(year.id): {"deadline_1": str(yesterday)}}})
        if yesterday < date.today():
            with self.assertRaises(UserError):
                self._save({0: [15, 13]}, who=user)
        book = self.S.algharb_school_markbook_action(self.c["id"], "1", self.maths["id"], "validate")
        self.assertEqual(book["markbook"]["state"], "validated")
        self.assertTrue(book["markbook"]["needs_reason"])
        with self.assertRaises(UserError):
            self._save({0: [12, 16]})
        book = self._save({0: [12, {"status": "absent", "makeup": 11}]}, reason="Copie recorrigée")
        log = book["markbook"]["log"]
        self.assertEqual([(entry["before"], entry["after"], entry["reason"]) for entry in log],
                         [("13", "abs:11", "Copie recorrigée")])

    def test_council_risk_and_publication(self):
        S = self.S
        self._save({0: [17, 17], 1: [13, 13], 2: [7, 7]})
        S.algharb_school_markbook_action(self.c["id"], "1", self.maths["id"], "validate")
        Risk = self.env["algharb.school.risk"]
        flagged = Risk.search([("class_id", "=", self.c["id"])])
        self.assertEqual((flagged.student_id.name, flagged.reason), ("Chama", "low"))
        council = S.algharb_school_council(self.c["id"], "1")
        self.assertEqual([p["suggested"] for p in council["pupils"]], ["honour", "encourage", "warning"])
        self.assertEqual(council["stats"]["success"], 66.67)
        self.assertEqual(council["stats"]["distribution"], [1, 0, 0, 1, 0, 1])
        self.assertEqual(council["markbooks"], [{"id": self.maths["id"], "name": "Maths", "state": "validated",
                                                 "has_marks": True}])
        council = S.algharb_school_council_save(
            self.c["id"], "1", {"date": str(date.today()), "attendees": "Direction, Karim"},
            {str(self.pupils[2]["id"]): {"remark": "Doit se ressaisir", "distinction": "reprimand"}}, suggest=True)
        self.assertEqual([p["distinction"] for p in council["pupils"]], ["honour", "encourage", "reprimand"])
        council = S.algharb_school_council_close(self.c["id"], "1")
        self.assertEqual(council["council"]["state"], "closed")
        with self.assertRaises(UserError):
            S.algharb_school_council_save(self.c["id"], "1", {}, {str(self.pupils[0]["id"]): {"remark": "x"}})
        card = self.env["algharb.student"].browse(self.pupils[0]["id"])._algharb_report_card("1")
        self.assertEqual(card["distinction"], "honour")
        html = self.env["ir.actions.report"]._render_qweb_html(
            "algharb_school_ma.action_report_school_council", [self.c["id"]], data={"term": "1"})[0]
        self.assertIn(b"Doit se ressaisir", html)
        # Second term: Amine falls by 3 points, Chama is back up.
        self._save({0: [14, 14], 2: [12, 12]}, term="2")
        S.algharb_school_markbook_action(self.c["id"], "2", self.maths["id"], "validate")
        drop = Risk.search([("class_id", "=", self.c["id"]), ("term", "=", "2")])
        self.assertEqual([(r.student_id.name, r.reason) for r in drop], [("Amine", "drop")])
        analysis = S.algharb_school_marks_analysis("2")
        row = next(r for r in analysis["classes"] if r["id"] == self.c["id"])
        self.assertEqual((row["average"], row["previous"], row["validated"]), (13.0, 12.33, 1))
        self.assertEqual([r["name"] for r in analysis["risks"] if r["class"] == "1AC-1"], ["Amine"])
        self.assertEqual(analysis["teachers"][0]["teacher"], "Karim Assess")
        ends = S.algharb_school_year_end(self.year["id"])
        mine = next(c for c in ends["classes"] if c["id"] == self.c["id"])
        self.assertEqual(mine["pupils"][0]["distinction_1"], "honour")
        dashboard = S.algharb_school_dashboard()
        self.assertEqual((dashboard["marks"]["validated"], dashboard["marks"]["books"]), (1, 1))
