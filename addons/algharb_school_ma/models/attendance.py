from odoo import api, fields, models
from odoo.exceptions import ValidationError


class AlgharbSchoolRoll(models.Model):
    """The roll call of a class on a day: who was absent or late. Pupils not listed were present."""
    _name = "algharb.school.roll"
    _description = "Roll Call"
    _order = "date desc, class_id"

    class_id = fields.Many2one("algharb.school.class", string="Class", required=True, ondelete="cascade", index=True)
    date = fields.Date(string="Date", required=True, index=True)
    company_id = fields.Many2one(related="class_id.company_id", store=True, index=True)
    user_id = fields.Many2one("res.users", string="Taken by", default=lambda self: self.env.user)
    line_ids = fields.One2many("algharb.school.absence", "roll_id", string="Absences and Lateness")
    # A roll taken on a phone without signal is sent later: when it was taken (so an older one never replaces a newer
    # one) and the number of the sending (so the same one sent twice is applied once).
    taken_at = fields.Datetime(string="Taken At")
    request_id = fields.Char(string="Last Sending", copy=False)

    _class_date_uniq = models.Constraint("UNIQUE(class_id, date)", "The roll of a class is taken once a day.")


class AlgharbSchoolAbsence(models.Model):
    _name = "algharb.school.absence"
    _description = "Absence or Lateness"
    _order = "date desc, id desc"

    roll_id = fields.Many2one("algharb.school.roll", required=True, ondelete="cascade", index=True)
    student_id = fields.Many2one("algharb.student", string="Pupil", required=True, ondelete="cascade", index=True)
    date = fields.Date(related="roll_id.date", store=True, index=True)
    company_id = fields.Many2one(related="roll_id.company_id", store=True, index=True)
    kind = fields.Selection([("absent", "Absent"), ("late", "Late")], string="Kind", required=True, default="absent")
    justified = fields.Boolean(string="Justified")
    reason = fields.Char(string="Reason")

    _roll_student_uniq = models.Constraint("UNIQUE(roll_id, student_id)", "A pupil appears once on a roll.")

    @api.constrains("student_id", "roll_id")
    def _check_class(self):
        for line in self:
            if line.student_id.class_id != line.roll_id.class_id:
                raise ValidationError(self.env._("%s is not in this class.", line.student_id.name))
