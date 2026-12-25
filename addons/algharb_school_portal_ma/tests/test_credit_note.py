from odoo.tests import HttpCase, tagged


@tagged("post_install", "-at_install")
class TestParentCreditNote(HttpCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        cls.env.company.email = "contact@ecole.example.ma"
        S = cls.env["algharb.student"]
        year = S.algharb_school_year_save({"name": "2093-2094", "date_start": "2093-09-01", "date_end": "2094-06-30"})
        level = S.algharb_school_level_save({"name": "CE1-W", "cycle": "primary", "tuition": 1200})
        klass = S.algharb_school_class_save({"name": "CE1-W1", "year_id": year["id"], "level_id": level["id"]})
        cls.guardians = [S.algharb_school_student_create({
            "name": name, "class_id": klass["id"], "enrolment_date": "2093-09-01",
            "guardian": {"name": f"Famille {name}", "lang": "fr_FR"}})["guardian_id"] for name in ("Nour W", "Ali W")]
        S.algharb_school_bill("2093-09-01")
        cls.invoices = [cls.env["account.move"].search([("partner_id", "=", g), ("move_type", "=", "out_invoice")])
                        for g in cls.guardians]
        cls.notes = [cls.env["account.move"].browse(inv.algharb_credit_create("Facture en double")["id"]) for inv in cls.invoices]
        S.algharb_school_parent_invite(cls.guardians[0], "nour.avoir@example.ma", "fr", "https://ecole.algharb.ma")
        cls.parent = cls.env["res.users"].search([("login", "=", "nour.avoir@example.ma")])

    def test_family_sees_what_was_corrected(self):
        rows = self.env["algharb.school.parent"].with_user(self.parent).algharb_parent_account()["invoices"]
        note = next(r for r in rows if r["refund"])
        self.assertEqual((note["id"], note["original"], note["reason"]),
                         (self.notes[0].id, self.invoices[0].name, "Facture en double"))
        self.assertEqual(next(r for r in rows if not r["refund"])["original"], "")
        office = self.env["algharb.student"].algharb_school_family(self.guardians[0])["invoices"]
        self.assertEqual(next(r["original"] for r in office if r["refund"]), self.invoices[0].name)

    def test_only_its_own_document(self):
        self.parent.password = "avoir-parent-2093"
        key = self.env["res.users.apikeys"].with_user(self.parent).sudo()._generate("rpc", "avoir", False)

        def get(move):
            return self.url_open(f"/algharb/school/parent/credit-note/{move.id}/pdf?lang=ar",
                                 headers={"Authorization": f"Bearer {key}"}, allow_redirects=False)
        res = get(self.notes[0])
        self.assertEqual((res.status_code, res.headers["Content-Type"]), (200, "application/pdf"))
        for move in (self.notes[1], self.invoices[0]):
            self.assertEqual(get(move).status_code, 404)
