import base64
import binascii
import logging

from odoo import _, api, models
from odoo.exceptions import AccessError, UserError, ValidationError

from ..lib import ma_import

_logger = logging.getLogger(__name__)

MAX_BYTES = 5 * 1024 * 1024
# error codes the frontend translates; anything else is shown as Odoo's own message
FILE_ERRORS = {"file_unreadable", "file_type", "too_many_rows", "empty", "file_too_large", "kind"}


class AlgharbImport(models.AbstractModel):
    _name = "algharb.import"
    _description = "Import contacts and products from a file"

    # ------------------------------------------------------------------ reading
    def _algharb_parse(self, kind, filename, data_b64):
        try:
            data = base64.b64decode(data_b64 or "", validate=True)
        except (binascii.Error, ValueError):
            raise UserError("file_unreadable")
        if len(data) > MAX_BYTES:
            raise UserError("file_too_large")
        try:
            return ma_import.parse(kind, filename, data)
        except ValueError as exc:
            raise UserError(str(exc) if str(exc) in FILE_ERRORS else "file_unreadable")

    def _algharb_model(self, kind):
        return self.env[{"contacts": "res.partner", "products": "product.product", "employees": "hr.employee"}[kind]]

    def _algharb_can_import(self, kind):
        if kind == "employees":
            # salaries and contract dates are only readable and writable by HR managers
            return "hr.employee" in self.env and self.env.user.has_group("hr.group_hr_manager")
        Model = self._algharb_model(kind)
        return Model.has_access("create") and Model.has_access("write")

    # ------------------------------------------------------------------ matching
    def _algharb_company_domain(self):
        return [("company_id", "in", [False, self.env.company.id])]

    def _algharb_find_contact(self, values):
        Partner = self.env["res.partner"]
        # never the companies' own records or the staff's: a customer named like the company must stay separate
        own = self.env["res.company"].sudo().search([]).partner_id.ids
        base = self._algharb_company_domain() + [
            ("parent_id", "=", False), ("id", "not in", own), "!", ("user_ids.share", "=", False),
        ]
        if values["ice"]:
            found = Partner.search(base + [("ma_ice", "=", values["ice"])], limit=1)
            if found:
                return found
        if not values["name"]:
            return Partner
        return Partner.search(base + [("name", "=ilike", values["name"])], limit=1)

    def _algharb_find_product(self, values):
        Product = self.env["product.product"]
        base = self._algharb_company_domain()
        for field, value in (("default_code", values["code"]), ("barcode", values["barcode"])):
            if value:
                found = Product.search(base + [(field, "=", value)], limit=1)
                if found:
                    return found
        if values["code"] or values["barcode"]:
            # a reference that is not known yet means a new product, even if another one has the same name
            return Product
        return Product.search(base + [("name", "=ilike", values["name"])], limit=1)

    def _algharb_find_employee(self, values):
        Employee = self.env["hr.employee"].with_context(active_test=False)
        base = [("company_id", "in", [False, self.env.company.id])]
        for field, value in (("identification_id", values["cin"]), ("ssnid", values["cnss"])):
            if value:
                found = Employee.search(base + [(field, "=", value)], limit=1)
                if found:
                    return found
        if values["cin"] or values["cnss"] or not values["name"]:
            return Employee.browse()
        return Employee.search(base + [("name", "=ilike", values["name"])], limit=1)

    def _algharb_find(self, kind, values):
        if kind == "employees":
            return self._algharb_find_employee(values)
        return self._algharb_find_contact(values) if kind == "contacts" else self._algharb_find_product(values)

    def _algharb_country(self, text):
        text = (text or "").strip()
        Country = self.env["res.country"]
        if not text:
            return self.env.ref("base.ma")
        if len(text) == 2:
            found = Country.search([("code", "=ilike", text)], limit=1)
            if found:
                return found
        for lang in ("en_US", "fr_FR", "ar_001", self.env.lang):
            found = Country.with_context(lang=lang).search([("name", "=ilike", text)], limit=1)
            if found:
                return found
        return Country

    # ------------------------------------------------------------------ preview
    def _algharb_row_checks(self, kind, row, stock_user):
        """Checks that need the database: unknown country, stock rights."""
        values = row["values"]
        if kind == "contacts" and values.get("country") and not self._algharb_country(values["country"]):
            row["errors"].append("country")

        if kind == "products" and values.get("qty") and not stock_user:
            row["errors"].append("stock_rights")

    @api.model
    def algharb_import_preview(self, kind, filename, data_b64, update_existing=True):
        """What the import would do, row by row, without writing anything."""
        if kind == "employees" and "hr.employee" not in self.env:
            raise UserError("kind")
        parsed = self._algharb_parse(kind, filename, data_b64)
        stock_user = self.env.user.has_group("stock.group_stock_user")
        counts = {"create": 0, "update": 0, "skip": 0, "error": 0}
        for row in parsed["rows"]:
            self._algharb_row_checks(kind, row, stock_user)
            match = self._algharb_find(kind, row["values"]) if not row["errors"] else False
            if row["errors"]:
                row["action"] = "error"
            elif match:
                row["action"] = "update" if update_existing else "skip"
                row["match"] = {"id": match.id, "name": match.display_name}
            elif not row["values"]["name"]:
                row["errors"].append("not_found")  # no name to create it with
                row["action"] = "error"
            else:
                row["action"] = "create"
            counts[row["action"]] += 1
        parsed["counts"] = counts
        parsed["can_import"] = self._algharb_can_import(kind)
        return parsed

    # ------------------------------------------------------------------ writing
    def _algharb_contact_vals(self, values, existing):
        vals = {}
        for field, key in (("name", "name"), ("ma_ice", "ice"), ("ma_if", "if"), ("ma_rc", "rc"), ("email", "email"),
                           ("phone", "phone"), ("street", "street"), ("city", "city"), ("zip", "zip")):
            if values.get(key):
                vals[field] = values[key]
        if values.get("country") or not existing:
            vals["country_id"] = self._algharb_country(values.get("country")).id
        if not existing:
            vals["is_company"] = values["company"]
        role = values["role"]
        if role in ("customer", "both") and not (existing and existing.customer_rank):
            vals["customer_rank"] = 1
        if role in ("supplier", "both") and not (existing and existing.supplier_rank):
            vals["supplier_rank"] = 1
        return vals

    def _algharb_product_vals(self, values, existing, sale_taxes, purchase_taxes):
        vals = {}
        for field, key in (("name", "name"), ("default_code", "code"), ("barcode", "barcode")):
            if values.get(key):
                vals[field] = values[key]
        if not existing:
            if values["kind"] == "service":
                vals.update(type="service")
            else:
                vals.update(type="consu", is_storable=True)
        if values.get("price") is not None:
            vals["list_price"] = values["price"]
        if values.get("cost") is not None:
            vals["standard_price"] = values["cost"]
        rate = values.get("vat")
        if rate is not None:
            kind = values["kind"] or ("service" if existing and existing.type == "service" else "goods")
            sale = sale_taxes.get(rate)
            purchase = purchase_taxes.get(f"{'services' if kind == 'service' else 'goods'}_{rate}")
            # applied after the write: only this company's taxes are replaced (products may be shared)
            vals["_taxes"] = (sale, purchase)
        return vals

    def _algharb_set_taxes(self, record, sale, purchase):
        company = self.env.company
        Tax = self.env["account.tax"]
        for field, tax_id in (("taxes_id", sale), ("supplier_taxes_id", purchase)):
            others = record[field].filtered(lambda t: t.company_id != company)
            record[field] = others | (Tax.browse(tax_id) if tax_id else Tax)

    def _algharb_department(self, name):
        Department = self.env["hr.department"]
        domain = [("name", "=ilike", name), ("company_id", "in", [False, self.env.company.id])]
        return Department.search(domain, limit=1) or Department.create({"name": name, "company_id": self.env.company.id})

    def _algharb_employee_vals(self, values, existing):
        vals = {}
        for field, key in (("name", "name"), ("ma_cnss_name", "cnss_name"), ("identification_id", "cin"), ("ssnid", "cnss"),
                           ("birthday", "birthday"), ("sex", "gender"), ("job_title", "job"), ("work_email", "email"),
                           ("mobile_phone", "phone"), ("contract_date_start", "hire_date"), ("wage", "wage"),
                           ("marital", "marital"), ("children", "children"), ("ma_seniority_date", "seniority")):
            if values.get(key) not in (None, ""):
                vals[field] = values[key]
        if values.get("department"):
            vals["department_id"] = self._algharb_department(values["department"]).id
        if values.get("contract"):
            vals["contract_type_id"] = self.env.ref(f"hr.contract_type_{values['contract']}").id
        if not existing:
            vals.setdefault("company_id", self.env.company.id)
        return vals

    def _algharb_set_rib(self, employee, rib):
        partner = employee.work_contact_id
        if not partner:
            return
        Bank = self.env["res.partner.bank"].sudo()
        account = Bank.search([("acc_number", "=", rib), ("partner_id", "=", partner.id)], limit=1)
        if not account:
            account = Bank.create({"acc_number": rib, "partner_id": partner.id, "allow_out_payment": True})
        employee.bank_account_ids = [(4, account.id)]
        if "primary_bank_account_id" in employee._fields and not employee.primary_bank_account_id:
            employee.primary_bank_account_id = account

    def _algharb_write_row(self, kind, values, existing, taxes):
        Model = self._algharb_model(kind)
        if kind == "employees":
            vals = self._algharb_employee_vals(values, existing)
            vals = {k: v for k, v in vals.items() if k in Model._fields}  # ma_* fields come with payroll
            if existing:
                existing.write(vals)
                record = existing
            else:
                record = Model.create(vals)
            if values.get("rib"):
                self._algharb_set_rib(record, values["rib"])
            return record
        if kind == "contacts":
            vals = self._algharb_contact_vals(values, existing)
        else:
            vals = self._algharb_product_vals(values, existing, *taxes)
        tax_ids = vals.pop("_taxes", None)
        record = existing
        if existing:
            existing.write(vals)
        else:
            record = Model.create(vals)
        if tax_ids:
            self._algharb_set_taxes(record, *tax_ids)
        if kind == "products" and values.get("qty") is not None:
            if not record.is_storable:
                if values["qty"]:
                    raise UserError(_("Stock is not tracked for %s.", record.display_name))
            else:
                record.algharb_set_quantity(values["qty"])
        return record

    @api.model
    def algharb_import_apply(self, kind, filename, data_b64, update_existing=True):
        """Imports the valid rows one by one; a row that fails is reported and the others are kept."""
        if not self._algharb_can_import(kind):
            raise AccessError(_("You are not allowed to create these records."))
        parsed = self.algharb_import_preview(kind, filename, data_b64, update_existing)
        taxes = ()
        if kind == "products":
            company = self.env.company
            taxes = (company.algharb_ma_sale_taxes(), company.algharb_ma_purchase_taxes())
        result = {"created": 0, "updated": 0, "skipped": 0, "failed": []}
        for row in parsed["rows"]:
            if row["action"] in ("error", "skip"):
                result["skipped"] += 1
                continue
            existing = self._algharb_model(kind).browse(row["match"]["id"]) if row["action"] == "update" else False
            try:
                with self.env.cr.savepoint():
                    self._algharb_write_row(kind, row["values"], existing, taxes)
            except (UserError, ValidationError, AccessError) as exc:
                result["failed"].append({"line": row["line"], "message": exc.args[0] if exc.args else str(exc)})
                continue
            except Exception:
                _logger.exception("Import row %s failed", row["line"])
                result["failed"].append({"line": row["line"], "message": _("Unexpected error")})
                continue
            result["created" if row["action"] == "create" else "updated"] += 1
        return result
