import hashlib

from odoo import fields, models


class AlgharbAttendanceMobile(models.Model):
    """An employee allowed to clock in from their phone: their account, their consent and their one phone."""
    _name = "algharb.attendance.mobile"
    _description = "Phone clock-in"
    _order = "employee_id"

    employee_id = fields.Many2one("hr.employee", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="employee_id.company_id", store=True, index=True)
    user_id = fields.Many2one("res.users", required=True, ondelete="cascade", index=True)
    portal_account = fields.Boolean(help="The account was created for clocking in.")
    consent_date = fields.Datetime(readonly=True)
    phone_hash = fields.Char(readonly=True)
    active = fields.Boolean(default=True)

    _employee_unique = models.Constraint("UNIQUE(employee_id)", "This employee already has phone clock-in.")
    _user_unique = models.Constraint("UNIQUE(user_id)", "This account already belongs to another employee.")

    def _algharb_same_phone(self, phone_id):
        """The first phone used is remembered; another one is refused until a manager forgets it."""
        self.ensure_one()
        digest = hashlib.sha256((phone_id or "").encode()).hexdigest()
        if not self.phone_hash:
            self.sudo().phone_hash = digest
            return True
        return self.phone_hash == digest

    def _algharb_disable(self):
        for mobile in self.sudo():
            mobile.active = False
            if mobile.portal_account:
                mobile.user_id.active = False
                mobile.user_id.api_key_ids.unlink()
