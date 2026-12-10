from odoo import api, fields, models
from odoo.exceptions import UserError, ValidationError

from ..lib.school import normalize_massar, valid_massar


class AlgharbStudent(models.Model):
    _name = "algharb.student"
    _description = "Pupil"
    _inherit = ["mail.thread"]
    _order = "name"

    name = fields.Char(string="Name", required=True, tracking=True)
    name_latin = fields.Char(string="Name in Latin Letters", help="As written in Massar, when the name is in Arabic.")
    massar_code = fields.Char(string="Massar Code", tracking=True, help="National pupil identifier: a letter and nine digits.")
    birth_date = fields.Date(string="Date of Birth")
    gender = fields.Selection([("female", "Girl"), ("male", "Boy")], string="Gender")
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    currency_id = fields.Many2one(related="company_id.currency_id")
    guardian_id = fields.Many2one(
        "res.partner", string="Guardian", required=True, index=True, tracking=True, ondelete="restrict",
        help="Parent or guardian the school fees are billed to; brothers and sisters share the same guardian.",
    )
    class_id = fields.Many2one("algharb.school.class", string="Class", tracking=True, index=True,
                               domain="[('company_id', '=', company_id)]")
    level_id = fields.Many2one(related="class_id.level_id", store=True)
    enrolment_date = fields.Date(string="Enrolment Date", default=fields.Date.context_today, required=True)
    state = fields.Selection([("enrolled", "Enrolled"), ("left", "Left")], default="enrolled", required=True, tracking=True)
    leave_date = fields.Date(string="Leaving Date", tracking=True)
    transport = fields.Boolean(string="School Transport", tracking=True)
    canteen = fields.Boolean(string="Canteen", tracking=True)
    scholarship = fields.Float(string="Scholarship (%)", tracking=True, help="Discount on the tuition, e.g. 50.")
    note = fields.Text(string="Note")
    charge_ids = fields.One2many("algharb.school.charge", "student_id", string="Fees")

    _company_massar_uniq = models.Constraint(
        "UNIQUE(company_id, massar_code)", "This Massar code is already used by another pupil.",
    )

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if vals.get("massar_code"):
                vals["massar_code"] = normalize_massar(vals["massar_code"])
        return super().create(vals_list)

    def write(self, vals):
        if vals.get("massar_code"):
            vals["massar_code"] = normalize_massar(vals["massar_code"])
        return super().write(vals)

    @api.constrains("massar_code", "scholarship", "class_id")
    def _check_values(self):
        for student in self:
            if student.massar_code and not valid_massar(student.massar_code):
                raise ValidationError(self.env._("A Massar code is a letter followed by nine digits, e.g. G134567890."))
            if not 0 <= student.scholarship <= 100:
                raise ValidationError(self.env._("The scholarship must be between 0% and 100%."))
            if student.class_id and student.class_id.company_id != student.company_id:
                raise ValidationError(self.env._("The class belongs to another company."))

    def action_leave(self, leave_date=None):
        for student in self:
            if student.state == "left":
                raise UserError(self.env._("This pupil has already left."))
        self.write({"state": "left", "leave_date": leave_date or fields.Date.context_today(self)})

    def action_reenrol(self):
        self.write({"state": "enrolled", "leave_date": False})
