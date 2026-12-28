import hashlib
import hmac
import secrets

from odoo import api, fields, models
from odoo.exceptions import UserError

from ..lib.ma_attendance import badge_code


class AlgharbAttendanceSource(models.Model):
    """A device, or another system, that sends its readings to the company's address with its own secret."""
    _name = "algharb.attendance.source"
    _description = "Attendance device"
    _order = "name"

    name = fields.Char(required=True)
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    token_hash = fields.Char(readonly=True, copy=False, groups="base.group_system")
    last_seen = fields.Datetime(readonly=True)
    active = fields.Boolean(default=True)

    def _algharb_new_token(self):
        """A new secret, shown once: only its hash is kept. The previous one stops working."""
        self.ensure_one()
        secret = secrets.token_urlsafe(32)
        self.sudo().token_hash = hashlib.sha256(secret.encode()).hexdigest()
        return f"{self.id}.{secret}"

    @api.model
    def _algharb_by_token(self, token):
        number, _dot, secret = (token or "").partition(".")
        if not number.isdigit() or len(number) > 9 or not secret:
            return self.browse()
        source = self.sudo().search([("id", "=", int(number)), ("active", "=", True)])
        digest = hashlib.sha256(secret.encode()).hexdigest()
        if not source or not hmac.compare_digest(source.token_hash or "", digest):
            return self.browse()
        return source

    def _algharb_row(self):
        self.ensure_one()
        return {"id": self.id, "name": self.name, "last_seen": self.last_seen and self.last_seen.isoformat() + "Z"}


class AlgharbAttendanceBadge(models.Model):
    """The number (or card) under which a device knows an employee."""
    _name = "algharb.attendance.badge"
    _description = "Employee badge number"
    _order = "code"

    employee_id = fields.Many2one("hr.employee", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="employee_id.company_id", store=True, index=True)
    code = fields.Char(required=True)

    _code_unique = models.Constraint("UNIQUE(company_id, code)", "This number already belongs to another employee.")

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            vals["code"] = badge_code(vals.get("code"))
        badges = super().create(vals_list)
        for badge in badges:
            if not badge.code:
                raise UserError(self.env._("Enter the badge number."))
        return badges
