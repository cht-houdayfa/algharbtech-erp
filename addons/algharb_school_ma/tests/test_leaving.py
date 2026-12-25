from odoo.exceptions import AccessError, UserError
from odoo.tests import HttpCase, TransactionCase, new_test_user, tagged


class LeavingCase:
    @classmethod
    def _school(cls):
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        S = cls.S = cls.env["algharb.student"]
        year = S.algharb_school_year_save({"name": "2093-2094", "date_start": "2093-09-01", "date_end": "2094-06-30"})
        level = S.algharb_school_level_save({"name": "CE2-L", "cycle": "primary", "tuition": 900})
        klass = S.algharb_school_class_save({"name": "CE2-L1", "year_id": year["id"], "level_id": level["id"]})
        row = S.algharb_school_student_create({
            "name": "Nour L", "massar_code": "G987654321", "class_id": klass["id"], "enrolment_date": "2093-09-02",
            "guardian": {"name": "Famille Depart", "lang": "fr_FR"}})
        cls.pupil = S.browse(row["id"])
        cls.clerk = new_test_user(cls.env, login="depart.sec", groups="algharb_school_ma.group_school_user")


@tagged("post_install", "-at_install")
class TestLeavingCertificate(LeavingCase, TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls._school()

    def test_only_after_leaving(self):
        with self.assertRaises(UserError):
            self.S.algharb_school_leaving_issue(self.pupil.id)

    def test_numbered_and_kept(self):
        S = self.S.with_user(self.clerk)
        self.pupil.action_leave("2094-01-15")
        first = S.algharb_school_leaving_issue(self.pupil.id)
        self.assertRegex(first["number"], r"^DEP/\d{4}/\d{4}$")
        self.assertEqual((first["pupil"], first["massar_code"], first["level_name"], first["enrolment_date"],
                          first["leave_date"]), ("Nour L", "G987654321", "CE2-L", "2093-09-02", "2094-01-15"))
        self.pupil.name = "Nour Lamrani"  # a corrected name is taken when issued again, under the same number
        again = S.algharb_school_leaving_issue(self.pupil.id)
        self.assertEqual((again["id"], again["number"], again["pupil"]), (first["id"], first["number"], "Nour Lamrani"))
        self.pupil.action_reenrol()
        self.pupil.action_leave("2094-03-01")
        second = S.algharb_school_leaving_issue(self.pupil.id)
        self.assertNotEqual(second["number"], first["number"])
        rows = S.algharb_school_student_detail(self.pupil.id)["leavings"]
        self.assertEqual([r["number"] for r in rows], [second["number"], first["number"]])

    def test_unpaid_fees_do_not_block(self):
        self.S.algharb_school_bill("2093-09-01", "2093-09-01")
        self.assertTrue(self.env["account.move"].search([("partner_id", "=", self.pupil.guardian_id.id),
                                                         ("payment_state", "=", "not_paid")]))
        self.pupil.action_leave("2094-01-15")
        self.assertTrue(self.S.algharb_school_leaving_issue(self.pupil.id)["number"])

    def test_teachers_have_no_access(self):
        teacher = new_test_user(self.env, login="depart.prof", groups="algharb_school_ma.group_school_teacher")
        self.pupil.action_leave("2094-01-15")
        with self.assertRaises(AccessError):
            self.S.with_user(teacher).algharb_school_leaving_issue(self.pupil.id)


@tagged("post_install", "-at_install")
class TestLeavingCertificateReport(LeavingCase, HttpCase):
    def test_report(self):
        self._school()
        for lang in ("fr_FR", "ar_001"):
            self.env["res.lang"]._activate_lang(lang)
        self.pupil.action_leave("2094-01-15")
        row = self.S.algharb_school_leaving_issue(self.pupil.id)
        html = self.env["ir.actions.report"]._render_qweb_html(
            "algharb_school_ma.report_school_leaving", [row["id"]], {"lang": "en_US"})[0].decode()
        for text in ("Leaving Certificate", row["number"], "Nour L", "G987654321", "CE2-L", "has left"):
            self.assertIn(text, html)
        key = self.env["res.users.apikeys"].with_user(self.clerk).sudo()._generate("rpc", "depart", False)
        res = self.url_open(f"/algharb/school/leaving/{row['id']}/pdf?lang=ar",
                            headers={"Authorization": f"Bearer {key}"}, allow_redirects=False)
        self.assertEqual((res.status_code, res.headers["Content-Type"]), (200, "application/pdf"))
