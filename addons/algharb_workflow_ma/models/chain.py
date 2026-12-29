from odoo import api, fields, models
from odoo.exceptions import ValidationError

APPROVERS = [("manager", "Direct manager"), ("department", "Department manager"), ("hr", "Human resources"),
             ("accounting", "Accounting"), ("director", "Director"), ("user", "A named person")]


class AlgharbRequestType(models.Model):
    _name = "algharb.wf.type"
    _description = "Request Type"
    _order = "sequence, id"

    name = fields.Char(string="Name", required=True, translate=True)
    code = fields.Char(string="Code", required=True, index=True)
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    sequence = fields.Integer(default=10)
    active = fields.Boolean(default=True)
    can_refuse = fields.Boolean(
        string="Can Be Refused", default=True,
        help="Off for leave the law grants (birth, sickness, family events): approvers only check and confirm.")
    step_ids = fields.One2many("algharb.wf.step", "type_id", string="Steps")

    _code_company_uniq = models.Constraint("UNIQUE(company_id, code)", "This request type already exists.")


class AlgharbRequestTypeStep(models.Model):
    _name = "algharb.wf.step"
    _description = "Approval Step"
    _order = "sequence, id"

    type_id = fields.Many2one("algharb.wf.type", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="type_id.company_id", store=True, index=True)
    sequence = fields.Integer(default=10)
    kind = fields.Selection(APPROVERS, string="Approver", required=True, default="manager")
    user_id = fields.Many2one("res.users", string="Person", ondelete="restrict")
    min_days = fields.Float(string="Only Above (days)", help="The step applies when the request is longer than this.")
    min_amount = fields.Float(string="Only Above (amount)", help="The step applies when the amount is above this.")
    remind_hours = fields.Integer(string="Remind After (hours)", default=48)

    @api.constrains("kind", "user_id", "min_days", "min_amount", "remind_hours")
    def _check_step(self):
        for step in self:
            if step.kind == "user" and not step.user_id:
                raise ValidationError(self.env._("Choose the person who approves this step."))
            if step.min_days < 0 or step.min_amount < 0:
                raise ValidationError(self.env._("A condition cannot be negative."))
            if not 1 <= step.remind_hours <= 720:
                raise ValidationError(self.env._("The reminder delay is between 1 and 720 hours."))

    def _algharb_applies(self, days, amount):
        self.ensure_one()
        if self.min_days and not days > self.min_days:
            return False
        return not self.min_amount or amount > self.min_amount
