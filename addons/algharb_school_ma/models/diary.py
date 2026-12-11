from odoo import api, fields, models
from odoo.exceptions import ValidationError

AUDIENCES = [("school", "Whole School"), ("level", "Level"), ("class", "Class")]


class AlgharbSchoolDiary(models.Model):
    """The class diary (cahier de textes): what was done in a lesson and the homework set, one entry per class,
    subject and day. Teachers write it for their own classes and subjects; families read it."""
    _name = "algharb.school.diary"
    _description = "Class Diary Entry"
    _order = "date desc, class_id, subject_id"

    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    class_id = fields.Many2one("algharb.school.class", string="Class", required=True, ondelete="cascade", index=True)
    subject_id = fields.Many2one("algharb.school.subject", string="Subject", required=True, ondelete="restrict")
    year_id = fields.Many2one(related="class_id.year_id", store=True, string="School Year")
    date = fields.Date(string="Lesson Date", required=True, index=True)
    content = fields.Text(string="Lesson Content")
    homework = fields.Text(string="Homework")
    due_date = fields.Date(string="Homework Due", index=True)
    teacher_id = fields.Many2one("algharb.school.teacher", string="Teacher", ondelete="set null")
    author_id = fields.Many2one("res.users", string="Written by", default=lambda self: self.env.user, ondelete="set null")

    _class_subject_day_uniq = models.Constraint(
        "UNIQUE(class_id, subject_id, date)", "One diary entry per class, subject and day.")

    @api.constrains("date", "due_date", "content", "homework", "class_id", "subject_id")
    def _check_entry(self):
        for entry in self:
            if not (entry.content or "").strip() and not (entry.homework or "").strip():
                raise ValidationError(self.env._("Write the lesson content or the homework."))
            if entry.due_date and entry.due_date < entry.date:
                raise ValidationError(self.env._("The homework is due on or after the lesson."))
            if entry.subject_id.level_id != entry.class_id.level_id:
                raise ValidationError(self.env._("Choose a subject of this class's level."))


class AlgharbSchoolAnnouncement(models.Model):
    """A notice from the school to families: the whole school, one level of the year or one class."""
    _name = "algharb.school.announcement"
    _description = "School Announcement"
    _order = "create_date desc, id desc"

    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    title = fields.Char(required=True)
    body = fields.Text(required=True)
    audience = fields.Selection(AUDIENCES, required=True, default="school")
    year_id = fields.Many2one("algharb.school.year", string="School Year", ondelete="cascade")
    level_id = fields.Many2one("algharb.school.level", string="Level", ondelete="cascade")
    class_id = fields.Many2one("algharb.school.class", string="Class", ondelete="cascade", index=True)
    author_id = fields.Many2one("res.users", string="Posted by", default=lambda self: self.env.user, ondelete="set null")
    teacher_id = fields.Many2one("algharb.school.teacher", string="Teacher", ondelete="set null")
    emailed = fields.Integer(string="Families Emailed", readonly=True)

    @api.constrains("audience", "level_id", "class_id", "year_id")
    def _check_audience(self):
        for notice in self:
            if notice.audience == "level" and not (notice.level_id and notice.year_id):
                raise ValidationError(self.env._("Choose the level."))
            if notice.audience == "class" and not notice.class_id:
                raise ValidationError(self.env._("Choose the class."))

    def _algharb_pupils(self):
        """Enrolled pupils the notice is for."""
        self.ensure_one()
        Student = self.env["algharb.student"].sudo()
        domain = [("company_id", "=", self.company_id.id), ("state", "=", "enrolled")]
        if self.audience == "class":
            domain.append(("class_id", "=", self.class_id.id))
        elif self.audience == "level":
            domain += [("class_id.level_id", "=", self.level_id.id), ("class_id.year_id", "=", self.year_id.id)]
        else:
            year = self.year_id or self.env["algharb.school.year"].with_company(self.company_id)._current()
            domain.append(("class_id.year_id", "=", year.id))
        return Student.search(domain)


class AlgharbSchoolMessage(models.Model):
    """One message of the conversation between a family (its guardian) and the school's office."""
    _name = "algharb.school.message"
    _description = "Family Message"
    _order = "create_date, id"

    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    guardian_id = fields.Many2one("res.partner", string="Family", required=True, ondelete="cascade", index=True)
    student_id = fields.Many2one("algharb.student", string="About", ondelete="set null")
    author = fields.Selection([("family", "Family"), ("school", "School")], required=True)
    author_id = fields.Many2one("res.users", string="Written by", default=lambda self: self.env.user, ondelete="set null")
    body = fields.Text(required=True)
    read_by_school = fields.Boolean(default=False, index=True)
    read_by_family = fields.Boolean(default=False, index=True)
