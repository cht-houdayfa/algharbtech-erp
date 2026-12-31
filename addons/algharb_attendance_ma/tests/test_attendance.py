import base64
import datetime

from odoo import fields
from odoo.exceptions import AccessError, UserError
from odoo.tests import HttpCase, TransactionCase, new_test_user, tagged

PHONE = "a-phone-identifier-0001"


class AttendanceCase(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env["ir.config_parameter"].sudo().set_param("algharb_saas.state", False)
        cls.boss = new_test_user(cls.env, login="att_boss", groups="algharb_attendance_ma.group_attendance_manager")
        cls.employee = cls.env["hr.employee"].create({"name": "Sara Alami", "mobile_phone": "0661 23 45 67"})
        cls.api = cls.env["algharb.attendance"].with_user(cls.boss)
        cls.api.algharb_schedule_save({"name": "Office", "start": 8.5, "end": 17.5, "break": 60, "grace": 10,
                                       "days": [0, 1, 2, 3, 4, 5, 6], "default": True})
        now = cls.env["algharb.attendance.tools"]._algharb_now_local()
        cls.yesterday = (now - datetime.timedelta(days=1)).date()

    def _file(self, *lines):
        text = "AC-No.;Time;State\n" + "".join(f"{line}\n" for line in lines)
        return base64.b64encode(text.encode()).decode()


class TestAttendance(AttendanceCase):
    def test_import_then_give_the_unknown_number(self):
        day = self.yesterday.strftime("%d/%m/%Y")
        content = self._file(f"0007;{day} 08:55;C/In", f"0007;{day} 17:30;C/Out")
        preview = self.api.algharb_import(content, "device.csv")
        self.assertEqual((preview["count"], preview["unknown"]), (2, ["7"]))
        self.assertFalse(self.env["algharb.attendance.punch"].search_count([]))
        done = self.api.algharb_import(content, "device.csv", True)
        self.assertEqual((done["added"], done["duplicates"]), (2, 0))
        again = self.api.algharb_import(content, "device.csv", True)
        self.assertEqual((again["added"], again["duplicates"]), (0, 2))
        self.assertEqual(self.api.algharb_assign("7", self.employee.id), 2)
        row = self.api.algharb_day(self.yesterday.isoformat())["rows"][0]
        self.assertEqual((row["status"], row["first_in"], row["late"]), ("present", "08:55", 25))

    def test_records_cannot_be_rewritten_or_deleted(self):
        self.api.algharb_correct(self.employee.id, self.yesterday.isoformat(), "08:30", "in", "forgot")
        punch = self.env["algharb.attendance.punch"].search([("employee_id", "=", self.employee.id)])
        with self.assertRaises(UserError):
            punch.write({"at": fields.Datetime.now()})
        with self.assertRaises(UserError):
            punch.unlink()
        self.api.algharb_cancel_punch(punch.id, "wrong person")
        self.assertTrue(punch.voided)
        self.assertEqual(self.env["algharb.attendance.correction"].search_count([("state", "=", "approved")]), 2)

    def test_only_managers(self):
        other = new_test_user(self.env, login="att_other", groups="base.group_user")
        with self.assertRaises(AccessError):
            self.env["algharb.attendance"].with_user(other).algharb_day()

    def test_subscription_options(self):
        params = self.env["ir.config_parameter"].sudo()
        params.set_param("algharb_saas.state", "active")
        params.set_param("algharb_saas.addons", "att_mobile")
        self.assertEqual(self.api.algharb_day()["features"], {"devices": False, "mobile": True})
        with self.assertRaises(UserError):
            self.api.algharb_import(self._file(), "a.csv")


class TestPhoneClock(AttendanceCase):
    def setUp(self):
        super().setUp()
        self.api.algharb_site_save({"name": "Head office", "latitude": 33.5950, "longitude": -7.6280, "radius": 100})
        self.invite = self.api.algharb_mobile_invite(self.employee.id, "fr", "https://erp.example.com")
        self.user = self.env["res.users"].search([("login", "=", "0661234567")])
        self.clock = self.env["algharb.attendance.clock"].with_user(self.user)

    def _punch(self, lat=33.5951, phone=PHONE, accuracy=15):
        return self.clock.algharb_punch(phone, lat, -7.6280, accuracy)

    def test_the_account_only_reaches_its_clock_page(self):
        self.assertIn("/fr/invite?token=", self.invite["url"])
        self.assertTrue(self.user._is_portal())
        self.assertEqual(self.user._algharb_frontend_area(), "clock")
        with self.assertRaises(AccessError):
            self.env["algharb.attendance"].with_user(self.user).algharb_day()

    def test_consent_place_and_phone(self):
        self.assertEqual(self._punch()["error"], "consent")
        self.clock.algharb_consent()
        self.assertEqual(self._punch(lat=33.6100)["error"], "outside")
        self.assertEqual(self._punch(accuracy=900)["error"], "accuracy")
        done = self._punch()
        self.assertEqual((done["ok"], done["direction"]), (True, "in"))
        self.assertEqual(self._punch()["error"], "again")
        self.assertEqual(self._punch(phone="another-phone-0000002")["error"], "other_phone")
        self.api.algharb_mobile_reset_phone(self.employee.id)
        self.assertEqual(self._punch(phone="another-phone-0000002")["error"], "again")
        punch = self.env["algharb.attendance.punch"].search([("employee_id", "=", self.employee.id)])
        self.assertEqual((punch.origin, punch.site_id.name), ("phone", "Head office"))
        self.assertLess(punch.distance, 20)

    def test_a_request_waits_for_the_manager(self):
        self.clock.algharb_request(self.yesterday.isoformat(), "08:30", "in", "phone was flat")
        self.assertFalse(self.env["algharb.attendance.punch"].search_count([("employee_id", "=", self.employee.id)]))
        row = self.api.algharb_corrections()["rows"][0]
        self.api.algharb_correction_decide(row["id"], True)
        self.assertEqual(self.env["algharb.attendance.punch"].search([("employee_id", "=", self.employee.id)]).origin,
                         "correction")

    def test_old_positions_are_forgotten(self):
        self.clock.algharb_consent()
        self._punch()
        punch = self.env["algharb.attendance.punch"].search([("employee_id", "=", self.employee.id)])
        self.env.cr.execute("UPDATE algharb_attendance_punch SET at = at - interval '400 days' WHERE id = %s", [punch.id])
        punch.invalidate_recordset()
        self.env["algharb.attendance.punch"]._cron_purge_positions()
        self.assertEqual((punch.accuracy, punch.distance), (0, 0))

    def test_leaving_closes_the_account(self):
        self.employee.active = False
        self.assertFalse(self.user.active)


@tagged("post_install", "-at_install")
class TestDeviceAddress(HttpCase):
    def test_readings_need_the_secret_and_are_recorded_once(self):
        boss = new_test_user(self.env, login="att_boss2", groups="algharb_attendance_ma.group_attendance_manager")
        token = self.env["algharb.attendance"].with_user(boss).algharb_source_add("Gate")["token"]
        now = self.env["algharb.attendance.tools"]._algharb_now_local() - datetime.timedelta(hours=1)
        body = {"punches": [{"code": "12", "at": now.strftime("%Y-%m-%d %H:%M:%S"), "direction": "in"}, {"code": "x"}]}

        def send(secret):
            return self.url_open("/algharb/attendance/punches", json=body, headers={"Authorization": f"Bearer {secret}"})
        self.assertEqual(send("1.wrong").status_code, 401)
        self.assertEqual(send(token).json(), {"added": 1, "duplicates": 0, "rejected": 1})
        self.assertEqual(send(token).json(), {"added": 0, "duplicates": 1, "rejected": 1})


class TestManyEmployees(AttendanceCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.team = cls.env["hr.employee"].create([{"name": f"Zed {i:03d}"} for i in range(60)])

    def _rows(self, **filters):
        return self.api.algharb_employees(filters)

    def test_pages_search_and_filters(self):
        first = self._rows(q="Zed")
        self.assertEqual((first["total"], len(first["rows"]), first["rows"][0]["name"]), (60, 50, "Zed 000"))
        last = self.api.algharb_employees({"q": "Zed"}, 9)
        self.assertEqual((last["page"], len(last["rows"])), (2, 10))
        self.api.algharb_assign("4455", self.team[3].id)
        self.assertEqual([r["name"] for r in self._rows(q="4455")["rows"]], ["Zed 003"])
        self.assertEqual(self._rows(q="Zed", no_code=True)["total"], 59)
        self.api.algharb_bulk_department(self.team[:5].ids, name="Transport")
        department = self.team[0].department_id
        self.assertEqual(self._rows(department_id=department.id)["total"], 5)
        self.assertEqual(len(self.api.algharb_employee_ids({"q": "Zed"})), 60)

    def test_the_page_does_not_query_once_per_employee(self):
        def queries(limit):
            self.env.flush_all()
            self.env.invalidate_all()
            start = self.env.cr.sql_log_count
            self.api.algharb_employees({"q": "Zed"}, 1, limit)
            return self.env.cr.sql_log_count - start

        queries(5)  # fills the caches that do not depend on the employees
        self.assertLessEqual(queries(50), queries(5) + 2)

    def test_hours_for_a_group(self):
        self.api.algharb_schedule_save({"name": "Night", "start": 20, "end": 4, "days": [0]})
        night = self.env["algharb.attendance.schedule"].search([("name", "=", "Night")])
        self.assertEqual(self.api.algharb_bulk_schedule(self.team[:10].ids, night.id), 10)
        self.assertEqual(self._rows(schedule=night.id)["total"], 10)
        self.api.algharb_bulk_schedule(self.team[:10].ids, False)
        self.assertEqual(self._rows(schedule=night.id)["total"], 0)

    def test_phone_for_a_group(self):
        self.team[0].mobile_phone = "0662000001"
        self.team[1].work_email = "zed1@example.com"
        made = self.api.algharb_bulk_mobile_invite(self.team[:3].ids, "fr", "https://x.example")
        self.assertEqual([m["login"] for m in made["invited"]], ["0662000001", "zed1@example.com"])
        self.assertEqual([s["name"] for s in made["skipped"]], ["Zed 002"])
        self.assertEqual(self._rows(phone="on")["total"], 2)
        self.assertEqual(self.api.algharb_bulk_mobile_disable(self.team[:3].ids), 2)
        self.assertEqual(self._rows(phone="on")["total"], 0)

    def test_numbers_from_a_file(self):
        template = self.api.algharb_codes_template({"q": "Zed"})
        from openpyxl import load_workbook
        import io
        book = load_workbook(io.BytesIO(base64.b64decode(template["content"])))
        sheet = book.active
        self.assertEqual(sheet.max_row, 61)
        sheet.cell(2, 4).value, sheet.cell(3, 4).value = "0101", "102"
        out = io.BytesIO()
        book.save(out)
        content = base64.b64encode(out.getvalue()).decode()
        day = self.yesterday.strftime("%d/%m/%Y")
        self.api.algharb_import(self._file(f"101;{day} 08:30;C/In"), "device.csv", True)
        preview = self.api.algharb_codes_import(content, "badges.xlsx")
        self.assertEqual((preview["change_count"], preview["error_count"]), (2, 0))
        self.assertFalse(self.env["algharb.attendance.badge"].search([("employee_id", "in", self.team.ids)]))
        self.api.algharb_codes_import(content, "badges.xlsx", True)
        self.assertEqual(self._rows(q="Zed")["rows"][0]["codes"], ["101"])
        punch = self.env["algharb.attendance.punch"].search([("code", "=", "101")])
        self.assertEqual(punch.employee_id, self.team[0])

    def test_only_managers(self):
        other = new_test_user(self.env, login="att_other2", groups="base.group_user")
        api = self.env["algharb.attendance"].with_user(other)
        for call in (lambda: api.algharb_employee_ids(), lambda: api.algharb_bulk_schedule(self.team.ids),
                     lambda: api.algharb_codes_template()):
            with self.assertRaises(AccessError):
                call()
