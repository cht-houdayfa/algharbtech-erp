from odoo.exceptions import AccessError, UserError
from odoo.tests import TransactionCase, new_test_user, tagged


@tagged("post_install", "-at_install")
class TestSchoolStaff(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.director = new_test_user(cls.env, "staff_director", "algharb_school_ma.group_school_manager")
        cls.secretary = new_test_user(cls.env, "staff_secretary", "algharb_school_ma.group_school_user")
        cls.Student = cls.env["algharb.student"]
        cls.Slip = cls.env["algharb.payslip"]

    def _hire(self, name, **vals):
        return self.Slip.with_user(self.director).algharb_employee_file_save({"name": name, **vals})

    def test_director_keeps_files_secretary_sees_names(self):
        row = self._hire("Hamid Alaoui", job="Chauffeur", phone="0661 00 00 01", cin="AB1234", cnss="123456789",
                         wage="4500", hire_date="2026-09-01", rib="1" * 24, marital="married", children="2",
                         license_expiry="2020-01-01")
        self.assertEqual((row["wage"], row["children"], row["license_state"]), (4500.0, 2, "expired"))
        names = self.Student.with_user(self.secretary).algharb_school_staff()
        mine = next(e for e in names if e["id"] == row["id"])
        self.assertEqual(set(mine), {"id", "name", "job", "phone"})
        with self.assertRaises(AccessError):
            self.Slip.with_user(self.secretary).algharb_employee_file(row["id"])
        with self.assertRaises(AccessError):
            self.Slip.with_user(self.secretary).algharb_payroll_employees()

    def test_bus_picks_employees_and_crew_follows(self):
        driver = self._hire("Said Driver", phone="0661000002")
        other = self._hire("Ali Driver", phone="0661000003")
        school = self.Student.with_user(self.secretary)
        bus = school.algharb_school_bus_save({"name": "Bus HR", "seats": 20, "driver_id": driver["id"]})
        self.assertEqual((bus["driver"], bus["driver_phone"], bus["driver_id"]), ("Said Driver", "0661000002", driver["id"]))
        Crew = self.env["algharb.school.crew"].with_context(active_test=False)
        member = Crew.search([("employee_id", "=", driver["id"])])
        self.assertEqual((member.bus_id.id, member.active), (bus["id"], True))
        self.Slip.with_user(self.director).algharb_employee_file_save({"id": driver["id"], "phone": "0661000009"})
        self.assertEqual(self.env["algharb.school.bus"].browse(bus["id"]).driver_phone, "0661000009")
        self.assertEqual(member.phone, "0661000009")
        with self.assertRaises(UserError):
            school.algharb_school_bus_save({"name": "Bus HR2", "seats": 20, "driver_id": driver["id"]})
        bus = school.algharb_school_bus_save({"id": bus["id"], "name": "Bus HR", "seats": 20, "driver_id": other["id"]})
        self.assertEqual(bus["driver"], "Ali Driver")
        self.assertFalse(member.active)

    def test_typed_names_and_teachers_become_employees(self):
        bus = self.env["algharb.school.bus"].create({"name": "Old bus", "driver": "Old Hamid", "driver_phone": "0661000004"})
        teacher = self.env["algharb.school.teacher"].create({"name": "Nadia New", "phone": "0661000005"})
        self.assertEqual(teacher.employee_id.name, "Nadia New")
        self.env["hr.employee"]._algharb_link_school_staff()
        self.assertEqual(bus.driver_id.name, "Old Hamid")
        self.assertEqual(bus.driver_id.mobile_phone, "0661000004")
        links = self.Student.with_user(self.secretary).algharb_school_employee_links(teacher.employee_id.id)
        self.assertEqual(links["teacher_id"], teacher.id)

    def test_crew_added_by_hand_gets_an_employee(self):
        bus = self.env["algharb.school.bus"].create({"name": "Bus M"})
        member = self.env["algharb.school.crew"].create(
            {"name": "Karim Manual", "phone": "0661000006", "bus_id": bus.id, "role": "driver"})
        self.assertEqual(member.employee_id.name, "Karim Manual")
        self.assertEqual((bus.driver_id, bus.driver), (member.employee_id, "Karim Manual"))
