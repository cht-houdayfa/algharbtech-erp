from odoo import api, fields, models
from odoo.exceptions import ValidationError

KINDS = [("test", "Class Test"), ("exam", "Exam"), ("oral", "Oral Test")]


def term_of(day):
    """The first term runs until the end of January (as the marks)."""
    return "1" if day.month >= 8 or day.month == 1 else "2"


class AlgharbSchoolExam(models.Model):
    """A class test or exam on the calendar: which class and subject, when, and which of the term's marks (1-4) it
    gives. Teachers plan their own subjects' tests; the families see what is coming."""
    _name = "algharb.school.exam"
    _description = "Class Test or Exam"
    _order = "date, start, class_id"

    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    class_id = fields.Many2one("algharb.school.class", string="Class", required=True, ondelete="cascade", index=True)
    subject_id = fields.Many2one("algharb.school.subject", string="Subject", required=True, ondelete="restrict")
    year_id = fields.Many2one(related="class_id.year_id", store=True, string="School Year")
    kind = fields.Selection(KINDS, string="Kind", required=True, default="test")
    date = fields.Date(string="Date", required=True, index=True)
    start = fields.Float(string="Start Time")
    duration = fields.Integer(string="Duration (minutes)", default=60)
    term = fields.Selection([("1", "First Term"), ("2", "Second Term")], string="Term", compute="_compute_term", store=True)
    test = fields.Integer(string="Mark Number", default=1, help="Which of the term's marks (1 to 4) this test gives.")
    topics = fields.Text(string="What to Revise")
    teacher_id = fields.Many2one("algharb.school.teacher", string="Teacher", ondelete="set null")
    author_id = fields.Many2one("res.users", string="Planned by", default=lambda self: self.env.user, ondelete="set null")

    _class_subject_term_test_uniq = models.Constraint(
        "UNIQUE(class_id, subject_id, term, test)", "This mark of the term already has its test for the class and subject.")

    @api.depends("date")
    def _compute_term(self):
        for exam in self:
            exam.term = term_of(exam.date) if exam.date else False

    @api.constrains("date", "start", "duration", "test", "class_id", "subject_id")
    def _check_exam(self):
        for exam in self:
            if exam.subject_id.level_id != exam.class_id.level_id:
                raise ValidationError(self.env._("Choose a subject of this class's level."))
            year = exam.class_id.year_id
            if not year.date_start <= exam.date <= year.date_end:
                raise ValidationError(self.env._("The date is outside the school year."))
            if not 1 <= exam.test <= 4:
                raise ValidationError(self.env._("A term has marks 1 to 4."))
            if not 0 <= exam.start < 24 or not 0 < exam.duration <= 480:
                raise ValidationError(self.env._("Check the time and the duration."))
