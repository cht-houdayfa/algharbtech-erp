from datetime import date, timedelta

from odoo.exceptions import UserError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestSchoolInstalments(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        S = cls.S = cls.env["algharb.student"]
        cls.env.company.write({"algharb_school_transport_fee": 300, "algharb_school_sibling_discount": 0})
        S.algharb_school_plan_settings_save({"quarter_discount": 5, "year_discount": 10, "bounce_fee": 50})
        cls.year = S.algharb_school_year_save({"name": "2095-2096", "date_start": "2095-09-01", "date_end": "2096-06-30"})
        level = S.algharb_school_level_save({"name": "CM1-Q", "cycle": "primary", "tuition": 1000, "registration": 0})
        cls.cls = S.algharb_school_class_save({"name": "CM1-Q1", "year_id": cls.year["id"], "level_id": level["id"]})
        cls.quarter = S.algharb_school_student_create({
            "name": "Sami Q", "class_id": cls.cls["id"], "enrolment_date": "2095-09-01", "transport": True,
            "guardian": {"name": "Famille Trimestre", "phone": "0661000777", "lang": "fr_FR"}})
        cls.monthly = S.algharb_school_student_create({
            "name": "Nora M", "class_id": cls.cls["id"], "enrolment_date": "2095-09-01",
            "guardian": {"name": "Famille Mensuelle", "phone": "0661000778", "lang": "fr_FR"}})
        cls.bank = cls.env["account.journal"].search([("company_id", "=", cls.env.company.id), ("type", "=", "bank")], limit=1)

    def _invoices(self, guardian_id):
        return self.env["account.move"].search([("partner_id", "=", guardian_id), ("move_type", "=", "out_invoice")],
                                               order="id")

    def test_quarterly_plan_bills_the_term(self):
        S, g = self.S, self.quarter["guardian_id"]
        with self.assertRaises(UserError):
            S.algharb_school_family_plan_save(g, self.year["id"], "weekly")
        plan = S.algharb_school_family_plan_save(g, self.year["id"], "quarterly", "Accord du 1er septembre")
        self.assertEqual((plan["frequency"], plan["discount"]), ("quarterly", 5))
        self.assertEqual([(p["start"], p["due"]) for p in plan["schedule"]],
                         [("2095-09-01", "2095-09-10"), ("2096-01-01", "2096-01-10"), ("2096-04-01", "2096-04-10")])
        preview = S.algharb_school_billing("2095-09-01")
        fam = {f["guardian_name"]: f for f in preview["families"]}
        q = fam["Famille Trimestre"]
        self.assertEqual(sorted({l["month"] for l in q["lines"]}), ["2095-09-01", "2095-10-01", "2095-11-01", "2095-12-01"])
        # 4 months of tuition at 5 % off and of transport.
        self.assertAlmostEqual(q["total"], 4 * 950 + 4 * 300)
        self.assertAlmostEqual(fam["Famille Mensuelle"]["total"], 1000)
        S.algharb_school_bill("2095-09-01", "2095-09-01")
        invoice = self._invoices(g)
        self.assertIn("09/2095 – 12/2095", invoice.invoice_origin)
        # October: the term is billed, only the monthly family is.
        names = [f["guardian_name"] for f in S.algharb_school_billing("2095-10-01")["families"]]
        self.assertEqual(names, ["Famille Mensuelle"])
        S.algharb_school_bill("2096-01-01", "2096-01-01")
        self.assertEqual(len(self._invoices(g)), 2)
        self.assertAlmostEqual(self._invoices(g)[-1].amount_total, 3 * 950 + 3 * 300)
        # The plan shows in the contract.
        content = self.env["algharb.student"].browse(self.quarter["id"])._algharb_contract_content(
            self.env["algharb.school.year"].browse(self.year["id"]), "en_US")
        self.assertTrue(any("term" in r for r in content["reductions"]))
        schedule = S.algharb_school_family_plan(g, self.year["id"])["schedule"]
        self.assertEqual(len(schedule[0]["invoices"]), 1)

    def test_cheques_deposit_bounce_and_replace(self):
        S, g = self.S, self.monthly["guardian_id"]
        S.algharb_school_bill("2095-09-01", "2095-09-01")
        S.algharb_school_bill("2095-10-01", "2095-10-01")
        today = date.today()
        res = S.algharb_school_cheque_save({"partner_id": g, "bank": "Attijariwafa bank", "number": "0004501",
                                            "amount": 1000, "due_date": str(today - timedelta(days=1)), "count": 3})
        self.assertEqual(res["count"], 3)
        cheques = self.env["algharb.school.cheque"].browse(res["ids"])
        self.assertEqual(cheques.mapped("number"), ["0004501", "0004502", "0004503"])
        with self.assertRaises(UserError):  # the same cheque twice
            S.algharb_school_cheque_save({"partner_id": g, "bank": "ATTIJARIWAFA BANK", "number": "0004502",
                                          "amount": 10, "due_date": str(today)})
        first, second, third = cheques
        with self.assertRaises(UserError):  # post-dated: not before its date
            S.algharb_school_cheque_deposit([second.id], self.bank.id, str(today))
        counts = S.algharb_school_cheques("due")["counts"]
        self.assertEqual((counts["portfolio"], counts["due"]), (3, 1))
        dep = S.algharb_school_cheque_deposit([first.id], self.bank.id, str(today))
        self.assertEqual(first.state, "deposited")
        sept = self._invoices(g)[0]
        self.assertIn(sept.payment_state, ("paid", "in_payment"))
        self.assertEqual(S.algharb_school_deposit(dep["id"])["total"], 1000)
        pdf, _fmt = self.env["ir.actions.report"]._render_qweb_html(
            "algharb_school_ma.action_report_school_cheque_deposit", [dep["id"]])
        self.assertIn(b"0004501", pdf)
        # The bank returns it: the September invoice is due again and the bank's fee is billed.
        with self.assertRaises(UserError):
            S.algharb_school_cheque_action(second.id, "bounce")
        detail = S.algharb_school_cheque_action(first.id, "bounce", {"reason": "Provision insuffisante", "fee": 50})
        self.assertEqual(detail["state"], "bounced")
        self.assertTrue(detail["open_bounce"])
        self.assertEqual(sept.payment_state, "not_paid")
        self.assertEqual(detail["fee_invoice"]["total"], 50)
        self.assertEqual(S.algharb_school_cheques("bounced")["counts"]["bounced"], 1)
        # A replacement cheque closes it.
        S.algharb_school_cheque_save({"partner_id": g, "bank": "CIH Bank", "number": "88", "amount": 1050,
                                      "due_date": str(today), "replaces_id": first.id})
        self.assertFalse(S.algharb_school_cheque(first.id)["open_bounce"])
        self.assertEqual(S.algharb_school_dashboard()["cheques"]["bounced"], 0)
        # Given back or entered by mistake, only from the portfolio.
        S.algharb_school_cheque_action(third.id, "give_back")
        self.assertEqual(third.state, "returned")
        with self.assertRaises(UserError):
            S.algharb_school_cheque_action(third.id, "cancel")
        with self.assertRaises(UserError):
            S.algharb_school_cheque_action(first.id, "settle", {"note": ""})
        family = S.algharb_school_family(g)
        self.assertEqual(len(family["cheques"]), 4)

    def test_advance_payment_settles_the_next_bill(self):
        S, g = self.S, self.monthly["guardian_id"]
        S.algharb_school_bill("2095-09-01", "2095-09-01")
        today = date.today()
        res = S.algharb_school_cheque_save({"partner_id": g, "bank": "BMCE", "number": "X1", "amount": 1500,
                                            "due_date": str(today)})
        S.algharb_school_cheque_deposit(res["ids"], self.bank.id, str(today))
        sept, = self._invoices(g)
        self.assertIn(sept.payment_state, ("paid", "in_payment"))
        S.algharb_school_bill("2095-10-01", "2095-10-01")
        octo = self._invoices(g)[-1]
        # 500 left over from the cheque goes to October's invoice at once.
        self.assertAlmostEqual(octo.amount_residual, 500)
