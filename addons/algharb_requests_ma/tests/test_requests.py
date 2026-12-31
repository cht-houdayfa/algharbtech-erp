import base64
from datetime import timedelta

from odoo import fields
from odoo.exceptions import AccessError, UserError
from odoo.tests import TransactionCase, new_test_user, tagged


@tagged("post_install", "-at_install")
class TestRequests(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.company = cls.env.company
        cls.hr = new_test_user(cls.env, "hr-self", groups="hr.group_hr_manager")
        cls.boss_user = new_test_user(cls.env, "boss-self", groups="base.group_user")
        cls.stand_in = new_test_user(cls.env, "standin-self", groups="base.group_user")
        cls.director = new_test_user(cls.env, "director-self",
                                     groups="base.group_user,algharb_workflow_ma.group_director")
        Employee = cls.env["hr.employee"]
        cls.boss = Employee.create({"name": "Boss", "user_id": cls.boss_user.id})
        cls.employee = Employee.create({
            "name": "Amina Test", "parent_id": cls.boss.id, "mobile_phone": "0661 00 11 22",
            "ma_seniority_date": "2020-03-01", "identification_id": "AB12345"})
        link = cls.env["algharb.self"].with_user(cls.hr).algharb_hr_invite(cls.employee.id, "fr", "https://x.test")
        cls.invite = link
        cls.me = cls.employee.algharb_account_id
        cls.other = Employee.create({"name": "Other", "work_email": "other@x.test"})
        cls.env["algharb.self"].with_user(cls.hr).algharb_hr_invite(cls.other.id, "fr", "https://x.test")
        cls.env["algharb.self"].with_user(cls.hr).algharb_hr_employee_save(
            cls.employee.id, {"opening": 10, "opening_date": fields.Date.to_string(fields.Date.today())})
        # A Monday at least a month ahead.
        start = fields.Date.today() + timedelta(days=40)
        cls.monday = start - timedelta(days=start.weekday())
        holidays = cls.env["resource.calendar.leaves"].search([("resource_id", "=", False)])
        while holidays.filtered(lambda h: cls.monday <= h.date_from.date() <= cls.monday + timedelta(days=6)):
            cls.monday += timedelta(days=7)

    def api(self, user):
        return self.env["algharb.self"].with_user(user)

    def send(self, code="leave_annual", days=2, offset=0, user=None, **extra):
        start = self.monday + timedelta(days=offset)
        request_id = self.api(user or self.me).algharb_send({
            "code": code, "date_from": fields.Date.to_string(start),
            "date_to": fields.Date.to_string(start + timedelta(days=days - 1)), **extra})
        return self.env["algharb.request"].browse(request_id)

    def test_account(self):
        self.assertTrue(self.invite["url"].startswith("https://x.test/fr/invite?token="))
        self.assertEqual(self.invite["login"], "0661001122")
        self.assertTrue(self.me.share)
        self.assertEqual(self.me._algharb_frontend_area(), "me")
        info = self.api(self.me).algharb_info()
        self.assertEqual(info["employee"]["name"], "Amina Test")
        self.assertEqual(info["balance"]["balance"], 10)
        self.assertFalse(info["is_hr"])

    def test_chain_records_the_leave(self):
        request = self.send()
        self.assertEqual(request.days, 2)
        self.assertEqual(request.state, "pending")
        self.assertEqual([r["id"] for r in self.api(self.boss_user).algharb_inbox()], [request.id])
        with self.assertRaises(AccessError):
            self.api(self.me).algharb_decide(request.id, "approve")
        self.api(self.boss_user).algharb_decide(request.id, "approve")
        self.assertEqual(request.state, "pending")
        self.api(self.hr).algharb_decide(request.id, "approve")
        self.assertEqual(request.state, "approved")
        self.assertEqual(request.leave_id.state, "validate")
        self.assertEqual(self.employee._algharb_leave_balance()["balance"], 8)

    def test_manager_with_an_employee_account(self):
        self.api(self.hr).algharb_hr_employee_save(self.employee.id, {"manager_id": self.other.id})
        boss = self.other.algharb_account_id
        request = self.send()
        self.env.invalidate_all()  # as in a new web request: nothing already read for this user
        rows = self.api(boss).algharb_inbox()
        self.assertEqual([r["id"] for r in rows], [request.id])
        self.assertEqual(rows[0]["code"], "leave_annual")
        self.env.invalidate_all()
        self.assertTrue(self.api(boss).algharb_detail(request.id)["can_decide"])
        self.env.invalidate_all()
        self.api(boss).algharb_decide(request.id, "approve")
        self.assertEqual(request.step_ids.mapped("state"), ["done", "pending"])

    def test_balance_and_overlap(self):
        with self.assertRaises(UserError):
            self.send(days=20)
        self.send()
        with self.assertRaises(UserError):
            self.send()

    def test_refuse_return_and_cancel(self):
        request = self.send()
        with self.assertRaises(UserError):
            self.api(self.boss_user).algharb_decide(request.id, "reject", "")
        self.api(self.boss_user).algharb_decide(request.id, "return", "Autre semaine")
        self.assertEqual(request.state, "returned")
        self.api(self.me).algharb_send({"id": request.id, "date_from": fields.Date.to_string(self.monday),
                                        "date_to": fields.Date.to_string(self.monday)})
        self.assertEqual((request.state, request.days), ("pending", 1))
        self.api(self.me).algharb_cancel(request.id)
        self.assertEqual(request.state, "cancelled")
        self.assertEqual(request.log_ids.mapped("action"), ["send", "return", "send", "cancel"])

    def test_legal_leave_cannot_be_refused(self):
        with self.assertRaises(UserError):
            self.send("leave_special", days=4, event="surgery")
        request = self.send("leave_special", days=4, event="marriage")
        with self.assertRaises(UserError):
            self.api(self.boss_user).algharb_decide(request.id, "reject", "non")

    def test_sick_needs_a_certificate_above_four_days(self):
        with self.assertRaises(UserError):
            self.send("leave_sick", days=5)
        with self.assertRaises(UserError):
            self.send("leave_sick", days=5, file=base64.b64encode(b"<html>").decode())
        request = self.send("leave_sick", days=5, file=base64.b64encode(b"%PDF-1.4 x").decode(), file_name="c.pdf")
        self.assertEqual(request.attachment_name, "c.pdf")

    def test_substitute_when_absent(self):
        self.api(self.boss_user).algharb_substitute_add(
            self.stand_in.id, fields.Date.to_string(fields.Date.today()), fields.Date.to_string(fields.Date.today()))
        request = self.send()
        expected, _allowed = request._algharb_deciders(request._algharb_current_step())
        self.assertEqual(expected, self.stand_in)
        self.api(self.stand_in).algharb_decide(request.id, "approve")

    def test_nobody_approves_their_own_request(self):
        boss_request = self.api(self.boss_user).algharb_send({"code": "cert_work"})
        request = self.env["algharb.request"].browse(boss_request)
        expected = request._algharb_deciders(request._algharb_current_step())[0]
        self.assertNotIn(self.boss_user, expected)
        self.assertTrue(expected)

    def test_others_do_not_see_it(self):
        request = self.send()
        with self.assertRaises(AccessError):
            self.api(self.other.algharb_account_id).algharb_detail(request.id)
        self.assertFalse(self.api(self.other.algharb_account_id).algharb_inbox())

    def test_reminder_then_escalation(self):
        request = self.send()
        step = request._algharb_current_step()
        step.pending_since = fields.Datetime.now() - timedelta(hours=49)
        self.env["algharb.request"]._algharb_remind()
        self.assertTrue(step.reminded_at)
        self.assertFalse(step.escalated)
        step.pending_since = fields.Datetime.now() - timedelta(hours=97)
        self.env["algharb.request"]._algharb_remind()
        self.assertTrue(step.escalated)
        self.assertTrue(request._algharb_can_decide(self.hr))

    def test_chain_settings(self):
        types = self.api(self.hr).algharb_hr_types()
        annual = next(t for t in types["types"] if t["code"] == "leave_annual")
        self.api(self.hr).algharb_hr_type_save(annual["id"], [
            {"kind": "hr"}, {"kind": "director", "min_days": 3}])
        short = self.send(days=2)
        self.assertEqual(short.step_ids.mapped("state"), ["pending", "skipped"])
        long = self.send(days=4, offset=7)
        self.assertEqual(long.step_ids.mapped("state"), ["pending", "waiting"])
        with self.assertRaises(AccessError):
            self.api(self.boss_user).algharb_hr_type_save(annual["id"], [{"kind": "hr"}])

    def test_certificate(self):
        request_id = self.api(self.me).algharb_send({"code": "cert_work", "lang": "fr"})
        request = self.env["algharb.request"].browse(request_id)
        self.api(self.hr).algharb_decide(request.id, "approve")
        html = self.env["ir.actions.report"]._render_qweb_html(
            "algharb_requests_ma.action_report_certificate", request.ids, data={"lang": "en_US"})[0]
        self.assertIn(b"Amina Test", html)
        self.assertIn(b"AB12345", html)
        with self.assertRaises(UserError):
            self.api(self.me).algharb_send({"code": "cert_salary"})

    def test_leaving_closes_the_account(self):
        request = self.send()
        self.employee.active = False
        self.assertEqual(request.state, "cancelled")
        self.assertFalse(self.me.active)

    # ---------------------------------------------------------------- advances and loans

    def money(self, code, amount, months=1):
        request_id = self.api(self.me).algharb_send({"code": code, "amount": amount, "months": months})
        return self.env["algharb.request"].browse(request_id)

    def approve(self, request, *users):
        for user in users:
            self.api(user).algharb_decide(request.id, "approve")

    def test_advance_goes_to_payroll(self):
        self.employee.version_id.wage = 6000
        with self.assertRaises(UserError):  # more than a month's wage
            self.money("advance", 6001, 3)
        with self.assertRaises(UserError):  # more than the net pay in one month
            self.money("advance", 6000, 1)
        request = self.money("advance", 2000, 2)
        with self.assertRaises(UserError):  # one at a time
            self.money("advance", 100)
        self.approve(request, self.boss_user, self.hr)  # the director only above 3000
        self.assertEqual(request.state, "approved")
        advance = request.advance_id
        self.assertEqual((advance.kind, advance.amount, advance.installment), ("advance", 2000, 1000))
        self.assertEqual(advance.start_month, fields.Date.today().replace(day=1))
        info = self.api(self.me).algharb_info()
        self.assertEqual([a["remaining"] for a in info["advances"]], [2000])
        with self.assertRaises(UserError):
            self.money("advance", 100)

    def test_director_above_the_amount_and_company_limit(self):
        self.employee.version_id.wage = 6000
        with self.assertRaises(AccessError):
            self.api(self.me).algharb_hr_advance_limit(2)
        self.api(self.hr).algharb_hr_advance_limit(2)
        request = self.money("advance", 9000, 3)
        self.approve(request, self.boss_user, self.hr)
        self.assertEqual(request.state, "pending")
        self.assertFalse(request.advance_id)
        self.approve(request, self.director)
        self.assertEqual(request.advance_id.installment, 3000)

    def test_loan_takes_at_most_a_tenth(self):
        self.employee.version_id.wage = 6000
        with self.assertRaises(UserError):
            self.money("loan", 2000, 3)  # 666.67 a month, over 600
        request = self.money("loan", 2000, 4)
        self.approve(request, self.boss_user, self.hr)
        self.assertEqual(request.advance_id.installment, 500)
        self.assertEqual(request.advance_id.start_month,
                         fields.Date.add(fields.Date.today().replace(day=1), months=1))
        self.assertEqual(self.api(self.me).algharb_info()["limits"]["loan_monthly_max"], 100)

    def test_checked_again_when_approved(self):
        self.employee.version_id.wage = 6000
        request = self.money("loan", 2000, 4)
        self.approve(request, self.boss_user)
        self.env["algharb.salary.advance"].create({
            "employee_id": self.employee.id, "kind": "loan", "amount": 900, "installment": 300,
            "start_month": fields.Date.today()})
        with self.assertRaises(UserError):
            self.approve(request, self.hr)

    def test_no_wage_no_advance(self):
        self.employee.version_id.wage = 0
        with self.assertRaises(UserError):
            self.money("advance", 500)

    def test_hr_list_by_page(self):
        self.env["hr.employee"].create([{"name": f"Zed {i:03d}"} for i in range(60)])
        api = self.api(self.hr)
        found = api.algharb_hr_employees("Zed", page=2)
        self.assertEqual((found["total"], found["page"], len(found["rows"])), (60, 2, 10))
        self.assertEqual([r["name"] for r in api.algharb_hr_employees(account="invited", q="Amina")["rows"]],
                         ["Amina Test"])
        self.assertEqual(api.algharb_hr_employees(account="none", q="Amina")["total"], 0)
        self.assertEqual(api.algharb_hr_employees("Amina")["rows"][0]["balance"],
                         self.employee._algharb_leave_balance()["balance"])
        self.assertEqual([p["name"] for p in api.algharb_hr_people("Bos")], ["Boss"])
        with self.assertRaises(AccessError):
            self.api(self.me).algharb_hr_people("Bos")

    def test_hr_list_does_not_query_once_per_employee(self):
        self.env["hr.employee"].create([{"name": f"Zed {i:03d}"} for i in range(50)])

        def queries(limit):
            self.env.flush_all()
            self.env.invalidate_all()
            start = self.env.cr.sql_log_count
            self.api(self.hr).algharb_hr_employees("Zed", limit=limit)
            return self.env.cr.sql_log_count - start

        queries(5)
        self.assertLessEqual(queries(50), queries(5) + 5)

    # ---------------------------------------------------------------- expense claims

    def claim(self, *lines, **extra):
        receipt = base64.b64encode(b"%PDF-1.4 receipt").decode()
        day = fields.Date.to_string(fields.Date.today())
        vals = {"code": "expense", "lines": [
            {"date": day, "category": "transport", "amount": amount, "file": receipt, "file_name": "r.pdf"}
            for amount in lines], **extra}
        return self.env["algharb.request"].browse(self.api(self.me).algharb_send(vals))

    def test_expense_paid_with_the_payslip(self):
        self.employee.version_id.wage = 6000
        today = fields.Date.today()
        period = {"date_from": today.replace(day=1), "date_to": fields.Date.end_of(today, "month")}
        slip = self.env["algharb.payslip"].create({"employee_id": self.employee.id, **period})
        net, gross, cnss = slip.net_paid, slip.gross, slip.cnss_employee
        request = self.claim(120, 80.5)
        self.assertEqual(request.amount, 200.5)
        accountant = new_test_user(self.env, "acc-self", groups="account.group_account_manager")
        self.approve(request, self.boss_user)
        self.assertEqual(slip.expense_total, 0)
        self.approve(request, accountant)
        self.assertEqual(request.state, "approved")
        self.assertEqual(request.claim_id.payslip_id, slip)
        self.assertAlmostEqual(slip.net_paid, net + 200.5)
        self.assertEqual((slip.gross, slip.cnss_employee), (gross, cnss))  # not wages
        detail = self.api(self.me).algharb_detail(request.id)
        self.assertEqual(len(detail["lines"]), 2)
        self.assertEqual(detail["reimbursement"]["paid"], False)
        slip.action_validate()
        self.assertTrue(self.api(self.me).algharb_detail(request.id)["reimbursement"]["paid"])
        with self.assertRaises(UserError):
            request.claim_id.unlink()

    def test_expense_waits_for_the_next_payslip(self):
        self.employee.version_id.wage = 6000
        request = self.claim(300)
        accountant = new_test_user(self.env, "acc-self", groups="account.group_account_manager")
        self.approve(request, self.boss_user, accountant)
        self.assertFalse(request.claim_id.payslip_id)
        today = fields.Date.today()
        slip = self.env["algharb.payslip"].create({
            "employee_id": self.employee.id, "date_from": today.replace(day=1),
            "date_to": fields.Date.end_of(today, "month")})
        self.assertEqual(slip.expense_total, 300)
        slip.unlink()
        self.assertFalse(request.claim_id.payslip_id)

    def test_expense_needs_receipts_and_keeps_them(self):
        day = fields.Date.to_string(fields.Date.today())
        with self.assertRaises(UserError):
            self.api(self.me).algharb_send({"code": "expense", "lines": [
                {"date": day, "category": "meals", "amount": 50}]})
        with self.assertRaises(UserError):
            self.api(self.me).algharb_send({"code": "expense", "lines": []})
        request = self.claim(100, 40)
        self.api(self.boss_user).algharb_decide(request.id, "return", "check")
        first = request.expense_ids[0]
        self.api(self.me).algharb_send({"id": request.id, "lines": [
            {"id": first.id, "date": day, "category": "meals", "amount": 90}]})
        self.assertEqual(request.expense_ids, first)
        self.assertTrue(first.attachment)
        self.assertEqual(request.amount, 90)

    # ---------------------------------------------------------------- overtime

    def overtime(self, day, hour_from="17:30", hour_to="20:00", **extra):
        request_id = self.api(self.me).algharb_send({
            "code": "overtime", "date_from": fields.Date.to_string(day), "hour_from": hour_from,
            "hour_to": hour_to, **extra})
        return self.env["algharb.request"].browse(request_id)

    def test_overtime_paid_with_the_payslip(self):
        self.employee.version_id.wage = 6000
        day = self.monday - timedelta(days=42)
        slip = self.env["algharb.payslip"].create({
            "employee_id": self.employee.id, "date_from": day.replace(day=1),
            "date_to": fields.Date.end_of(day, "month"), "overtime_hours_25": 1})
        before = slip.overtime_amount
        request = self.overtime(day)
        self.assertEqual(request.hours, 2.5)
        with self.assertRaises(UserError):  # overlapping hours
            self.overtime(day, "19:00", "21:00")
        self.approve(request, self.boss_user)
        self.assertEqual(slip.overtime_amount, before)
        self.approve(request, self.hr)
        self.assertEqual(slip.overtime_entry_ids.hours_25, 2.5)
        self.assertAlmostEqual(slip.overtime_amount, before * 3.5, delta=0.05)
        detail = self.api(self.me).algharb_detail(request.id)
        self.assertEqual(detail["overtime"]["split"], {"25": 2.5, "50": 0.0, "100": 0.0})
        self.assertFalse(detail["overtime"]["removed"])
        slip.algharb_overtime_remove(request.overtime_id.id)
        self.assertEqual(slip.overtime_amount, before)
        self.assertTrue(self.api(self.me).algharb_detail(request.id)["overtime"]["removed"])

    def test_overtime_on_the_rest_day(self):
        self.employee.version_id.wage = 6000
        sunday = self.monday - timedelta(days=43)
        request = self.overtime(sunday, "20:00", "23:00")
        self.approve(request, self.boss_user, self.hr)
        entry = request.overtime_id
        self.assertEqual((entry.hours_25, entry.hours_50, entry.hours_100), (0, 1, 2))
        self.assertFalse(entry.payslip_id)

    def test_overtime_shows_the_clock_records(self):
        if "algharb.attendance" not in self.env:
            self.skipTest("attendance is not installed")
        day = self.monday - timedelta(days=42)
        for hour in (8, 19):
            self.env["algharb.attendance.punch"].create({
                "company_id": self.company.id, "employee_id": self.employee.id,
                "at": fields.Datetime.to_datetime(f"{day} {hour:02d}:00:00"), "origin": "device"})
        request = self.overtime(day)
        row = self.api(self.boss_user).algharb_inbox()[0]
        self.assertEqual(row["id"], request.id)
        self.assertTrue(row["clocked"]["first_in"] and row["clocked"]["last_out"])

    def test_overtime_limits(self):
        day = self.monday - timedelta(days=42)
        for bad in (("06:00", "19:00"), ("10:00", "10:00"), ("25:00", "26:00")):
            with self.assertRaises(UserError):
                self.overtime(day, *bad)
        with self.assertRaises(UserError):
            self.overtime(day - timedelta(days=90))
