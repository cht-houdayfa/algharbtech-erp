from odoo import api, fields, models
from odoo.exceptions import ValidationError


class ResUsers(models.Model):
    _inherit = "res.users"

    algharb_substitute_id = fields.Many2one(
        "res.users", string="Substitute When On Leave", ondelete="set null",
        help="Decides on the requests waiting for this person while they are on leave.")

    def _algharb_is_absent(self):
        """Whether this person is away today. Modules that record time off override it."""
        self.ensure_one()
        return False


class HrEmployee(models.Model):
    _inherit = "hr.employee"

    algharb_account_id = fields.Many2one(
        "res.users", string="Self-service Account", ondelete="set null", copy=False, index=True,
        groups="hr.group_hr_user",
        help="The account the employee signs in with for their requests, when they have no staff account.")

    def _algharb_user(self):
        """The account of this employee: their staff user, else their self-service account."""
        self.ensure_one()
        employee = self.sudo()
        user = employee.user_id or employee.algharb_account_id
        return user if user.active else self.env["res.users"]

    @api.model
    def _algharb_of_user(self, user, company):
        """The employee record of this account in this company (empty if none)."""
        return self.sudo().search(
            ["&", ("company_id", "=", company.id), "|", ("user_id", "=", user.id),
             ("algharb_account_id", "=", user.id)], limit=1)


class AlgharbDelegation(models.Model):
    """Somebody who decides in another's place between two dates."""
    _name = "algharb.wf.delegation"
    _description = "Approval Substitute"
    _order = "date_from desc, id desc"

    user_id = fields.Many2one("res.users", string="For", required=True, ondelete="cascade", index=True)
    delegate_id = fields.Many2one("res.users", string="Substitute", required=True, ondelete="cascade")
    date_from = fields.Date(string="From", required=True)
    date_to = fields.Date(string="To", required=True)
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)

    @api.constrains("user_id", "delegate_id", "date_from", "date_to")
    def _check_values(self):
        for delegation in self:
            if delegation.user_id == delegation.delegate_id:
                raise ValidationError(self.env._("The substitute must be somebody else."))
            if delegation.date_to < delegation.date_from:
                raise ValidationError(self.env._("The end date is before the start date."))

    @api.model
    def _algharb_current(self, user, company):
        today = fields.Date.context_today(self)
        return self.sudo().search([("user_id", "=", user.id), ("company_id", "=", company.id),
                                   ("date_from", "<=", today), ("date_to", ">=", today)], limit=1).delegate_id
