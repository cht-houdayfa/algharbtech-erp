from odoo.exceptions import AccessError, UserError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestYearEnd(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        S = cls.S = cls.env["algharb.student"]
        cls.env.company.write({"algharb_school_pass_average": 10, "algharb_school_sibling_discount": 0})
        y1 = S.algharb_school_year_save({"name": "2081-2082", "date_start": "2081-09-01", "date_end": "2082-06-30"})
        y2 = S.algharb_school_year_save({"name": "2082-2083", "date_start": "2082-09-01", "date_end": "2083-06-30"})
        cls.y1, cls.y2 = y1["id"], y2["id"]
        cm2 = S.algharb_school_level_save({"name": "CM2", "cycle": "primary", "mark_scale": "20", "tuition": 1800, "registration": 2000, "sequence": 60,
                                           "last_level": True})
        cm1 = S.algharb_school_level_save({"name": "CM1", "cycle": "primary", "mark_scale": "20", "tuition": 1600, "registration": 2000, "sequence": 50,
                                           "next_level_id": cm2["id"], "reregistration": 1200})
        cls.cm1, cls.cm2 = cm1, cm2
        cls.c1 = S.algharb_school_class_save({"name": "CM1-A", "year_id": cls.y1, "level_id": cm1["id"], "capacity": 30})
        cls.c2 = S.algharb_school_class_save({"name": "CM2-A", "year_id": cls.y1, "level_id": cm2["id"], "capacity": 30})
        cls.n1 = S.algharb_school_class_save({"name": "CM1-A", "year_id": cls.y2, "level_id": cm1["id"], "capacity": 30})
        cls.n2a = S.algharb_school_class_save({"name": "CM2-A", "year_id": cls.y2, "level_id": cm2["id"], "capacity": 1})
        cls.n2b = S.algharb_school_class_save({"name": "CM2-B", "year_id": cls.y2, "level_id": cm2["id"], "capacity": 30})
        family = {"name": "Famille Tazi", "lang": "fr"}
        cls.good = S.algharb_school_student_create({"name": "Amine", "class_id": cls.c1["id"], "enrolment_date": "2081-09-01", "guardian": family})
        cls.weak = S.algharb_school_student_create({"name": "Badr", "class_id": cls.c1["id"], "enrolment_date": "2081-09-01", "guardian_id": cls.good["guardian_id"]})
        cls.nomarks = S.algharb_school_student_create({"name": "Chama", "class_id": cls.c1["id"], "enrolment_date": "2081-09-01", "guardian": {"name": "Famille Chami"}})
        cls.last = S.algharb_school_student_create({"name": "Dounia", "class_id": cls.c2["id"], "enrolment_date": "2081-09-01", "guardian": {"name": "Famille Douiri"}})
        maths1 = S.algharb_school_subject_save({"name": "Maths", "level_id": cm1["id"], "coefficient": 2})
        maths2 = S.algharb_school_subject_save({"name": "Maths", "level_id": cm2["id"], "coefficient": 2})
        S.algharb_school_grades_save(cls.c1["id"], "1", maths1["id"], {str(cls.good["id"]): [14, 16], str(cls.weak["id"]): [8, 9]})
        S.algharb_school_grades_save(cls.c1["id"], "2", maths1["id"], {str(cls.good["id"]): [12], str(cls.weak["id"]): [10]})
        S.algharb_school_grades_save(cls.c2["id"], "1", maths2["id"], {str(cls.last["id"]): [13]})
        cls.maths1 = maths1

    def test_decisions_close_reenrol_bill(self):
        S = self.S
        view = S.algharb_school_year_end(self.y1)
        cm1 = next(c for c in view["classes"] if c["id"] == self.c1["id"])
        rows = {p["name"]: p for p in cm1["pupils"]}
        # Amine: T1 15, T2 12 -> 13.50 promoted; Badr: 8.5 and 10 -> 9.25 repeats; Chama has no marks.
        self.assertEqual((rows["Amine"]["average"], rows["Amine"]["rank"], rows["Amine"]["proposed"]), (13.5, 1, "promoted"))
        self.assertEqual((rows["Badr"]["average"], rows["Badr"]["proposed"]), (9.25, "repeat"))
        self.assertIsNone(rows["Chama"]["proposed"])
        last = next(c for c in view["classes"] if c["id"] == self.c2["id"])["pupils"][0]
        self.assertEqual(last["proposed"], "graduated")

        with self.assertRaises(UserError):  # Chama has no decision
            S.algharb_school_year_close(self.y1)
        with self.assertRaises(UserError):  # CM2 has no next level
            S.algharb_school_decisions_save(self.y1, {str(self.last["id"]): "promoted"})
        S.algharb_school_year_close(self.y1, {str(self.nomarks["id"]): "left"})
        view = S.algharb_school_year_end(self.y1)
        self.assertEqual(view["year"]["state"], "closed")
        self.assertEqual(view["counts"], {"promoted": 1, "repeat": 1, "graduated": 1, "left": 1, "undecided": 0})
        dounia = S.browse(self.last["id"])
        self.assertEqual((dounia.state, str(dounia.leave_date)), ("left", "2082-06-30"))
        with self.assertRaises(UserError):  # marks are frozen
            S.algharb_school_grades_save(self.c1["id"], "2", self.maths1["id"], {str(self.good["id"]): [20]})

        plan = S.algharb_school_reenrolment(self.y1)
        self.assertEqual(plan["to_year"]["id"], self.y2)
        lines = {l["name"]: l for l in plan["lines"]}
        self.assertEqual(set(lines), {"Amine", "Badr"})
        self.assertEqual({l["name"] for l in plan["leavers"]}, {"Chama", "Dounia"})
        self.assertEqual((lines["Amine"]["level_name"], lines["Amine"]["proposed_class_id"]), ("CM2", self.n2a["id"]))
        self.assertEqual(lines["Badr"]["proposed_class_id"], self.n1["id"])
        self.assertEqual(lines["Amine"]["fee"], 2000)  # CM2 has no re-enrolment fee: the registration fee applies
        with self.assertRaises(UserError):  # Amine goes to CM2, not CM1
            S.algharb_school_reenrol(self.y1, self.y2, [{"student_id": self.good["id"], "class_id": self.n1["id"]}])
        S.algharb_school_reenrol(self.y1, self.y2, [
            {"student_id": self.good["id"], "class_id": self.n2a["id"]},
            {"student_id": self.weak["id"], "class_id": self.n1["id"]}])
        amine = S.browse(self.good["id"])
        self.assertEqual(amine.class_id.id, self.c1["id"])  # moves on the first day of the new year
        with self.assertRaises(UserError):
            S.algharb_school_year_reopen(self.y1)

        # CM2-A has one seat, taken by Amine: re-enrolling him again is fine, a second pupil is not.
        plan = S.algharb_school_reenrolment(self.y1, self.y2)
        lines = {l["name"]: l for l in plan["lines"]}
        self.assertEqual(lines["Badr"]["fee"], 1200)  # CM1 re-enrolment fee for a returning pupil
        self.assertEqual(plan["families_to_bill"], 1)
        bill = S.algharb_school_reenrol_bill(self.y1, self.y2, "2082-06-15")
        self.assertEqual((bill["count"], bill["total"]), (1, 2000 + 1200))
        with self.assertRaises(UserError):
            S.algharb_school_reenrol_bill(self.y1, self.y2)

        moved = S.algharb_school_year_start(self.y2)
        self.assertEqual(moved["moved"], 2)
        self.assertEqual(amine.class_id.id, self.n2a["id"])
        # September of the new year: tuition only, the registration was billed with the re-enrolment.
        preview = S.algharb_school_billing("2082-09-01")
        family = next(f for f in preview["families"] if f["guardian_id"] == self.good["guardian_id"])
        self.assertEqual(sorted(l["kind"] for l in family["lines"]), ["tuition", "tuition"])
        self.assertEqual(family["total"], 1800 + 1600)

        detail = S.algharb_school_student_detail(self.good["id"])
        self.assertEqual(detail["history"][0]["year_name"], "2081-2082")
        self.assertEqual(detail["history"][0]["decision"], "promoted")
        self.assertEqual(detail["history"][0]["next_class_name"], "CM2-A")
        cert = amine.with_context(lang="en_US")._algharb_certificate()
        self.assertIn("CM2-A", cert["body"])

    def _pupil(self, view, name):
        return next(p for c in view["classes"] for p in c["pupils"] if p["name"] == name)

    def test_level_not_set_is_not_the_last_one(self):
        S, cm2 = self.S, self.env["algharb.school.level"].browse(self.cm2["id"])
        S.algharb_school_decisions_save(self.y1, {str(self.last["id"]): "graduated"})
        cm2.is_last_level = False  # as every level was before the school said which is its last one
        view = S.algharb_school_year_end(self.y1)
        self.assertEqual(view["unset_levels"], ["CM2"])
        dounia = self._pupil(view, "Dounia")
        self.assertEqual((dounia["proposed"], dounia["decision"], dounia["saved"]), (None, None, False))
        for decision in ("graduated", "promoted"):
            with self.assertRaises(UserError):
                S.algharb_school_decisions_save(self.y1, {str(self.last["id"]): decision})
        with self.assertRaisesRegex(UserError, "CM2"):
            S.algharb_school_year_close(self.y1, {str(self.nomarks["id"]): "left", str(self.last["id"]): "left"})
        self.assertEqual(S.browse(self.last["id"]).state, "enrolled")

        # The school opens 6AP: the "completed" saved earlier no longer holds, the pupil moves up.
        six = S.algharb_school_level_save({"name": "6AP", "cycle": "primary", "tuition": 1900, "last_level": True})
        self.assertEqual(S.algharb_school_next_levels_save({str(cm2.id): six["id"]}), 1)
        view = S.algharb_school_year_end(self.y1)
        self.assertEqual((view["unset_levels"], self._pupil(view, "Dounia")["decision"]), ([], "promoted"))
        with self.assertRaises(UserError):  # not the last level
            S.algharb_school_decisions_save(self.y1, {str(self.last["id"]): "graduated"})
        S.algharb_school_year_close(self.y1, {str(self.nomarks["id"]): "left"})
        self.assertEqual(S.browse(self.last["id"]).state, "enrolled")

    def test_next_levels_proposed_and_saved(self):
        S = self.S
        Level = self.env["algharb.school.level"]
        Level.search([("company_id", "=", self.env.company.id), ("id", "not in", [self.cm1["id"], self.cm2["id"]])]).active = False
        self.assertEqual(S.algharb_school_setup()["next_levels"], [])
        ce1 = S.algharb_school_level_save({"name": "CE1", "cycle": "primary", "tuition": 1000})
        ce2 = S.algharb_school_level_save({"name": "CE2", "cycle": "primary", "tuition": 1000})
        club = S.algharb_school_level_save({"name": "Club", "cycle": "primary", "tuition": 1000})
        rows = {r["name"]: (r["kind"], r["next_level_id"]) for r in S.algharb_school_setup()["next_levels"]}
        self.assertEqual(rows, {"CE1": ("next", ce2["id"]), "CE2": ("next", self.cm1["id"]), "Club": ("unknown", None)})
        # A level already set is left alone, an empty choice too.
        done = S.algharb_school_next_levels_save({
            str(ce1["id"]): ce2["id"], str(ce2["id"]): self.cm1["id"], str(self.cm1["id"]): ce1["id"], str(club["id"]): ""})
        self.assertEqual(done, 2)
        self.assertEqual(Level.browse(self.cm1["id"]).next_level_id.id, self.cm2["id"])
        self.assertEqual([r["name"] for r in S.algharb_school_setup()["next_levels"]], ["Club"])
        with self.assertRaises(UserError):  # both at once
            S.algharb_school_level_save({**ce1, "next_level_id": ce2["id"], "last_level": True})

    def test_reopen_and_capacity(self):
        S = self.S
        S.algharb_school_year_close(self.y1, {str(self.nomarks["id"]): "promoted"})
        S.algharb_school_year_reopen(self.y1)
        self.assertEqual(S.browse(self.last["id"]).state, "enrolled")  # Dounia back until the year is closed again
        S.algharb_school_year_close(self.y1, {str(self.nomarks["id"]): "promoted"})
        with self.assertRaises(UserError):  # CM2-A has a single seat
            S.algharb_school_reenrol(self.y1, self.y2, [
                {"student_id": self.good["id"], "class_id": self.n2a["id"]},
                {"student_id": self.nomarks["id"], "class_id": self.n2a["id"]}])
        plan = S.algharb_school_reenrol(self.y1, self.y2, [{"student_id": self.good["id"], "class_id": self.n2a["id"]}])
        chama = next(l for l in plan["lines"] if l["name"] == "Chama")
        self.assertEqual(chama["proposed_class_id"], self.n2b["id"])  # A is full: B is proposed
        S.algharb_school_reenrol(self.y1, self.y2, [{"student_id": self.good["id"], "class_id": None}])
        S.algharb_school_year_reopen(self.y1)  # nobody re-enrolled any more

    def test_secretary_cannot_decide(self):
        secretary = self.env["res.users"].create({
            "name": "Secr", "login": "secr-ye", "group_ids": [(6, 0, [self.env.ref("algharb_school_ma.group_school_user").id])]})
        S = self.S.with_user(secretary)
        self.assertTrue(S.algharb_school_year_end(self.y1)["classes"])
        with self.assertRaises(AccessError):
            S.algharb_school_year_close(self.y1)
        with self.assertRaises(AccessError):
            S.algharb_school_next_levels_save({})

    def test_documents_follow_requested_language_and_term(self):
        active = self.env["res.lang"].search([("active", "=", True)]).mapped("code")
        cases = {"fr_FR": ("Bulletin de notes, second semestre", "Certificat de scolarité"),
                 "ar_001": ("الدورة الثانية", "شهادة مدرسية"),
                 "en_US": ("Report Card, Second Term", "School Certificate")}
        cases = {lang: texts for lang, texts in cases.items() if lang in active}
        self.assertTrue(cases)
        for lang, (card, certificate) in cases.items():
            # As the PDF routes do: the language asked for is the context's and the report data's.
            Report = self.env["ir.actions.report"].with_context(lang=lang)
            html = Report._render_qweb_html("algharb_school_ma.action_report_card", [self.good["id"]],
                                            data={"lang": lang, "term": "2"})[0].decode()
            self.assertIn(card, html)
            html = Report._render_qweb_html("algharb_school_ma.action_report_school_certificate", [self.good["id"]],
                                            data={"lang": lang})[0].decode()
            self.assertIn(certificate, html)
            self.assertIn("CM1-A", html)
