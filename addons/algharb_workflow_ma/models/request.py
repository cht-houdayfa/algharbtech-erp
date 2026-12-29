from datetime import timedelta

from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError

from .chain import APPROVERS

STATES = [("pending", "Waiting"), ("returned", "Sent back"), ("approved", "Approved"), ("rejected", "Rejected"),
          ("cancelled", "Cancelled")]


class AlgharbRequest(models.Model):
    """An employee's request going through its type's chain. The chain is copied onto the request when it is sent,
    so changing a type does not move requests already on their way; who holds a step is worked out when asked, so
    that substitutes apply at once."""
    _name = "algharb.request"
    _description = "Employee Request"
    _order = "id desc"

    name = fields.Char(compute="_compute_name", store=True)
    type_id = fields.Many2one("algharb.wf.type", string="Type", required=True, ondelete="restrict", index=True)
    company_id = fields.Many2one("res.company", required=True, index=True)
    employee_id = fields.Many2one("hr.employee", string="Employee", required=True, ondelete="cascade", index=True)
    state = fields.Selection(STATES, default="pending", required=True, index=True)
    days = fields.Float(string="Days")
    amount = fields.Float(string="Amount")
    note = fields.Text(string="Note")
    step_ids = fields.One2many("algharb.request.step", "request_id", string="Steps")
    log_ids = fields.One2many("algharb.request.log", "request_id", string="History")

    @api.depends("type_id")
    def _compute_name(self):
        for request in self:
            request.name = f"REQ/{request.id:05d}" if request.id else False

    # ---------------------------------------------------------------- who holds a step

    def _algharb_group_users(self, xmlid):
        group = self.env.ref(xmlid, raise_if_not_found=False)
        if not group:
            return self.env["res.users"]
        return group.sudo().all_user_ids.filtered(
            lambda u: u.active and not u.share and self.company_id in u.company_ids)

    def _algharb_requester(self):
        self.ensure_one()
        return self.employee_id.sudo()._algharb_user()

    def _algharb_base_users(self, step):
        """The people the step names, before substitutes."""
        employee = self.employee_id.sudo()
        if step.kind == "manager":
            return employee.parent_id._algharb_user() if employee.parent_id else self.env["res.users"]
        if step.kind == "department":
            boss = employee.department_id.manager_id
            return boss._algharb_user() if boss else self.env["res.users"]
        if step.kind == "hr":
            return self._algharb_group_users("hr.group_hr_user")
        if step.kind == "accounting":
            return self._algharb_group_users("account.group_account_manager")
        if step.kind == "director":
            return (self._algharb_group_users("algharb_workflow_ma.group_director")
                    or self._algharb_group_users("base.group_system"))
        return step.user_id.sudo().filtered("active")

    def _algharb_with_substitutes(self, users):
        """(who is expected to decide, who may decide): an absent person is replaced by their substitute."""
        Delegation = self.env["algharb.wf.delegation"]
        expected, allowed = self.env["res.users"], self.env["res.users"]
        for user in users:
            delegate = Delegation._algharb_current(user, self.company_id)
            absent = bool(delegate) or user._algharb_is_absent()
            if absent and not delegate:
                delegate = user.sudo().algharb_substitute_id
            delegate = delegate.filtered("active")
            allowed |= user
            if delegate:
                expected |= delegate
                allowed |= delegate
            elif not absent:
                expected |= user
        return expected, allowed

    def _algharb_deciders(self, step):
        """(expected, allowed) for a step, never the requester; falls back to HR, then the director, so that a
        request is never left without anybody."""
        requester = self._algharb_requester()
        expected, allowed = self._algharb_with_substitutes(self._algharb_base_users(step) - requester)
        expected, allowed = expected - requester, allowed - requester
        if not expected:
            for xmlid in ("hr.group_hr_user", "algharb_workflow_ma.group_director", "base.group_system"):
                fallback = self._algharb_group_users(xmlid) - requester
                if fallback:
                    expected, allowed = fallback, allowed | fallback
                    break
        if step.escalated:
            hr = self._algharb_group_users("hr.group_hr_user") - requester
            expected, allowed = expected | hr, allowed | hr
        return expected, allowed

    def _algharb_current_step(self):
        self.ensure_one()
        return self.step_ids.filtered(lambda s: s.state == "pending")[:1]

    def _algharb_can_decide(self, user):
        self.ensure_one()
        step = self._algharb_current_step()
        return bool(self.state == "pending" and step and user in self._algharb_deciders(step)[1])

    # ---------------------------------------------------------------- life of a request

    def _algharb_log(self, action, note=""):
        self.env["algharb.request.log"].sudo().create({
            "request_id": self.id, "user_id": self.env.uid, "action": action, "note": note or False})

    def _algharb_send(self):
        """Copies the chain of the type onto the request and hands it to the first step that applies."""
        self.ensure_one()
        self.sudo().step_ids.unlink()
        self.env["algharb.request.step"].sudo().create([{
            "request_id": self.id, "sequence": index, "kind": step.kind, "user_id": step.user_id.id,
            "remind_hours": step.remind_hours,
            "state": "waiting" if step._algharb_applies(self.days, self.amount) else "skipped",
        } for index, step in enumerate(self.type_id.step_ids.sorted(lambda s: (s.sequence, s.id)), 1)])
        if not self.step_ids.filtered(lambda s: s.state == "waiting"):
            # A type with no step, or none that applies, still gets a human look.
            self.env["algharb.request.step"].sudo().create(
                {"request_id": self.id, "sequence": 99, "kind": "hr", "state": "waiting"})
        self.sudo().state = "pending"
        self._algharb_advance()

    def _algharb_advance(self):
        step = self.step_ids.filtered(lambda s: s.state == "waiting").sorted("sequence")[:1]
        if not step:
            self.sudo().state = "approved"
            self._algharb_on_approved()
            self._algharb_tell_requester()
            return
        step.sudo().write({"state": "pending", "pending_since": fields.Datetime.now()})
        self._algharb_tell_deciders(step)

    def _algharb_on_approved(self):
        """What approving does (record the leave...). Request modules override it."""

    def _algharb_decide(self, action, note=""):
        """approve, reject or return, by the current user, on the current step."""
        self.ensure_one()
        note = (note or "").strip()[:500]
        if action not in ("approve", "reject", "return"):
            raise UserError(self.env._("Unknown decision."))
        if not self._algharb_can_decide(self.env.user):
            raise AccessError(self.env._("This request is not waiting for your decision."))
        if action == "reject" and not self.type_id.can_refuse:
            raise UserError(self.env._("The law grants this leave: it cannot be refused, only sent back to be "
                                       "corrected."))
        if action != "approve" and not note:
            raise UserError(self.env._("Say why."))
        step = self._algharb_current_step()
        step.sudo().write({"state": "done", "decided_by": self.env.uid, "decided_at": fields.Datetime.now()})
        self._algharb_log(action, note)
        if action == "approve":
            self._algharb_advance()
        else:
            self.sudo().state = "rejected" if action == "reject" else "returned"
            self._algharb_tell_requester()

    def _algharb_cancel(self):
        self.ensure_one()
        if self.state not in ("pending", "returned"):
            raise UserError(self.env._("Only a request still on its way can be cancelled."))
        self.sudo().step_ids.filtered(lambda s: s.state == "pending").state = "waiting"
        self.sudo().state = "cancelled"
        self._algharb_log("cancel")

    # ---------------------------------------------------------------- notifications and reminders

    def _algharb_tell_deciders(self, step, reminder=False):
        users = self._algharb_deciders(step)[0]
        name, kind = self.employee_id.sudo().name, self.type_id
        self.env["algharb.push"]._send(users, lambda env: (
            env._("Request still waiting") if reminder else env._("Request waiting for you"),
            f"{name}: {kind.sudo().with_context(lang=env.lang).name}",
        ), "/me/approvals", tag=f"request-{self.id}")

    def _algharb_tell_requester(self):
        user = self._algharb_requester() - self.env.user
        kind, state = self.type_id, self.state
        self.env["algharb.push"]._send(user, lambda env: (
            {"approved": env._("Request approved"), "rejected": env._("Request rejected"),
             "returned": env._("Request sent back")}.get(state, env._("Request updated")),
            kind.sudo().with_context(lang=env.lang).name,
        ), f"/me/requests/{self.id}", tag=f"request-{self.id}")

    @api.model
    def _algharb_remind(self):
        """Hourly: reminds the approver of a step left unanswered, then adds HR after twice the delay."""
        now = fields.Datetime.now()
        steps = self.env["algharb.request.step"].sudo().search(
            [("state", "=", "pending"), ("request_id.state", "=", "pending"), ("escalated", "=", False)])
        for step in steps:
            request = step.request_id
            waited = now - step.pending_since
            delay = timedelta(hours=step.remind_hours)
            if waited >= 2 * delay:
                step.escalated = True
                request._algharb_tell_deciders(step, reminder=True)
            elif waited >= delay and not step.reminded_at:
                step.reminded_at = now
                request._algharb_tell_deciders(step, reminder=True)


