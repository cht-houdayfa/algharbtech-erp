import base64
from datetime import date

from odoo import api, fields, models
from odoo.exceptions import UserError

from ..lib.cnss_ebds import alpha

MAX_PREETABLI_BYTES = 2 * 1024 * 1024


def _iso(value):
    return fields.Date.to_string(value) if value else False


class AlgharbCnssDeclaration(models.Model):
    """JSON API of the Damancom declaration for the Algharb frontend (HR managers, by access rights)."""

    _inherit = "algharb.cnss.declaration"

    def _algharb_row(self):
        self.ensure_one()
        deadline = False
        if self.date_from:
            nxt = date(self.date_from.year + (self.date_from.month == 12), self.date_from.month % 12 + 1, 10)
            deadline = _iso(nxt)  # declaration and payment before the 10th of the next month
        return {
            "id": self.id, "name": self.name, "affiliate": self.affiliate or "", "month": _iso(self.date_from),
            "deadline": deadline, "state": self.state, "employee_count": self.employee_count,
            "total_days": self.total_days, "total_gross": self.total_gross, "total_capped": self.total_capped,
            "warning_count": self.warning_count, "has_file": bool(self.declaration_file),
            "filename": self.declaration_filename or "", "source_filename": self.preetabli_filename or "",
        }

    @api.model
    def algharb_cnss_list(self):
        return [d._algharb_row() for d in self.search([("company_id", "=", self.env.company.id)], limit=36)]

    @api.model
    def algharb_cnss_upload(self, filename, data):
        """Reads the AFFEBDS pre-established file and matches it with the month's validated payslips.
        Uploading the same month again replaces the earlier declaration."""
        raw = base64.b64decode(data or "", validate=False)
        if not raw or len(raw) > MAX_PREETABLI_BYTES:
            raise UserError(self.env._("Choose the pre-established file downloaded from Damancom."))
        decl = self.create({"preetabli_file": base64.b64encode(raw), "preetabli_filename": (filename or "")[:120]})
        decl.action_load()
        older = self.search([("id", "!=", decl.id), ("company_id", "=", decl.company_id.id),
                             ("affiliate", "=", decl.affiliate), ("period", "=", decl.period)])
        older.unlink()
        return decl.id

    def algharb_cnss_detail(self):
        self.ensure_one()
        return {
            **self._algharb_row(),
            "lines": [{
                "id": l.id, "kind": l.kind, "employee": l.employee_id.name or "", "employee_id": l.employee_id.id,
                "cnss_number": l.cnss_number or "", "cnss_name": l.cnss_name or "", "cin": l.cin or "",
                "days": l.days, "gross": l.gross, "capped": l.capped, "warning": l.warning or "",
            } for l in self.line_ids],
        }

    def algharb_cnss_set_line(self, line_id, cnss_name=None, cin=None):
        """Latin name (and CIN) of a new employee, also kept on the employee for the next months."""
        self.ensure_one()
        line = self.line_ids.filtered(lambda l: l.id == int(line_id))
        if not line or line.kind != "entrant":
            raise UserError(self.env._("Only new employees can be corrected here."))
        vals = {}
        if cnss_name is not None:
            name = alpha(cnss_name, 60).strip()
            if not name:
                raise UserError(self.env._("Enter the name in Latin letters, as on the CIN."))
            vals["cnss_name"] = name
        if cin is not None:
            vals["cin"] = (cin or "").strip().upper()[:8] or False
        line.write(vals)
        employee_vals = {}
        if "cnss_name" in vals:
            employee_vals["ma_cnss_name"] = vals["cnss_name"]
        if vals.get("cin"):
            employee_vals["identification_id"] = vals["cin"]
        if line.employee_id and employee_vals:
            line.employee_id.write(employee_vals)
        if self.state == "generated":
            self.write({"state": "loaded", "declaration_file": False, "declaration_filename": False})
        return True

    def algharb_cnss_generate(self):
        self.action_generate()
        return self.declaration_filename

    def algharb_cnss_reload(self):
        """Reads the pre-established file again (after payslips changed)."""
        self.action_draft()
        self.action_load()
        return True


class AlgharbIrDeclaration(models.Model):
    """JSON API of the annual salaries declaration (9421) for the Algharb frontend."""

    _inherit = "algharb.ir.declaration"

    def _algharb_row(self):
        self.ensure_one()
        return {
            "id": self.id, "year": self.year, "state": self.state, "employee_count": self.employee_count,
            "total_taxable": self.total_taxable, "total_ir": self.total_ir,
            "deadline": _iso(date(self.year + 1, 2, 28 if (self.year + 1) % 4 else 29)),
            "has_file": bool(self.declaration_file), "filename": self.declaration_filename or "",
        }

    @api.model
    def _algharb_declarant_missing(self):
        company = self.env.company
        partner = company.partner_id
        checks = [
            ("ma_if", ("ma_if" in partner._fields and partner.ma_if) or company.vat),
            ("ma_dgi_commune_code", company.ma_dgi_commune_code),
            ("ma_representative_last_name", company.ma_representative_last_name),
            ("ma_representative_first_name", company.ma_representative_first_name),
            ("ma_representative_cin", company.ma_representative_cin),
            ("street", partner.street), ("city", partner.city),
        ]
        return [name for name, value in checks if not value]

    @api.model
    def algharb_ir_list(self):
        year = fields.Date.context_today(self).year - 1
        rows = [d._algharb_row() for d in self.search([("company_id", "=", self.env.company.id)], order="year desc")]
        return {"suggested_year": year, "declarations": rows, "missing": self._algharb_declarant_missing()}

    @api.model
    def algharb_ir_prepare(self, year):
        year = int(year)
        if not 2000 <= year <= fields.Date.context_today(self).year:
            raise UserError(self.env._("Choose a past or current year."))
        decl = self.search([("company_id", "=", self.env.company.id), ("year", "=", year)], limit=1)
        if not decl:
            decl = self.create({"year": year})
        decl.action_draft()
        decl.action_compute()
        return decl.id

    def algharb_ir_detail(self):
        self.ensure_one()
        return {
            **self._algharb_row(),
            "tax_id": self.tax_id or "", "cnss_number": self.cnss_number or "",
            "missing": self._algharb_declarant_missing(),
            "lines": [{
                "id": l.id, "employee": l.employee_id.name or "", "cin": l.cin or "", "cnss_number": l.cnss_number or "",
                "payslips": l.payslip_count, "days": l.days, "taxable_gross": l.taxable_gross, "frais_pro": l.frais_pro,
                "social": l.social, "retirement": l.retirement, "net_taxable": l.net_taxable, "ir": l.ir,
                "warning": l.warning or "",
            } for l in self.line_ids],
        }

    def algharb_ir_generate(self):
        self.ensure_one()
        missing = self._algharb_declarant_missing()
        if missing:
            raise UserError(self.env._("Complete the company details in Settings before generating the file."))
        # Company details completed after the declaration was prepared.
        self.write({"tax_id": self.tax_id or self._default_tax_id(),
                    "cnss_number": self.cnss_number or self._default_cnss_number()})
        self.action_generate()
        return self.declaration_filename
