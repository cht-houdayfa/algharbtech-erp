from odoo import api, fields, models
from odoo.exceptions import UserError

from odoo.addons.algharb_school_ma.models.crew import phone_login

SYNC = "algharb_staff_sync"


def _same(value):
    return " ".join((value or "").split()).casefold()


class HrEmployee(models.Model):
    _inherit = "hr.employee"

    def _algharb_phone(self):
        self.ensure_one()
        emp = self.sudo()
        return emp.mobile_phone or emp.work_phone or ""

    @api.model
    def _algharb_find_or_create(self, company, name, phone="", email="", job=""):
        """The company's employee with this mobile number, email or full name, else a new one."""
        Employee = self.sudo().with_context(active_test=False)
        staff = Employee.search([("company_id", "=", company.id)])
        mobile, mail = phone_login(phone) if phone else None, (email or "").strip().lower()
        found = (staff.filtered(lambda e: mobile and phone_login(e._algharb_phone()) == mobile)[:1]
                 or staff.filtered(lambda e: mail and (e.work_email or "").lower() == mail)[:1]
                 or staff.filtered(lambda e: _same(e.name) == _same(name))[:1])
        if found:
            if phone and not found._algharb_phone():
                found.with_context(**{SYNC: True}).write({"mobile_phone": phone})
            return found
        return Employee.create({"name": name.strip(), "company_id": company.id, "mobile_phone": phone or False,
                                "work_email": mail or False, "job_title": job or False})

    @api.model
    def _algharb_link_school_staff(self):
        """Links the buses' typed names, the teachers and the crew accounts to employees (run at install)."""
        # Job titles are written in the school's language, not the installer's.
        admin = self.sudo().env.ref("base.user_admin")
        env = self.sudo().with_context(lang=self.env.company.partner_id.lang or admin.lang).env
        Bus = env["algharb.school.bus"].with_context(active_test=False)
        Crew = env["algharb.school.crew"].with_context(active_test=False)
        jobs = {"driver": env._("Bus driver"), "attendant": env._("Bus attendant")}
        for member in Crew.search([("employee_id", "=", False)]):
            member.employee_id = env["hr.employee"]._algharb_find_or_create(
                member.company_id, member.name, member.phone, member.email, jobs[member.role])
        for bus in Bus.search([]):
            for role in ("driver", "attendant"):
                if bus[f"{role}_id"] or not (bus[role] or "").strip():
                    continue
                phone = bus.driver_phone if role == "driver" else ""
                bus[f"{role}_id"] = env["hr.employee"]._algharb_find_or_create(bus.company_id, bus[role], phone, job=jobs[role])
        for teacher in env["algharb.school.teacher"].with_context(active_test=False).search([("employee_id", "=", False)]):
            teacher._algharb_link_employee()

    def write(self, vals):
        result = super().write(vals)
        if not self.env.context.get(SYNC) and {"name", "mobile_phone", "work_phone", "work_email", "active"} & set(vals):
            self._algharb_push_to_school(vals)
        return result

    def _algharb_push_to_school(self, vals):
        """The bus, the teacher and the crew account show what the employee's file says."""
        env = self.sudo().with_context(**{SYNC: True}).env
        Bus = env["algharb.school.bus"].with_context(active_test=False)
        Crew = env["algharb.school.crew"].with_context(active_test=False)
        Teacher = env["algharb.school.teacher"].with_context(active_test=False)
        for employee in self:
            phone = employee._algharb_phone()
            Bus.search([("driver_id", "=", employee.id)]).write({"driver": employee.name, "driver_phone": phone})
            Bus.search([("attendant_id", "=", employee.id)]).write({"attendant": employee.name})
            crew = Crew.search([("employee_id", "=", employee.id)])
            if crew:
                crew.write({"name": employee.name, "phone": phone})
                crew.user_id.write({"name": employee.name})
                if "active" in vals and not employee.active:
                    crew.write({"active": False})
            teachers = Teacher.search([("employee_id", "=", employee.id)])
            if teachers:
                data = {"name": employee.name}
                if {"mobile_phone", "work_phone"} & set(vals):
                    data["phone"] = phone or False
                if "work_email" in vals:
                    data["email"] = employee.sudo().work_email or False
                teachers.write(data)


class AlgharbSchoolBus(models.Model):
    _inherit = "algharb.school.bus"

    driver_id = fields.Many2one("hr.employee", string="Driver (Employee)", ondelete="set null", index=True,
                                check_company=True, groups="algharb_school_ma.group_school_user")
    attendant_id = fields.Many2one("hr.employee", string="Attendant (Employee)", ondelete="set null", index=True,
                                   check_company=True, groups="algharb_school_ma.group_school_user")

    def _algharb_assign(self, role, employee):
        """Puts the employee (or nobody) on the bus; their crew account follows them, the previous one stops."""
        self.ensure_one()
        bus = self.sudo()
        previous = bus[f"{role}_id"]
        if employee:
            other = bus.search([("id", "!=", bus.id), "|", ("driver_id", "=", employee.id),
                                ("attendant_id", "=", employee.id)], limit=1)
            if other:
                raise UserError(self.env._("%(name)s is already on %(bus)s: take them off that bus first.",
                                           name=employee.name, bus=other.name))
        bus.write({f"{role}_id": employee.id, role: employee.name or False,
                   **({"driver_phone": employee._algharb_phone() if employee else False} if role == "driver" else {})})
        Crew = bus.env["algharb.school.crew"].with_context(active_test=False)
        if previous and previous != employee:
            Crew.search([("employee_id", "=", previous.id), ("bus_id", "=", bus.id), ("role", "=", role)]).active = False
        if not employee:
            return
        member = Crew.search([("employee_id", "=", employee.id)], limit=1)
        data = {"name": employee.name, "phone": employee._algharb_phone(), "bus_id": bus.id, "role": role, "active": True}
        if member:
            member.write(data)
        else:
            Crew.create({**data, "employee_id": employee.id, "email": employee.sudo().work_email or ""})


