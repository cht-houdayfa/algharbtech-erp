from datetime import date, timedelta

from odoo.exceptions import AccessError, UserError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestSchoolContracts(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        S = cls.S = cls.env["algharb.student"]
        today = date.today()
        cls.start = start = date(today.year - (today.month < 9), 9, 1)
        cls.year = S.algharb_school_year_save({"name": "K-year", "date_start": str(start),
                                               "date_end": str(date(start.year + 1, 6, 30))})
        cls.next_year = S.algharb_school_year_save({"name": "K-next", "date_start": str(date(start.year + 1, 9, 1)),
                                                    "date_end": str(date(start.year + 2, 6, 30))})
        cls.level = S.algharb_school_level_save({"name": "CE2-K", "cycle": "primary", "tuition": 1200, "registration": 2000})
        cls.c1 = S.algharb_school_class_save({"name": "CE2-K1", "year_id": cls.year["id"], "level_id": cls.level["id"]})
        cls.pupil = S.algharb_school_student_create({
            "name": "Rim K", "class_id": cls.c1["id"], "enrolment_date": str(start),
            "guardian": {"name": "Famille K", "phone": "0661000999", "lang": "fr_FR"}})

    def test_fees_cannot_rise_during_the_year(self):
        S = self.S
        Level = self.env["algharb.school.level"].browse(self.level["id"])
        year = self.env["algharb.school.year"].browse(self.year["id"])
        Level.write({"tuition": 1500})  # the running year keeps its fees
        self.assertEqual(Level._algharb_fees(year)["tuition"], 1200)
        with self.assertRaises(UserError):
            S.algharb_school_fees_save(year.id, [{"level_id": Level.id, "tuition": 1300, "registration": 2000}])
        S.algharb_school_fees_save(year.id, [{"level_id": Level.id, "tuition": 1100, "registration": 2000}])  # down is fine
        self.assertEqual(Level._algharb_fees(year)["tuition"], 1100)
        with self.assertRaises(UserError):  # a rise for next year needs its reason
            S.algharb_school_fees_save(self.next_year["id"], [{"level_id": Level.id, "tuition": 1300, "registration": 2000}])
        data = S.algharb_school_fees_save(self.next_year["id"], [{
            "level_id": Level.id, "tuition": 1300, "registration": 2000, "reason": "Nouvelle salle informatique"}])
        row = data["levels"][0]
        self.assertEqual((row["tuition"], row["previous"]["tuition"], row["reason"]), (1300, 1100, "Nouvelle salle informatique"))
        S.algharb_school_fees_publish(self.next_year["id"])
        notices = self.env["algharb.school.announcement"].search([("company_id", "=", self.env.company.id)])
        self.assertTrue(any("K-next" in n.title for n in notices))
        public = self.env["algharb.school.application"]._algharb_public_fees(self.env.company)
        self.assertEqual([y["year"] for y in public], ["K-year", "K-next"])

    def test_clauses_kept_in_each_language(self):
        for code in ("en_US", "fr_FR", "ar_001"):
            self.env["res.lang"]._activate_lang(code)
        S, year = self.S, self.year["id"]
        text = lambda lang: S.with_context(lang=lang).algharb_school_contract_template(year)["text"]  # noqa: E731
        self.assertIn("موضوع العقد", text("ar_001"))
        self.assertIn("Objet", text("fr_FR"))
        self.assertIn("Purpose", text("en_US"))
        S.with_context(lang="fr_FR").algharb_school_contract_template_save(year, "## Article ajouté\n\n" + text("fr_FR"))
        self.assertIn("Article ajouté", text("fr_FR"))
        self.assertIn("موضوع العقد", text("ar_001"))
        self.assertNotIn("Article ajouté", text("ar_001") + text("en_US"))

    def test_contract_issue_and_signature(self):
        S = self.S
        data = S.algharb_school_contracts(self.year["id"])
        self.assertEqual(data["counts"], {"pupils": 1, "signed": 0, "sent": 0, "missing": 1})
        self.assertEqual(S.algharb_school_contract_issue(self.year["id"]), {"issued": 1, "unchanged": 0})
        self.assertEqual(S.algharb_school_contract_issue(self.year["id"]), {"issued": 0, "unchanged": 1})
        contract = self.env["algharb.school.contract"].search([("student_id", "=", self.pupil["id"])])
        detail = S.algharb_school_contract(contract.id)
        self.assertEqual(detail["lang"], "fr")
        self.assertEqual([(f["kind"], f["amount"]) for f in detail["content"]["fees"]], [("registration", 2000), ("tuition", 1200)])
        self.assertIn("Révision des frais", detail["clauses"])
        self.assertIn("K-year", detail["clauses"])
        self.assertTrue(detail["intact"])
        # New clauses: the unsigned contract is issued again, the old one cancelled.
        S.with_context(lang="fr_FR").algharb_school_contract_template_save(
            self.year["id"], text="## 1. Objet\n" + "Texte du contrat de l'école. " * 5)
        self.assertEqual(S.algharb_school_contract_issue(self.year["id"])["issued"], 1)
        self.assertEqual(contract.state, "cancelled")
        current = self.env["algharb.school.contract"].search([("student_id", "=", self.pupil["id"]), ("state", "=", "sent")])
        with self.assertRaises(UserError):
            S.algharb_school_contract_paper(current.id, "")
        S.algharb_school_contract_paper(current.id, "Ahmed K", str(date.today()))
        self.assertEqual((current.state, current.sign_method, current.recorded_by_id), ("signed", "paper", self.env.user))
        with self.assertRaises(UserError):
            S.algharb_school_contract_paper(current.id, "Ahmed K")
        # A signed contract is never changed by a later issue.
        self.assertEqual(S.algharb_school_contract_issue(self.year["id"])["issued"], 0)
        self.assertEqual(S.algharb_school_dashboard()["contracts"]["signed"], 1)
        # Tampering with the stored content breaks its fingerprint.
        current.sudo().content = dict(current.content, fees=[])
        self.assertFalse(current._algharb_intact())

    def test_document_requests_within_72_hours(self):
        S = self.S
        row = S.algharb_school_doc_save(self.pupil["id"], "leaving", "Pour l'école publique")
        self.assertFalse(row["overdue"])
        req = self.env["algharb.school.doc.request"].browse(row["id"])
        req.requested_on = req.requested_on - timedelta(hours=73)
        self.assertEqual(S.algharb_school_docs()["overdue"], 1)
        self.assertEqual(S.algharb_school_dashboard()["documents"], {"open": 1, "overdue": 1})
        S.algharb_school_doc_set(req.id, "done")
        self.assertEqual(S.algharb_school_docs()["open"], 0)
        with self.assertRaises(UserError):
            S.algharb_school_doc_save(self.pupil["id"], "passport")

    def test_staff_only(self):
        user = self.env["res.users"].create({"name": "No School", "login": "noschool.k@example.com"})
        with self.assertRaises(AccessError):
            self.S.with_user(user).algharb_school_contracts(self.year["id"])
