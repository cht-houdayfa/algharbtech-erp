from odoo import fields, models
from odoo.exceptions import UserError
from odoo.tools.mail import html2plaintext


def _hours(env, value):
    try:
        hours = float(value or 0)
    except (TypeError, ValueError) as e:
        raise UserError(env._("Hours must be a positive number.")) from e
    if hours < 0:
        raise UserError(env._("Hours must be a positive number."))
    return hours


class ProjectTask(models.Model):
    _inherit = "project.task"

    def _algharb_row(self):
        self.ensure_one()
        return {
            "id": self.id, "name": self.name, "stage_id": self.stage_id.id, "state": self.state,
            "done": self.state in ("1_done", "1_canceled") or bool(self.stage_id.fold),
            "users": [{"id": u.id, "name": u.name} for u in self.user_ids],
            "deadline": fields.Date.to_string(self.date_deadline.date()) if self.date_deadline else False,
            "allocated": self.allocated_hours, "spent": self.effective_hours, "priority": self.priority == "1",
            "description": html2plaintext(self.description).strip() if self.description else "",
        }

    def _algharb_check(self):
        for task in self:
            task.project_id._algharb_check()

    def algharb_task_move(self, stage_id):
        """Moves the task to a stage of its project; the folded stage (Done) closes it, any other reopens it."""
        self.ensure_one()
        self._algharb_check()
        stage = self.env["project.task.type"].browse(int(stage_id or 0)).exists()
        if not stage or stage not in self.project_id.type_ids:
            raise UserError(self.env._("This stage is not one of the project's."))
        self.write({"stage_id": stage.id, "state": "1_done" if stage.fold else "01_in_progress"})
        return self._algharb_row()

    def algharb_task_log(self, hours, date=False, description="", employee_id=False):
        """Logs hours on the task for the user's own employee (or, for timesheet approvers, another
        employee's). Returns the new line."""
        self.ensure_one()
        self._algharb_check()
        hours = _hours(self.env, hours)
        if not hours or hours > 24:
            raise UserError(self.env._("Enter between 0 and 24 hours."))
        Employee = self.env["hr.employee"]
        if employee_id:
            employee = Employee.browse(int(employee_id)).exists()
            if employee and employee.user_id != self.env.user and not self.env.user.has_group("hr_timesheet.group_hr_timesheet_approver"):
                raise UserError(self.env._("Only timesheet approvers can log time for someone else."))
        else:
            employee = Employee.search([("user_id", "=", self.env.uid), ("company_id", "=", self.company_id.id)], limit=1)
        if not employee or employee.company_id != self.company_id:
            raise UserError(self.env._("Your user is not linked to an employee of the company: ask an administrator to link it."))
        try:
            day = fields.Date.to_date(date) if date else fields.Date.context_today(self)
        except (TypeError, ValueError) as e:
            raise UserError(self.env._("The date is not valid.")) from e
        line = self.env["account.analytic.line"].create({
            "project_id": self.project_id.id, "task_id": self.id, "employee_id": employee.id,
            "unit_amount": hours, "date": day, "name": (description or "").strip()[:200] or "/",
        })
        return line._algharb_row()
