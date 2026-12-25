from freezegun import freeze_time

from odoo.exceptions import AccessError, UserError
from odoo.tests import TransactionCase, new_test_user, tagged

MONTH = "2095-10"  # Mondays: 3, 10, 17, 24, 31; Tuesdays: 4, 11, 18, 25


@tagged("post_install", "-at_install")
@freeze_time("2095-10-31 12:00:00")
class TestTeacherHours(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.director = new_test_user(cls.env, "hours_director", "algharb_school_ma.group_school_manager")
        cls.secretary = new_test_user(cls.env, "hours_secretary", "algharb_school_ma.group_school_user")
        S = cls.S = cls.env["algharb.student"].with_user(cls.director)
        cls.year = S.algharb_school_year_save({"name": "H-year", "date_start": "2095-09-01", "date_end": "2096-06-30"})
        level = S.algharb_school_level_save({"name": "CE2-H", "cycle": "primary", "tuition": 1500})
        c1 = S.algharb_school_class_save({"name": "CE2-H1", "year_id": cls.year["id"], "level_id": level["id"]})
        c2 = S.algharb_school_class_save({"name": "CE2-H2", "year_id": cls.year["id"], "level_id": level["id"]})
        maths = S.algharb_school_subject_save({"name": "Maths", "level_id": level["id"], "coefficient": 3})
        cls.karim = S.algharb_school_teacher_save({"name": "Karim H", "email": "karim.h@school.example"})
        cls.nadia = S.algharb_school_teacher_save({"name": "Nadia H", "email": "nadia.h@school.example"})
        for c, t in ((c1, cls.karim), (c2, cls.nadia)):
            S.algharb_school_assignment_save({"class_id": c["id"], "subject_id": maths["id"], "teacher_id": t["id"]})
        slot = lambda c, wd, a, b: S.algharb_school_slot_save(  # noqa: E731
            {"class_id": c["id"], "subject_id": maths["id"], "weekday": wd, "start": a, "end": b})
        slot(c1, "0", "08:30", "10:30")   # Karim, Monday, 2 h
        slot(c1, "1", "10:30", "12:00")   # Karim, Tuesday, 1.5 h
        cls.wed = slot(c2, "2", "14:00", "15:00")  # Nadia, Wednesday, 1 h
        cls.env["algharb.school.calendar"].create(
            {"name": "Closed", "kind": "closure", "date_from": "2095-10-10", "date_to": "2095-10-10"})
        S.algharb_school_absence_save({"teacher_id": cls.karim["id"], "date_from": "2095-10-17", "reason": "sick"})
        away = S.algharb_school_absence_save({"teacher_id": cls.nadia["id"], "date_from": "2095-10-19", "reason": "sick"})
        S.algharb_school_cover_set(away["absence"]["id"], cls.wed["id"], "2095-10-19", "covered", cls.karim["id"])

    def _pay(self, mode="fees", rate="100"):
        return self.S.algharb_school_teacher_pay_save(self.karim["id"], mode, rate)

    def _statement(self):
        return self.S.algharb_school_hours_detail(self.karim["id"], MONTH)

    def test_hours_come_from_the_timetable(self):
        self.assertEqual(self._pay(), {"mode": "fees", "rate": 100.0})
        d = self._statement()
        # 5 Mondays and 4 Tuesdays = 16 h, minus the closed Monday, minus Karim's absence, plus the lesson he covered.
        self.assertEqual((d["hours"], d["amount"], d["state"]), (13.0, 1300.0, "draft"))
        kinds = {(line["date"], line["kind"]): line["counted"] for line in d["lines"]}
        self.assertNotIn(("2095-10-10", "lesson"), kinds)
        self.assertEqual(kinds[("2095-10-17", "missed")], False)
        self.assertEqual(kinds[("2095-10-19", "cover")], True)

    def test_director_corrects_and_corrections_stay(self):
        self._pay()
        d = self._statement()
        first = next(line for line in d["lines"] if line["counted"])  # Monday 3, 2 h
        self.S.algharb_school_hours_line(d["id"], first["id"], False)
        d = self.S.algharb_school_hours_extra(d["id"], "2095-10-20", "1.5", "Support session")
        self.assertEqual((d["hours"], d["amount"]), (12.5, 1250.0))
        self.assertEqual(self._statement()["hours"], 12.5)  # opening it again keeps the corrections
        extra = next(line for line in d["lines"] if line["kind"] == "extra")
        self.assertEqual(self.S.algharb_school_hours_line_delete(d["id"], extra["id"])["hours"], 11.0)
        with self.assertRaises(UserError):
            self.S.algharb_school_hours_extra(d["id"], "2095-11-02", "1", "")  # another month
        with self.assertRaises(UserError):
            self.S.algharb_school_hours_extra(d["id"], "2095-10-20", "13", "")

    def test_only_lessons_already_given(self):
        self._pay()
        with freeze_time("2095-10-05 12:00:00"):
            self.assertEqual(self._statement()["hours"], 3.5)  # Monday 3 and Tuesday 4
        with self.assertRaises(UserError):
            self.S.algharb_school_hours_detail(self.karim["id"], "2095-11")

    def test_outside_teacher_fee_statement_with_withholding(self):
        self._pay()
        d = self._statement()
        self.assertIsNone(d["ir_rate"])
        with self.assertRaises(UserError):  # the school has not set its withholding rate
            self.S.algharb_school_hours_approve(d["id"])
        self.S.algharb_school_hours_rate_save("20")
        d = self.S.algharb_school_hours_approve(d["id"])
        self.assertEqual((d["state"], d["ir_rate"], d["ir_amount"], d["net"], d["payslip_id"]),
                         ("approved", 20.0, 260.0, 1040.0, False))
        # Approved figures no longer move, whatever changes afterwards.
        self.S.algharb_school_hours_rate_save("30")
        self._pay("fees", "200")
        d = self._statement()
        self.assertEqual((d["amount"], d["net"]), (1300.0, 1040.0))
        with self.assertRaises(UserError):
            self.S.algharb_school_hours_extra(d["id"], "2095-10-20", "1", "")
        html = self.env["ir.actions.report"]._render_qweb_html(
            "algharb_school_hr_ma.action_report_teacher_fees", [d["id"]])[0].decode()
        self.assertIn("Karim H", html)
        d = self.S.algharb_school_hours_reopen(d["id"])
        self.assertEqual((d["state"], d["amount"]), ("draft", 2600.0))

    def test_employee_hours_go_to_the_payslip(self):
        self._pay("hourly")
        d = self.S.algharb_school_hours_approve(self._statement()["id"])
        slip = self.env["algharb.payslip"].browse(d["payslip_id"])
        self.assertEqual((slip.base_salary, slip.state, str(slip.date_from)), (1300.0, "draft", "2095-10-01"))
        self.assertEqual(slip.cnss_days, 8)  # days taught, for the director to check
        self.assertEqual(d["ir_amount"], 0.0)  # taxed on the payslip
        d = self.S.algharb_school_hours_reopen(d["id"])
        with self.assertRaises(UserError):  # the payslip waits for the hours
            slip.action_validate()
        self.S.algharb_school_hours_extra(d["id"], "2095-10-20", "1", "")
        self.assertEqual(self.S.algharb_school_hours_approve(d["id"])["payslip_id"], slip.id)
        self.assertEqual(slip.base_salary, 1400.0)
        slip.action_validate()
        with self.assertRaises(UserError):  # paid: the hours stay
            self.S.algharb_school_hours_reopen(d["id"])

    def test_month_list_and_who_may_see_pay(self):
        self._pay()
        rows = self.S.algharb_school_hours(MONTH)["rows"]
        self.assertEqual([(r["name"], r["hours"], r["amount"]) for r in rows], [("Karim H", 13.0, 1300.0)])
        office = self.env["algharb.student"].with_user(self.secretary)
        self.assertEqual((self.S.algharb_school_teacher_pay_enabled(), office.algharb_school_teacher_pay_enabled()), (True, False))
        for call in (lambda: office.algharb_school_hours(MONTH), lambda: office.algharb_school_teacher_pay(self.karim["id"]),
                     lambda: office.algharb_school_hours_detail(self.karim["id"], MONTH)):
            with self.assertRaises(AccessError):
                call()
        teacher = office.env["algharb.school.teacher"].browse(self.karim["id"])
        with self.assertRaises(AccessError):
            teacher.read(["hourly_rate"])
        with self.assertRaises(AccessError):
            office.env["algharb.school.hours"].search([])
        with self.assertRaises(UserError):
            self._pay("hourly", "0")