class AlgharbSchoolCrew(models.Model):
    _inherit = "algharb.school.crew"

    employee_id = fields.Many2one("hr.employee", string="Employee", ondelete="set null", index=True,
                                  groups="algharb_school_ma.group_school_user")

    @api.model_create_multi
    def create(self, vals_list):
        members = super().create(vals_list)
        for member in members.sudo().filtered(lambda m: not m.employee_id):
            jobs = {"driver": member.env._("Bus driver"), "attendant": member.env._("Bus attendant")}
            member.employee_id = member.env["hr.employee"]._algharb_find_or_create(
                member.company_id, member.name, member.phone or "", member.email or "", jobs[member.role])
            bus, role = member.bus_id, member.role
            elsewhere = bus.search_count(["|", ("driver_id", "=", member.employee_id.id),
                                          ("attendant_id", "=", member.employee_id.id)])
            if not bus[f"{role}_id"] and (not bus[role] or _same(bus[role]) == _same(member.name)) and not elsewhere:
                bus._algharb_assign(role, member.employee_id)
        return members


class AlgharbSchoolTeacher(models.Model):
    _inherit = "algharb.school.teacher"

    employee_id = fields.Many2one("hr.employee", string="Employee", ondelete="set null", index=True, copy=False,
                                  groups="algharb_school_ma.group_school_user")

    def _algharb_link_employee(self):
        for teacher in self.sudo():
            if not teacher.employee_id:
                teacher.employee_id = teacher.env["hr.employee"]._algharb_find_or_create(
                    teacher.company_id, teacher.name, teacher.phone or "", teacher.email or "",
                    teacher.env._("Teacher"))

    @api.model_create_multi
    def create(self, vals_list):
        teachers = super().create(vals_list)
        teachers._algharb_link_employee()
        return teachers

    def write(self, vals):
        result = super().write(vals)
        if not self.env.context.get(SYNC) and {"name", "phone", "email"} & set(vals):
            for teacher in self.sudo().filtered("employee_id"):
                teacher.employee_id.write({"name": teacher.name, "mobile_phone": teacher.phone or False,
                                           "work_email": teacher.email or False})
        return result


class AlgharbStudent(models.Model):
    """Web frontend API: the school's staff."""
    _inherit = "algharb.student"

    @api.model
    def algharb_school_staff(self):
        """Names, jobs and phones for the school's staff: what the secretary needs, never pay or identity."""
        self._algharb_check()
        company = self.env.company
        employees = self.env["hr.employee"].sudo().search([("company_id", "=", company.id)], order="name")
        return [{"id": e.id, "name": e.name, "job": e.job_title or "", "phone": e._algharb_phone()} for e in employees]

    @api.model
    def algharb_school_employee_links(self, employee_id):
        """Where this employee appears in the school: bus, crew account, teacher."""
        self._algharb_check()
        employee_id = int(employee_id or 0)
        company = self.env.company
        buses = self.env["algharb.school.bus"].search([
            ("company_id", "=", company.id), "|", ("driver_id", "=", employee_id), ("attendant_id", "=", employee_id)])
        member = self.env["algharb.school.crew"].search(
            [("company_id", "=", company.id), ("employee_id", "=", employee_id)], limit=1)
        teacher = self.env["algharb.school.teacher"].search(
            [("company_id", "=", company.id), ("employee_id", "=", employee_id)], limit=1)
        return {"buses": [{"id": b.id, "name": b.name, "role": "driver" if b.driver_id.id == employee_id else "attendant"}
                          for b in buses],
                "crew": member._algharb_row() if member else None, "teacher_id": teacher.id or False}

    @api.model
    def _algharb_bus_row(self, bus):
        row = super()._algharb_bus_row(bus)
        driver = bus.sudo().driver_id
        row.update(driver_id=driver.id or False, attendant_id=bus.sudo().attendant_id.id or False,
                   license_state=driver._algharb_license_state() if driver else "")
        return row

    @api.model
    def algharb_school_bus_save(self, vals):
        """With driver_id / attendant_id, the names and the driver's phone come from the employees' files."""
        self._algharb_check()
        vals = dict(vals or {})
        picked = {}
        for role in ("driver", "attendant"):
            if f"{role}_id" not in vals:
                continue
            employee = self.env["hr.employee"].sudo().browse(int(vals.pop(f"{role}_id") or 0)).exists()
            if employee and employee.company_id != self.env.company:
                raise UserError(self.env._("This employee no longer exists."))
            picked[role] = employee
        if picked.get("driver") and picked["driver"] == picked.get("attendant"):
            raise UserError(self.env._("The driver and the attendant are two different people."))
        if vals.get("id"):
            bus = self._algharb_get("algharb.school.bus", vals["id"])
            vals = {"driver": bus.driver, "driver_phone": bus.driver_phone, "attendant": bus.attendant, **vals}
        row = super().algharb_school_bus_save(vals)
        bus = self.env["algharb.school.bus"].with_context(active_test=False).browse(row["id"])
        for role, employee in picked.items():
            bus._algharb_assign(role, employee)
        return self._algharb_bus_row(bus)
