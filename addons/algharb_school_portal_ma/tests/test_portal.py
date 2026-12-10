from odoo.exceptions import AccessError, UserError
from odoo.tests import TransactionCase, tagged

from odoo.addons.algharb_cmi_ma.lib import ma_cmi


@tagged("post_install", "-at_install")
class TestParentsPortal(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        cls.env.company.email = "contact@ecole.example.ma"
        S = cls.Student = cls.env["algharb.student"]
        S.algharb_school_year_save({"name": "2024-2025", "date_start": "2024-09-01", "date_end": "2025-06-30"})
        year = cls.env["algharb.school.year"].search([("name", "=", "2024-2025")])
        level = S.algharb_school_level_save({"name": "CM2", "cycle": "primary", "tuition": 1200})
        cls.cls = S.algharb_school_class_save({"name": "CM2-C", "year_id": year.id, "level_id": level["id"]})
        cls.math = S.algharb_school_subject_save({"name": "Maths", "level_id": level["id"], "coefficient": 3})
        cls.a = S.algharb_school_student_create({"name": "Sara", "class_id": cls.cls["id"], "enrolment_date": "2024-09-01",
                                                 "guardian": {"name": "Famille Sara", "lang": "fr"}})
        cls.b = S.algharb_school_student_create({"name": "Other", "class_id": cls.cls["id"], "enrolment_date": "2024-09-01",
                                                 "guardian": {"name": "Famille Other"}})
        cls.guardian = cls.env["res.partner"].browse(cls.a["guardian_id"])
        S.algharb_school_grades_save(cls.cls["id"], "1", cls.math["id"], {str(cls.a["id"]): [16, 14, None, None],
                                                                          str(cls.b["id"]): [10, None, None, None]})
        S.algharb_school_roll_save(cls.cls["id"], "2024-10-07", [{"student_id": cls.a["id"], "status": "late"}])
        S.algharb_school_bill("2024-09-01", "2024-09-01")

    def _invite(self):
        return self.Student.algharb_school_parent_invite(self.guardian.id, "sara.parent@example.ma", "fr",
                                                         "https://ecole.algharb.ma")

    def test_invite_and_revoke(self):
        self.assertEqual(self.Student.algharb_school_family(self.guardian.id)["parent"]["state"], "none")
        result = self._invite()
        self.assertTrue(result["url"].startswith("https://ecole.algharb.ma/fr/invite?token="))
        self.assertEqual(result["parent"]["state"], "invited")
        user = self.env["res.users"].search([("login", "=", "sara.parent@example.ma")])
        self.assertTrue(user._is_portal())
        self.assertEqual(user.partner_id, self.guardian)
        self.assertEqual(self.guardian.email, "sara.parent@example.ma")
        mail = self.env["mail.mail"].search([("email_to", "=", "sara.parent@example.ma")])
        self.assertIn(result["url"].replace("&", "&amp;"), mail.body_html)
        # The same address cannot open a second account.
        other = self.env["res.partner"].browse(self.b["guardian_id"])
        with self.assertRaises(UserError):
            self.Student.algharb_school_parent_invite(other.id, "sara.parent@example.ma", "fr", "https://ecole.algharb.ma")
        revoked = self.Student.algharb_school_parent_revoke(self.guardian.id)
        self.assertEqual(revoked["parent"]["state"], "revoked")
        self.assertFalse(user.active)
        # Invited again: the same account comes back.
        self.assertEqual(self._invite()["parent"]["state"], "invited")
        self.assertTrue(user.active)

    def test_parent_sees_own_children_and_published_marks(self):
        self._invite()
        user = self.env["res.users"].search([("login", "=", "sara.parent@example.ma")])
        P = self.env["algharb.school.parent"].with_user(user)
        home = P.algharb_parent_home()
        self.assertEqual([c["name"] for c in home["children"]], ["Sara"])
        self.assertEqual(home["children"][0]["late"], 1)
        self.assertGreater(home["balance"], 0)
        # Marks stay hidden until the director publishes the term.
        child = P.algharb_parent_child(self.a["id"])
        self.assertIsNone(child["term"])
        self.assertIsNone(child["card"])
        results = self.Student.algharb_school_publish(self.cls["id"], "1")
        self.assertTrue(results["published"])
        child = P.algharb_parent_child(self.a["id"], "1")
        self.assertEqual(child["card"]["average"], 15.0)
        self.assertEqual(child["card"]["rank"], 1)
        self.assertEqual(child["card"]["subjects"][0]["marks"][:2], [16.0, 14.0])
        with self.assertRaises(UserError):
            P.algharb_parent_child(self.b["id"])
        account = P.algharb_parent_account()
        self.assertEqual(len(account["invoices"]), 1)
        self.assertFalse(account["card"])
        # Staff screens stay closed to parents.
        with self.assertRaises(AccessError):
            self.Student.with_user(user).algharb_school_family(self.guardian.id)
        with self.assertRaises(AccessError):
            self.env["algharb.school.parent"].algharb_parent_home()  # an internal user

    def test_card_payment(self):
        self._invite()
        user = self.env["res.users"].search([("login", "=", "sara.parent@example.ma")])
        self.Student.algharb_school_cmi_save({"client_id": "600000001", "store_key": "SchoolKey|1", "live": False})
        settings = self.Student.algharb_school_setup()["settings"]
        self.assertTrue(settings["cmi_key_set"])
        self.assertNotIn("SchoolKey", str(settings))
        P = self.env["algharb.school.parent"].with_user(user)
        invoice = self.env["account.move"].search([("partner_id", "=", self.guardian.id)])
        form = P.algharb_parent_card_start(invoice.id, "fr", "https://e.ma/ok", "https://e.ma/ko", "https://e.ma/cb")
        self.assertEqual(form["url"], ma_cmi.TEST_GATEWAY)
        self.assertEqual(form["fields"]["amount"], "1200.00")
        tx = self.env["algharb.school.card.payment"].search([("move_id", "=", invoice.id)])
        Tx = self.env["algharb.school.card.payment"]
        params = {"oid": tx.name, "amount": "1200.00", "currency": "504", "ProcReturnCode": "00", "Response": "Approved",
                  "TransId": "T1", "MaskedPan": "4111XXXXXXXX1111"}
        bad = dict(params, HASH="forged")
        self.assertEqual(Tx._handle_callback(bad), ma_cmi.REFUSE)
        params["HASH"] = ma_cmi.sign(params, "SchoolKey|1")
        self.assertEqual(Tx._handle_callback(params), ma_cmi.CAPTURE)
        self.assertEqual(tx.state, "done")
        self.assertIn(invoice.payment_state, ("paid", "in_payment"))
        # The same result delivered twice records one payment.
        self.assertEqual(Tx._handle_callback(params), ma_cmi.CAPTURE)
        self.assertEqual(len(self.env["account.payment"].search([("partner_id", "=", self.guardian.id)])), 1)
        self.assertEqual(P.algharb_parent_card_status(invoice.id)["state"], "done")
        with self.assertRaises(UserError):
            P.algharb_parent_card_start(invoice.id, "fr", "https://e.ma/ok", "https://e.ma/ko", "https://e.ma/cb")