class AlgharbRequestStep(models.Model):
    _name = "algharb.request.step"
    _description = "Request Approval Step"
    _order = "sequence, id"

    request_id = fields.Many2one("algharb.request", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="request_id.company_id", store=True, index=True)
    sequence = fields.Integer()
    kind = fields.Selection(APPROVERS, required=True)
    user_id = fields.Many2one("res.users", ondelete="restrict")
    remind_hours = fields.Integer(default=48)
    state = fields.Selection([("waiting", "To come"), ("pending", "Waiting"), ("done", "Decided"),
                              ("skipped", "Not needed")], default="waiting", required=True, index=True)
    pending_since = fields.Datetime()
    reminded_at = fields.Datetime()
    escalated = fields.Boolean()
    decided_by = fields.Many2one("res.users", ondelete="restrict")
    decided_at = fields.Datetime()


class AlgharbRequestLog(models.Model):
    """What happened to a request, written once: nobody edits or deletes a line."""
    _name = "algharb.request.log"
    _description = "Request History"
    _order = "id"

    request_id = fields.Many2one("algharb.request", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="request_id.company_id", store=True, index=True)
    user_id = fields.Many2one("res.users", required=True, ondelete="restrict")
    action = fields.Selection([("send", "Sent"), ("approve", "Approved"), ("reject", "Rejected"),
                               ("return", "Sent back"), ("cancel", "Cancelled")], required=True)
    note = fields.Char()
