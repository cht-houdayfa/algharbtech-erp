from datetime import date

from odoo.exceptions import AccessError, UserError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestSchoolInsurance(TransactionCase):
    """The yearly insurance fee: its own line everywhere, billed once a year, apart from the registration
    (law 59.21, article 49)."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        S = cls.S = cls.env["algharb.student"]
        cls.env.company.write({"algharb_school_sibling_discount": 10})
        cls.y1 = S.algharb_school_year_save({"name": "2081-2082", "date_start": "2081-09-01", "date_end": "2082-06-30"})["id"]
        cls.y2 = S.algharb_school_year_save({"name": "2082-2083", "date_start": "2082-09-01", "date_end": "2083-06-30"})["id"]
        cls.level = S.algharb_school_level_save({
            "name": "CE1-I", "cycle": "primary", "mark_scale": "20", "tuition": 1000, "registration": 2000,
            "reregistration": 1200, "insurance": 150})
        cls.c1 = S.algharb_school_class_save({"name": "CE1-I1", "year_id": cls.y1, "level_id": cls.level["id"]})
        cls.n1 = S.algharb_school_class_save({"name": "CE1-I1", "year_id": cls.y2, "level_id": cls.level["id"]})
        cls.a = S.algharb_school_student_create({
            "name": "Aya", "class_id": cls.c1["id"], "enrolment_date": "2081-09-01", "scholarship": 50,
            "guardian": {"name": "Famille I", "lang": "fr"}})
        cls.b = S.algharb_school_student_create({
            "name": "Bilal", "class_id": cls.c1["id"], "enrolment_date": "2081-09-02", "guardian_id": cls.a["guardian_id"]})

    def _lines(self, month, kind):
        return [l for f in self.S.algharb_school_billing(month)["families"] for l in f["lines"] if l["kind"] == kind]

    def test_billed_once_a_year_without_discount(self):
        self.assertEqual(self.level["insurance"], 150)
        lines = self._lines("2081-09-01", "insurance")
        self.assertEqual([(l["amount"], l["discount"], l["net"]) for l in lines], [(150, 0, 150), (150, 0, 150)])
        self.S.algharb_school_bill("2081-09-01", "2081-09-01")
        self.assertEqual(self._lines("2081-10-01", "insurance"), [])
        invoice = self.env["account.move"].search([("partner_id", "=", self.a["guardian_id"])])
        names = invoice.invoice_line_ids.mapped("name")
        self.assertEqual(len([n for n in names if "2081-2082" in n]), 4)  # registration and insurance of each child
        invoice.button_draft()
        invoice.button_cancel()
        self.assertEqual(len(self._lines("2081-10-01", "insurance")), 2)  # a cancelled invoice frees it

    def test_zero_until_the_school_sets_it(self):
        level = self.S.algharb_school_level_save({"name": "CE2-I", "cycle": "primary", "tuition": 900, "registration": 500})
        self.assertEqual(level["insurance"], 0)
        cls = self.S.algharb_school_class_save({"name": "CE2-I1", "year_id": self.y1, "level_id": level["id"]})
        self.S.algharb_school_student_create({"name": "Zineb", "class_id": cls["id"], "enrolment_date": "2081-09-01",
                                              "guardian": {"name": "Famille Z"}})
        self.assertNotIn("Zineb", [l["student"] for l in self._lines("2081-09-01", "insurance")])
        with self.assertRaises(UserError):
            self.S.algharb_school_level_save({**level, "insurance": -5})

    def test_added_after_the_registration_was_billed(self):
        Level = self.env["algharb.school.level"].browse(self.level["id"])
        Level.insurance = 0
        self.S.algharb_school_bill("2081-09-01", "2081-09-01")
        Level.insurance = 150
        self.assertEqual(len(self._lines("2081-10-01", "insurance")), 2)
        self.assertEqual(self._lines("2081-10-01", "registration"), [])

    def test_own_account_and_vat(self):
        company = self.env.company
        account = self.env["account.account"].create({
            "code": "712435X", "name": "Insurance T", "account_type": "income", "company_ids": [(6, 0, company.ids)]})
        company.algharb_school_income_insurance_id = account
        self.assertEqual(company.algharb_school_vat_insurance, "0")
        settings = self.S.algharb_school_settings_save({"transport_fee": 0, "canteen_fee": 0, "sibling_discount": 10,
                                                        "vat_insurance": "0"})
        self.assertEqual(settings["vat_insurance"], "0")
        self.S.algharb_school_bill("2081-09-01", "2081-09-01")
        charges = self.env["algharb.school.charge"].search([("kind", "=", "insurance"), ("year_id", "=", self.y1)])
        self.assertEqual(charges.move_line_id.account_id, account)
        self.assertFalse(charges.move_line_id.tax_ids)

    def test_admission_bills_registration_and_insurance(self):
        app = self.S.algharb_school_admission_create({
            "child_name": "Hiba I", "level_id": self.level["id"], "birth_date": "2074-05-05", "gender": "f",
            "guardian_name": "Famille H", "guardian_phone": "0661445566", "year_id": self.y1})["application"]
        detail = self.S.algharb_school_admission_detail(app["id"])
        self.assertEqual((detail["registration"], detail["insurance"]), (2000, 150))
        res = self.S.algharb_school_admission_accept(app["id"], self.c1["id"])
        pupil = self.S.browse(res["student_id"])
        invoice = self.env["algharb.school.application"].browse(app["id"]).invoice_id
        self.assertEqual((invoice.state, invoice.amount_total), ("posted", 2150))
        charges = self.env["algharb.school.charge"].search([("student_id", "=", pupil.id)])
        self.assertEqual({c.kind: c.amount for c in charges}, {"registration": 2000, "insurance": 150})
        self.assertNotIn("Hiba I", [l["student"] for l in self._lines("2081-09-01", "insurance")])

    def test_reenrolment_bills_registration_and_insurance(self):
        S = self.S
        S.algharb_school_year_close(self.y1, {str(self.a["id"]): "repeat", str(self.b["id"]): "repeat"})
        S.algharb_school_reenrol(self.y1, self.y2, [{"student_id": p["id"], "class_id": self.n1["id"]}
                                                    for p in (self.a, self.b)])
        plan = S.algharb_school_reenrolment(self.y1, self.y2)
        self.assertEqual([(l["fee"], l["insurance"], l["billed"]) for l in plan["lines"]], [(1200, 150, False)] * 2)
        self.assertEqual((plan["to_bill"], plan["families_to_bill"]), (2700, 1))
        bill = S.algharb_school_reenrol_bill(self.y1, self.y2, "2082-06-15")
        self.assertEqual((bill["count"], bill["total"]), (1, 2700))
        plan = S.algharb_school_reenrolment(self.y1, self.y2)
        self.assertEqual((plan["to_bill"], [l["billed"] for l in plan["lines"]]), (0, [True, True]))
        with self.assertRaises(UserError):
            S.algharb_school_reenrol_bill(self.y1, self.y2)
        S.algharb_school_year_start(self.y2)
        self.assertEqual(self._lines("2082-09-01", "insurance"), [])

    def test_reenrolment_bills_only_what_is_left(self):
        S = self.S
        S.algharb_school_year_close(self.y1, {str(self.a["id"]): "repeat", str(self.b["id"]): "left"})
        S.algharb_school_reenrol(self.y1, self.y2, [{"student_id": self.a["id"], "class_id": self.n1["id"]}])
        Level = self.env["algharb.school.level"].browse(self.level["id"])
        Level.insurance = 0
        S.algharb_school_reenrol_bill(self.y1, self.y2, "2082-06-15")
        Level.insurance = 150
        plan = S.algharb_school_reenrolment(self.y1, self.y2)
        self.assertEqual((plan["to_bill"], plan["lines"][0]["billed"]), (150, False))
        self.assertEqual(S.algharb_school_reenrol_bill(self.y1, self.y2, "2082-06-20")["total"], 150)

    def test_contract_fee_list_and_announcement(self):
        S = self.S
        pupil, year = S.browse(self.a["id"]), self.env["algharb.school.year"].browse(self.y1)
        fees = pupil._algharb_contract_content(year, "en_US")["fees"]
        self.assertEqual([(f["kind"], f["amount"]) for f in fees],
                         [("registration", 2000), ("insurance", 150), ("tuition", 1000)])
        self.assertEqual(fees[0]["period"], fees[1]["period"])
        row = {"level_id": self.level["id"], "tuition": 1000, "registration": 2000, "reregistration": 1200}
        kept = S.algharb_school_fees_save(self.y1, [row])["levels"]  # a fee left out keeps its amount
        self.assertEqual(next(l for l in kept if l["level_id"] == self.level["id"])["insurance"], 150)
        with self.assertRaises(UserError):  # a rise needs its reason, for the insurance too
            S.algharb_school_fees_save(self.y2, [{**row, "insurance": 180}])
        S.algharb_school_fees_save(self.y2, [{**row, "insurance": 180, "reason": "Nouvelle garantie"}])
        S.algharb_school_fees_publish(self.y2)
        notice = self.env["algharb.school.announcement"].search([("title", "like", "2082-2083")], limit=1)
        self.assertIn("180.00", notice.body)
        S.algharb_school_fees_publish(self.y1)  # the next year to come
        public = self.env["algharb.school.application"]._algharb_public_fees(self.env.company)
        levels = {y["year"]: {l["name"]: l for l in y["levels"]} for y in public}
        self.assertEqual(levels["2081-2082"]["CE1-I"]["insurance"], 150)

    def test_no_rise_during_the_year(self):
        start = date.today().replace(day=1)
        self.S.algharb_school_year_save({"name": "I-now", "date_start": str(start),
                                         "date_end": str(date(start.year + 1, start.month, 1))})
        year = self.env["algharb.school.year"].search([("name", "=", "I-now")])
        Level = self.env["algharb.school.level"].browse(self.level["id"])
        Level.insurance = 200
        self.assertEqual(Level._algharb_fees(year)["insurance"], 150)

    def test_paid_and_shown_apart(self):
        S = self.S
        S.algharb_school_bill("2081-09-01", "2081-09-01")
        rows = S._algharb_year_by_kind(self.env["algharb.school.year"].browse(self.y1))
        self.assertEqual([r["kind"] for r in rows], ["registration", "insurance", "tuition"])
        self.assertEqual(rows[1]["billed"], 300)

    def test_information_for_families(self):
        S = self.S
        info = S.algharb_school_insurance_save({
            "insurer": "Assureur Test", "premium": 95, "cover": "Accidents à l'école\nTrajet", "steps": "1. Prévenir l'école"})
        self.assertEqual((info["insurer"], info["premium"]), ("Assureur Test", 95))
        self.assertIn("Trajet", info["cover"])
        self.assertEqual(S.algharb_school_contract_template(self.y1)["insurance_info"]["steps"], "1. Prévenir l'école")
        with self.assertRaises(UserError):
            S.algharb_school_insurance_save({"premium": -1})
        secretary = self.env["res.users"].create({
            "name": "Secr I", "login": "secr-ins", "group_ids": [(6, 0, [self.env.ref("algharb_school_ma.group_school_user").id])]})
        with self.assertRaises(AccessError):
            S.with_user(secretary).algharb_school_insurance_save({"insurer": "X"})
