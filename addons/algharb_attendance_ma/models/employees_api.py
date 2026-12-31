import base64
import binascii
import io

from psycopg2 import IntegrityError

from odoo import api, models
from odoo.exceptions import AccessError, UserError

from ..lib.ma_codes import plan_codes
from ..lib.ma_files import read_rows
from .api import MAX_FILE
from .common import MOBILE

PAGE_SIZE = 50
MAX_SELECTION = 5000
# Creating accounts is slow: the screen sends them in groups of this size.
INVITE_BATCH = 20


class AlgharbAttendanceEmployees(models.AbstractModel):
    """The employees screen, made for companies with hundreds of employees: search, filters and pages on the
    server, and actions on many employees at once."""
    _inherit = "algharb.attendance"

    def _algharb_badge_model(self):
        return self.env["algharb.attendance.badge"].sudo()

    def _algharb_mobile_model(self):
        return self.env["algharb.attendance.mobile"].sudo()

    def _algharb_coded_ids(self, extra=()):
        return self._algharb_badge_model().search([("company_id", "=", self.env.company.id), *extra]).employee_id.ids

    def _algharb_mobile_ids(self, extra=()):
        return self._algharb_mobile_model().search([("company_id", "=", self.env.company.id), *extra]).employee_id.ids

    def _algharb_employee_domain(self, filters):
        filters = filters or {}
        domain = [("company_id", "=", self.env.company.id)]
        q = str(filters.get("q") or "").strip()[:100]
        if q:
            domain += ["|", "|", ("name", "ilike", q), ("job_title", "ilike", q),
                       ("id", "in", self._algharb_coded_ids([("code", "ilike", q)]))]
        if filters.get("department_id"):
            domain.append(("department_id", "=", int(filters["department_id"])))
        schedule = filters.get("schedule")
        if schedule == "default":
            domain.append(("algharb_schedule_id", "=", False))
        elif schedule:
            domain.append(("algharb_schedule_id", "=", int(schedule)))
        phone = filters.get("phone")
        if phone == "off":
            domain.append(("id", "not in", self._algharb_mobile_ids()))
        elif phone == "on":
            domain.append(("id", "in", self._algharb_mobile_ids()))
        elif phone == "registered":
            domain.append(("id", "in", self._algharb_mobile_ids([("phone_hash", "!=", False)])))
        if filters.get("no_code"):
            domain.append(("id", "not in", self._algharb_coded_ids()))
        return domain

    def _algharb_departments(self):
        departments = self.env["hr.department"].sudo().search(
            [("company_id", "in", [False, self.env.company.id])], order="name")
        return [{"id": d.id, "name": d.name} for d in departments]

    @api.model
    def algharb_employees(self, filters=None, page=1, limit=PAGE_SIZE):
        self._algharb_check_manager()
        company = self.env.company.id
        Employee = self.env["hr.employee"].sudo()
        limit = max(1, min(int(limit or PAGE_SIZE), 200))
        domain = self._algharb_employee_domain(filters)
        total = Employee.search_count(domain)
        page = max(1, min(int(page or 1), (total - 1) // limit + 1 if total else 1))
        employees = Employee.search(domain, order="name, id", offset=(page - 1) * limit, limit=limit)
        badges, mobiles = {}, {}
        for badge in self._algharb_badge_model().search([("employee_id", "in", employees.ids)]):
            badges.setdefault(badge.employee_id.id, []).append(badge.code)
        for mobile in self._algharb_mobile_model().search([("employee_id", "in", employees.ids)]):
            mobiles[mobile.employee_id.id] = mobile
        rows = []
        for employee in employees:
            mobile = mobiles.get(employee.id)
            rows.append({
                "id": employee.id, "name": employee.name, "job": employee.job_title or "",
                "department": employee.department_id.name or "",
                "schedule_id": employee.algharb_schedule_id.id or False, "codes": badges.get(employee.id, []),
                "mobile": bool(mobile), "phone_registered": bool(mobile and mobile.phone_hash),
            })
        base = [("company_id", "=", company)]
        everyone = Employee.search_count(base)
        return {
            "rows": rows, "total": total, "page": page, "page_size": limit,
            "counts": {
                "all": everyone,
                "no_code": Employee.search_count(base + [("id", "not in", self._algharb_coded_ids())]),
                "mobile": Employee.search_count(base + [("id", "in", self._algharb_mobile_ids())]),
            },
            "features": self._algharb_features(), "departments": self._algharb_departments(),
            "schedules": [s._algharb_row() for s in self.env["algharb.attendance.schedule"].sudo().search(base)],
        }

    # ------------------------------------------------------------------ many at once
    @api.model
    def algharb_employee_ids(self, filters=None):
        """Every employee matching the search, for "select all results"."""
        self._algharb_check_manager()
        return self.env["hr.employee"].sudo().search(
            self._algharb_employee_domain(filters), order="name, id", limit=MAX_SELECTION).ids

    def _algharb_selection(self, employee_ids):
        ids = [int(i) for i in employee_ids or []][:MAX_SELECTION]
        employees = self.env["hr.employee"].sudo().search(
            [("id", "in", ids), ("company_id", "=", self.env.company.id)], order="name, id")
        if not employees:
            raise UserError(self.env._("Select at least one employee."))
        return employees

    @api.model
    def algharb_bulk_schedule(self, employee_ids, schedule_id=False):
        self._algharb_check_manager()
        schedule = self._algharb_get("algharb.attendance.schedule", schedule_id) if schedule_id else False
        employees = self._algharb_selection(employee_ids)
        employees.write({"algharb_schedule_id": schedule and schedule.id})
        return len(employees)

    @api.model
    def algharb_bulk_department(self, employee_ids, department_id=False, name=""):
        """Puts the employees in a department, chosen or newly named."""
        self._algharb_check_manager()
        employees = self._algharb_selection(employee_ids)
        Department = self.env["hr.department"].sudo()
        name = (name or "").strip()[:100]
        allowed = [("company_id", "in", [False, self.env.company.id])]
        if name:
            department = Department.search(allowed + [("name", "=ilike", name)], limit=1) or Department.create(
                {"name": name, "company_id": self.env.company.id})
        else:
            department = Department.search(allowed + [("id", "=", int(department_id or 0))])
            if not department:
                raise UserError(self.env._("This record was not found."))
        employees.write({"department_id": department.id})
        return len(employees)

    @api.model
    def algharb_bulk_mobile_invite(self, employee_ids, lang="fr", link_base=""):
        """Opens phone clock-in to a group of employees. One who cannot be invited (no phone or email, a login
        already used) is reported with the reason and does not stop the others."""
        self._algharb_check_manager()
        self._algharb_require(MOBILE)
        if len(employee_ids or []) > INVITE_BATCH:
            raise UserError(self.env._("Too many employees at once."))
        invited, skipped = [], []
        for employee in self._algharb_selection(employee_ids):
            try:
                with self.env.cr.savepoint():
                    made = self.algharb_mobile_invite(employee.id, lang, link_base)
            except (UserError, AccessError) as error:
                skipped.append({"id": employee.id, "name": employee.name, "reason": str(error.args[0])})
                continue
            except IntegrityError:
                skipped.append({"id": employee.id, "name": employee.name,
                                "reason": self.env._("This account already belongs to another employee.")})
                continue
            invited.append({**made, "id": employee.id, "phone": employee.mobile_phone or employee.work_phone or ""})
        return {"invited": invited, "skipped": skipped}

    @api.model
    def algharb_bulk_mobile_disable(self, employee_ids):
        self._algharb_check_manager()
        employees = self._algharb_selection(employee_ids)
        mobiles = self._algharb_mobile_model().search([("employee_id", "in", employees.ids)])
        mobiles._algharb_disable()
        return len(mobiles)

    # ------------------------------------------------------------------ device numbers from a file
    @api.model
    def algharb_codes_template(self, filters=None):
        """An Excel file of the employees (those of the search) with their current numbers, to fill in."""
        self._algharb_check_manager()
        from openpyxl import Workbook  # Odoo ships it
        from openpyxl.styles import Font
        employees = self.env["hr.employee"].sudo().search(
            self._algharb_employee_domain(filters), order="name, id", limit=MAX_SELECTION)
        codes = {}
        for badge in self._algharb_badge_model().search([("employee_id", "in", employees.ids)]):
            codes.setdefault(badge.employee_id.id, badge.code)
        book = Workbook()
        sheet = book.active
        sheet.sheet_view.rightToLeft = (self.env.lang or "").startswith("ar")
        sheet.append([self.env._("Employee ID"), self.env._("Name"), self.env._("Department"),
                      self.env._("Number on the device")])
        for row, employee in enumerate(employees, start=2):
            sheet.append([employee.id, employee.name, employee.department_id.name or "", codes.get(employee.id, "")])
            for cell in sheet[row][1:]:
                cell.data_type = "s"  # a name starting with "=" is text, not a formula
            sheet.cell(row, 4).number_format = "@"  # keep leading zeros typed by hand
        for cell in sheet[1]:
            cell.font = Font(bold=True)
        for column, width in zip("ABCD", (14, 34, 24, 24)):
            sheet.column_dimensions[column].width = width
        out = io.BytesIO()
        book.save(out)
        return {"filename": "badges.xlsx", "content": base64.b64encode(out.getvalue()).decode()}

    @api.model
    def algharb_codes_import(self, content, filename, commit=False):
        """Device numbers from a file: what would change, then (commit) the change. Readings already received
        under a number go to its new owner."""
        self._algharb_check_manager()
        company = self.env.company.id
        employees = {e["id"]: e["name"] for e in self.env["hr.employee"].sudo().search_read(
            [("company_id", "=", company)], ["name"])}
        Badge = self._algharb_badge_model()
        codes = {b.code: b.employee_id.id for b in Badge.search([("company_id", "=", company)])}
        try:
            data = base64.b64decode(content or "", validate=True)
            if len(data) > MAX_FILE:
                raise ValueError("file_too_large")
            plan = plan_codes(read_rows(data, filename or ""), employees, codes)
        except (ValueError, binascii.Error) as error:
            return {"ok": False, "error": str(error) if isinstance(error, ValueError) else "file_unreadable"}
        old = {employee_id: code for code, employee_id in codes.items()}
        summary = {
            "ok": True, "change_count": len(plan["changes"]), "unchanged": plan["unchanged"],
            "changes": [{"id": e, "name": employees[e], "old": old.get(e, ""), "new": code}
                        for e, code in plan["changes"][:100]],
            "errors": plan["errors"][:50], "error_count": len(plan["errors"]),
        }
        if commit and plan["changes"]:
            # All the old numbers go first, so that two employees can exchange theirs.
            Badge.search([("employee_id", "in", [e for e, _code in plan["changes"]])]).unlink()
            Badge.create([{"employee_id": e, "code": code} for e, code in plan["changes"]])
            owners = {code: e for e, code in plan["changes"]}
            for punch_code, punches in self.env["algharb.attendance.punch"].sudo()._read_group(
                    [("company_id", "=", company), ("employee_id", "=", False), ("code", "in", list(owners))],
                    ["code"], ["id:recordset"]):
                punches.write({"employee_id": owners[punch_code]})
        return summary
