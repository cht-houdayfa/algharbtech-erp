from odoo import api, fields, models
from odoo.exceptions import UserError


class AlgharbAttendanceCorrection(models.Model):
    """A forgotten or wrong reading: asked for (or made) with a reason, applied once a manager approves it."""
    _name = "algharb.attendance.correction"
    _description = "Attendance correction"
    _order = "id desc"

    employee_id = fields.Many2one("hr.employee", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="employee_id.company_id", store=True, index=True)
    kind = fields.Selection([("add", "Add a reading"), ("void", "Cancel a reading")], required=True, readonly=True)
    at = fields.Datetime("Time", required=True, readonly=True)
    direction = fields.Selection([("in", "In"), ("out", "Out")], readonly=True)
    punch_id = fields.Many2one("algharb.attendance.punch", "Reading", readonly=True)
    reason = fields.Char(required=True, readonly=True)
    requested_by = fields.Many2one("res.users", required=True, readonly=True, default=lambda self: self.env.user)
    state = fields.Selection([("requested", "To approve"), ("approved", "Approved"), ("rejected", "Rejected")],
                             default="requested", required=True, readonly=True)
    decided_by = fields.Many2one("res.users", readonly=True)
    decided_at = fields.Datetime(readonly=True)

    def _algharb_decide(self, approve):
        """Called by the manager API (which checks the right)."""
        for correction in self.sudo():
            if correction.state != "requested":
                raise UserError(self.env._("This correction was already decided."))
            if approve:
                correction._algharb_apply()
            correction.write({"state": "approved" if approve else "rejected", "decided_by": self.env.uid,
                              "decided_at": fields.Datetime.now()})

    def _algharb_apply(self):
        self.ensure_one()
        Punch = self.env["algharb.attendance.punch"].sudo()
        if self.kind == "void":
            self.punch_id.write({"voided": True, "void_reason": self.reason})
        else:
            self.punch_id = Punch.create({
                "company_id": self.company_id.id, "employee_id": self.employee_id.id, "at": self.at,
                "direction": self.direction, "origin": "correction",
            })

    def _algharb_row(self):
        self.ensure_one()
        local = self.env["algharb.attendance.tools"]._algharb_to_local(self.at)
        return {"id": self.id, "employee_id": self.employee_id.id, "employee": self.employee_id.name,
                "kind": self.kind, "at": local.strftime("%Y-%m-%d %H:%M"), "direction": self.direction or "",
                "reason": self.reason, "state": self.state, "requested_by": self.requested_by.name,
                "decided_by": self.decided_by.name or ""}
