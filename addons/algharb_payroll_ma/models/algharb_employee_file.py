import re

from odoo import _, api, fields, models
from odoo.exceptions import AccessError, UserError

from .algharb_elements_api import _money

EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
MARITAL = ("single", "married", "cohabitant", "widower", "divorced")


class AlgharbPayslip(models.Model):
    """Web frontend API: the employee's file (identity, job, contract, pay, bank account, driving license)."""
    _inherit = "algharb.payslip"

    def _algharb_check_hr(self):
        if not self.env.user.has_group("hr.group_hr_manager"):
            raise AccessError(_("Only HR managers can see and change employees' files."))

    @api.model
    def algharb_employee_options(self):
        self._algharb_check_hr()
        return {"contract_types": [{"id": t.id, "name": t.name}
                                   for t in self.env["hr.contract.type"].search([], order="sequence, id")]}

    @api.model
    def algharb_employee_file(self, employee_id):
        self._algharb_check_hr()
        employee = self._algharb_employee(employee_id)
        return self._algharb_employee_file_row(employee)

    @api.model
    def _algharb_employee_file_row(self, employee):
        emp = employee.sudo()
        version = emp.version_id
        return {
            "id": employee.id, "name": employee.name, "job": employee.job_title or "",
            "phone": emp.mobile_phone or emp.work_phone or "", "email": emp.work_email or "",
            "cin": version.identification_id or "", "cnss": version.ssnid or "",
            "hire_date": fields.Date.to_string(version.contract_date_start) or "",
            "contract_type_id": version.contract_type_id.id or False, "wage": version.wage,
            "rib": emp.algharb_rib or "", "marital": version.marital or "single", "children": version.children,
            "license_number": emp.algharb_license_number or "",
            "license_expiry": fields.Date.to_string(emp.algharb_license_expiry) or "",
            "license_state": emp._algharb_license_state(), "active": emp.active,
        }

    @api.model
    def algharb_employee_file_save(self, vals):
        """Creates (no id) or changes an employee. Only the keys given are written."""
        self._algharb_check_hr()
        vals = vals or {}
        employee = self._algharb_employee(vals["id"]) if vals.get("id") else self.env["hr.employee"]

        def text(key, limit=120):
            return str(vals.get(key) or "").strip()[:limit]

        data = {}
        if not employee or "name" in vals:
            if not text("name"):
                raise UserError(_("Enter the employee's name."))
            data["name"] = text("name")
        if "job" in vals:
            data["job_title"] = text("job", 80) or False
        if "phone" in vals:
            data["mobile_phone"] = text("phone", 30) or False
        if "email" in vals:
            email = text("email").lower()
            if email and not EMAIL.match(email):
                raise UserError(_("The email address is not valid."))
            data["work_email"] = email or False
        for key, field in (("cin", "identification_id"), ("cnss", "ssnid"), ("license_number", "algharb_license_number")):
            if key in vals:
                data[field] = text(key, 30) or False
        if "rib" in vals:
            rib = re.sub(r"[\s\-.]", "", text("rib", 60)).upper()
            if rib and not re.fullmatch(r"(MA\d{2})?\d{24}", rib):
                raise UserError(_("A Moroccan bank account (RIB) has 24 digits."))
            data["algharb_rib"] = rib or False
        for key, field in (("hire_date", "contract_date_start"), ("license_expiry", "algharb_license_expiry")):
            if key in vals:
                try:
                    data[field] = fields.Date.to_date(text(key, 10)) if text(key, 10) else False
                except ValueError:
                    raise UserError(_("Enter a valid date.")) from None
        if "contract_type_id" in vals:
            kind = self.env["hr.contract.type"].browse(int(vals.get("contract_type_id") or 0)).exists()
            data["contract_type_id"] = kind.id
        if "wage" in vals:
            data["wage"] = _money(self.env, vals.get("wage") or 0, _("The salary"))
        if "marital" in vals:
            data["marital"] = vals["marital"] if vals["marital"] in MARITAL else "single"
        if "children" in vals:
            children = int(_money(self.env, vals.get("children") or 0, _("The number of children")))
            if children > 20:
                raise UserError(_("Check the number of children."))
            data["children"] = children
        if "active" in vals:
            data["active"] = bool(vals["active"])
        if employee:
            employee.sudo().write(data)
        else:
            employee = self.env["hr.employee"].browse(
                self.env["hr.employee"].sudo().create({**data, "company_id": self.env.company.id}).id)
        return self._algharb_employee_file_row(employee)
