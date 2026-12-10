from odoo import api, fields, models
from odoo.exceptions import UserError

from .project_task import _hours

# Default stages of a new project, with their Arabic and French names.
DEFAULT_STAGES = (
    ("To Do", "للإنجاز", "À faire", False),
    ("In Progress", "قيد الإنجاز", "En cours", False),
    ("Done", "منجزة", "Terminé", True),
)


class ProjectProject(models.Model):
    _inherit = "project.project"

    algharb_hourly_rate = fields.Monetary(
        "Hourly rate", currency_field="currency_id",
        help="Price of one hour invoiced to the customer, VAT excluded (0: the time is not invoiced).")

    @api.model
    def _algharb_check_user(self, manager=False):
        group = "project.group_project_manager" if manager else "project.group_project_user"
        if not self.env.user.has_group(group):
            raise UserError(self.env._("Only project administrators can create or change projects.") if manager
                            else self.env._("You do not have access to Projects."))

    def _algharb_check(self):
        self._algharb_check_user()
        for project in self:
            if project.company_id and project.company_id != self.env.company:
                raise UserError(self.env._("This project is not one of the company's."))

    @api.model
    def _algharb_default_stages(self):
        Stage = self.env["project.task.type"].sudo()
        stages = Stage
        for sequence, (en, ar, fr, fold) in enumerate(DEFAULT_STAGES, start=1):
            stage = Stage.with_context(lang="en_US").search(
                [("name", "=", en), ("user_id", "=", False), ("fold", "=", fold)], limit=1)
            if not stage:
                stage = Stage.with_context(lang="en_US").create({"name": en, "sequence": sequence * 10, "fold": fold, "user_id": False})
                langs = {code for code, _n in self.env["res.lang"].get_installed()}
                stage.update_field_translations("name", {code: name for code, name in (("ar_001", ar), ("fr_FR", fr)) if code in langs})
            stages |= stage
        return stages

    def _algharb_timesheets(self):
        return self.env["account.analytic.line"].search([("project_id", "in", self.ids)])

    def _algharb_figures(self):
        self.ensure_one()
        lines = self._algharb_timesheets()
        currency = self.currency_id or self.env.company.currency_id
        unbilled = lines.filtered(lambda l: not l.algharb_invoice_id or l.algharb_invoice_id.state == "cancel")
        unbilled_hours = sum(unbilled.mapped("unit_amount"))
        invoices = lines.algharb_invoice_id.filtered(lambda m: m.state != "cancel")
        return {
            "hours": sum(lines.mapped("unit_amount")), "cost": currency.round(-sum(lines.mapped("amount"))),
            "unbilled_hours": unbilled_hours,
            "unbilled_amount": currency.round(unbilled_hours * self.algharb_hourly_rate),
            "invoiced": currency.round(sum(invoices.mapped("amount_untaxed_signed"))),
        }

    def _algharb_row(self):
        self.ensure_one()
        tasks = self.task_ids.filtered(lambda t: not t.parent_id)
        open_tasks = tasks.filtered(lambda t: t.state not in ("1_done", "1_canceled") and not t.stage_id.fold)
        return {
            "id": self.id, "name": self.name, "active": self.active,
            "customer": {"id": self.partner_id.id, "name": self.partner_id.name} if self.partner_id else False,
            "manager": self.user_id.name or "", "tasks": len(tasks), "open_tasks": len(open_tasks),
            "allocated": self.allocated_hours, "rate": self.algharb_hourly_rate,
            "start": fields.Date.to_string(self.date_start) if self.date_start else False,
            "deadline": fields.Date.to_string(self.date) if self.date else False,
            "currency": (self.currency_id or self.env.company.currency_id).name,
            **self._algharb_figures(),
        }

    @api.model
    def algharb_projects(self, query="", status="open"):
        """Projects of the company with their tasks, hours against the budget, cost and time to invoice."""
        self._algharb_check_user()
        domain = [("company_id", "in", [self.env.company.id, False]), ("is_template", "=", False),
                  ("is_internal_project", "=", False)]
        if status == "archived":
            domain.append(("active", "=", False))
        query = (query or "").strip()
        if query:
            domain += ["|", ("name", "ilike", query), ("partner_id.name", "ilike", query)]
        projects = self.with_context(active_test=status != "archived").search(domain, order="sequence, name, id", limit=200)
        return {"rows": [p._algharb_row() for p in projects],
                "can_manage": self.env.user.has_group("project.group_project_manager"),
                "currency": self.env.company.currency_id.name}

    @api.model
    def algharb_project_customers(self, query="", limit=10):
        """Companies and people to pick as a project's customer, by name, ICE or email."""
        self._algharb_check_user()
        query = (query or "").strip()
        if len(query) < 2:
            return []
        partners = self.env["res.partner"].search([
            ("company_id", "in", [self.env.company.id, False]), ("type", "=", "contact"),
            ("id", "not in", (self.env.company.partner_id | self.env["res.users"].search([]).partner_id).ids),
            "|", "|", ("name", "ilike", query), ("ma_ice", "ilike", query), ("email", "ilike", query),
        ], limit=min(int(limit or 10), 30), order="is_company desc, name")
        return [{"id": p.id, "name": p.name, "ice": p.ma_ice or "", "city": p.city or ""} for p in partners]

    @api.model
    def algharb_project_create(self, vals):
        """Creates a project. vals: name, partner_id (customer), allocated_hours (budget), rate (hourly
        rate invoiced), date_start, date (deadline). Returns its id."""
        self._algharb_check_user(manager=True)
        name = (vals.get("name") or "").strip()[:128]
        if not name:
            raise UserError(self.env._("Enter the project name."))
        partner = self.env["res.partner"].browse(int(vals.get("partner_id") or 0)).exists()
        rate = _hours(self.env, vals.get("rate"))
        if rate and not partner:
            raise UserError(self.env._("Choose the customer the time is invoiced to."))
        try:
            start = fields.Date.to_date(vals.get("date_start")) if vals.get("date_start") else False
            end = fields.Date.to_date(vals.get("date")) if vals.get("date") else False
        except (TypeError, ValueError) as e:
            raise UserError(self.env._("The date is not valid.")) from e
        if start and end and end < start:
            raise UserError(self.env._("The deadline is before the start date."))
        project = self.create({
            "name": name, "partner_id": partner.id or False, "company_id": self.env.company.id,
            "allocated_hours": _hours(self.env, vals.get("allocated_hours")), "algharb_hourly_rate": rate,
            "date_start": start, "date": end, "allow_timesheets": True, "privacy_visibility": "followers",
            "type_ids": [(6, 0, self._algharb_default_stages().ids)],
        })
        return project.id

    def algharb_project_detail(self):
        """The project's board: its stages with their tasks, the time logged, the team and the figures."""
        self.ensure_one()
        self._algharb_check()
        tasks = self.task_ids.filtered(lambda t: not t.parent_id).sorted(lambda t: (t.priority != "1", t.date_deadline or fields.Datetime.now().replace(year=9999), t.id))
        stages = self.type_ids.sorted(lambda s: (s.sequence, s.id))
        lines = self._algharb_timesheets().sorted(lambda l: (l.date, l.id), reverse=True)
        employee = self.env["hr.employee"].search([("user_id", "=", self.env.uid), ("company_id", "=", self.env.company.id)], limit=1)
        approver = self.env.user.has_group("hr_timesheet.group_hr_timesheet_approver")
        users = self.env["res.users"].search([("share", "=", False), ("company_ids", "in", self.env.company.id)], order="name")
        return {
            **self._algharb_row(),
            "stages": [{"id": s.id, "name": s.name, "fold": s.fold} for s in stages],
            "task_list": [t._algharb_row() for t in tasks],
            "timesheets": [l._algharb_row() for l in lines[:40]],
            "users": [{"id": u.id, "name": u.name} for u in users],
            # Hourly costs are HR data: only HR officers see them.
            "employees": [{"id": e.id, "name": e.name,
                           "hourly_cost": e.hourly_cost if self.env.user.has_group("hr.group_hr_user") else None}
                          for e in self.env["hr.employee"].search([("company_id", "=", self.env.company.id)], order="name")]
            if approver else [],
            "my_employee": {"id": employee.id, "name": employee.name} if employee else False,
            "can_manage": self.env.user.has_group("project.group_project_manager"),
            "can_invoice": bool(self.partner_id and self.algharb_hourly_rate)
            and self.env.user.has_group("account.group_account_invoice"),
        }

    def algharb_task_create(self, vals):
        """Adds a task to the project, in its first stage. vals: name, user_ids, deadline, allocated_hours,
        description. Returns the task."""
        self.ensure_one()
        self._algharb_check()
        name = (vals.get("name") or "").strip()[:200]
        if not name:
            raise UserError(self.env._("Enter the task name."))
        users = self.env["res.users"].browse([int(u) for u in vals.get("user_ids") or []]).exists()
        try:
            deadline = fields.Date.to_date(vals.get("deadline")) if vals.get("deadline") else False
        except (TypeError, ValueError) as e:
            raise UserError(self.env._("The date is not valid.")) from e
        stage = self.type_ids.sorted(lambda s: (s.sequence, s.id))[:1]
        task = self.env["project.task"].create({
            "name": name, "project_id": self.id, "stage_id": stage.id or False, "user_ids": [(6, 0, users.ids)],
            "date_deadline": fields.Datetime.to_datetime(deadline) if deadline else False,
            "allocated_hours": _hours(self.env, vals.get("allocated_hours")),
            "description": (vals.get("description") or "").strip()[:2000] or False,
            "priority": "1" if vals.get("priority") else "0",
        })
        return task._algharb_row()

    def algharb_invoice_time(self, date_to=False, vat_rate=20):
        """A draft customer invoice for the time not invoiced yet (up to date_to): one line per task, its
        hours at the project's hourly rate, VAT on services. The hours are marked as invoiced. Returns the
        invoice id."""
        self.ensure_one()
        self._algharb_check()
        if not self.env.user.has_group("account.group_account_invoice"):
            raise UserError(self.env._("Only invoicing users can invoice time."))
        if not self.partner_id or not self.algharb_hourly_rate:
            raise UserError(self.env._("Set the project's customer and hourly rate to invoice its time."))
        domain = [("project_id", "=", self.id), "|", ("algharb_invoice_id", "=", False), ("algharb_invoice_id.state", "=", "cancel")]
        if date_to:
            try:
                domain.append(("date", "<=", fields.Date.to_date(date_to)))
            except (TypeError, ValueError) as e:
                raise UserError(self.env._("The date is not valid.")) from e
        lines = self.env["account.analytic.line"].search(domain, order="date, id")
        if not lines:
            raise UserError(self.env._("No time to invoice on this project."))
        taxes = self.env.company.algharb_ma_sale_taxes()
        tax_id = taxes.get(str(int(vat_rate))) if vat_rate else False
        if vat_rate and not tax_id:
            raise UserError(self.env._("No active sale VAT at %s%%.", vat_rate))
        first, last = min(lines.mapped("date")), max(lines.mapped("date"))
        invoice_lines = []
        for task in lines.task_id:
            hours = sum(lines.filtered(lambda l, t=task: l.task_id == t).mapped("unit_amount"))
            invoice_lines.append((task.name, hours))
        loose = sum(lines.filtered(lambda l: not l.task_id).mapped("unit_amount"))
        if loose:
            invoice_lines.append((self.name, loose))
        period = self.env._("%(project)s, time from %(start)s to %(end)s", project=self.name,
                            start=fields.Date.to_string(first), end=fields.Date.to_string(last))
        move = self.env["account.move"].with_context(lang=self.partner_id.lang or self.env.lang).create({
            "move_type": "out_invoice", "partner_id": self.partner_id.id, "company_id": self.env.company.id,
            "invoice_origin": self.name, "ref": period,
            "invoice_line_ids": [(0, 0, {"display_type": "line_section", "name": period})] + [
                (0, 0, {"name": self.env._("%(task)s (%(hours)s h)", task=name, hours=f"{round(hours, 2):g}"),
                        "quantity": hours, "price_unit": self.algharb_hourly_rate,
                        "tax_ids": [(6, 0, [tax_id])] if tax_id else [(5, 0, 0)]})
                for name, hours in invoice_lines],
        })
        lines.sudo().write({"algharb_invoice_id": move.id})
        return move.id

    def algharb_project_archive(self, active=False):
        """Archives a finished project, or restores it."""
        self.ensure_one()
        self._algharb_check_user(manager=True)
        self.with_context(active_test=False).active = bool(active)
        return self.with_context(active_test=False)._algharb_row()
