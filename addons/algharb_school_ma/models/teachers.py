from odoo import api, fields, models
from odoo.exceptions import ValidationError

from ..lib.school import clashes, format_time, valid_lesson

WEEKDAYS = [("0", "Monday"), ("1", "Tuesday"), ("2", "Wednesday"), ("3", "Thursday"), ("4", "Friday"), ("5", "Saturday")]


class AlgharbSchoolTeacher(models.Model):
    """A teacher of the school. With a login, the teacher signs in to the teachers' area of the web frontend:
    their timetable, the roll call and the marks of the classes and subjects they teach, nothing else."""
    _name = "algharb.school.teacher"
    _description = "Teacher"
    _order = "name"

    name = fields.Char(string="Name", required=True)
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    user_id = fields.Many2one("res.users", string="Login", ondelete="set null", index=True, copy=False)
    phone = fields.Char(string="Phone")
    email = fields.Char(string="Email")
    specialty = fields.Char(string="Subjects Taught", help="e.g. Mathematics, Physics")
    weekly_hours = fields.Float(string="Contract Hours per Week", help="Leave empty for no limit.")
    active = fields.Boolean(default=True)
    note = fields.Text(string="Note")
    assignment_ids = fields.One2many("algharb.school.assignment", "teacher_id", string="Classes Taught")
    slot_ids = fields.One2many("algharb.school.slot", "teacher_id", string="Lessons")

    _user_uniq = models.Constraint("UNIQUE(user_id)", "This login already belongs to another teacher.")

    @api.constrains("weekly_hours")
    def _check_hours(self):
        if any(t.weekly_hours < 0 or t.weekly_hours > 60 for t in self):
            raise ValidationError(self.env._("Weekly hours are between 0 and 60."))


class AlgharbSchoolRoom(models.Model):
    _name = "algharb.school.room"
    _description = "Classroom"
    _order = "name"

    name = fields.Char(string="Room", required=True, help="e.g. Room 4, Science lab")
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    capacity = fields.Integer(string="Seats")
    active = fields.Boolean(default=True)

    _company_name_uniq = models.Constraint("UNIQUE(company_id, name)", "This room already exists.")


class AlgharbSchoolAssignment(models.Model):
    """Who teaches a subject to a class, and for how many hours a week."""
    _name = "algharb.school.assignment"
    _description = "Teaching Assignment"
    _order = "class_id, subject_id"

    class_id = fields.Many2one("algharb.school.class", string="Class", required=True, ondelete="cascade", index=True)
    subject_id = fields.Many2one("algharb.school.subject", string="Subject", required=True, ondelete="cascade", index=True)
    teacher_id = fields.Many2one("algharb.school.teacher", string="Teacher", required=True, ondelete="restrict", index=True)
    company_id = fields.Many2one(related="class_id.company_id", store=True, index=True)
    year_id = fields.Many2one(related="class_id.year_id", store=True, index=True)
    hours = fields.Float(string="Hours per Week", default=0)

    _class_subject_uniq = models.Constraint("UNIQUE(class_id, subject_id)", "A subject of a class has one teacher.")

    @api.constrains("class_id", "subject_id", "teacher_id", "hours")
    def _check(self):
        for a in self:
            if a.subject_id.level_id != a.class_id.level_id:
                raise ValidationError(self.env._("%s is not a subject of this class's level.", a.subject_id.name))
            if a.teacher_id.company_id != a.class_id.company_id:
                raise ValidationError(self.env._("This teacher belongs to another school."))
            if not 0 <= a.hours <= 40:
                raise ValidationError(self.env._("Weekly hours are between 0 and 40."))


class AlgharbSchoolSlot(models.Model):
    """A weekly lesson of the timetable: a class, a subject, its teacher and room, a weekday and hours.
    A class, a teacher or a room never has two lessons at the same time in a school year."""
    _name = "algharb.school.slot"
    _description = "Lesson"
    _order = "weekday, start, class_id"

    class_id = fields.Many2one("algharb.school.class", string="Class", required=True, ondelete="cascade", index=True)
    year_id = fields.Many2one(related="class_id.year_id", store=True, index=True)
    company_id = fields.Many2one(related="class_id.company_id", store=True, index=True)
    subject_id = fields.Many2one("algharb.school.subject", string="Subject", required=True, ondelete="cascade")
    teacher_id = fields.Many2one("algharb.school.teacher", string="Teacher", ondelete="set null", index=True)
    room_id = fields.Many2one("algharb.school.room", string="Room", ondelete="set null", index=True)
    weekday = fields.Selection(WEEKDAYS, string="Day", required=True)
    start = fields.Float(string="Start", required=True)
    end = fields.Float(string="End", required=True)

    @api.depends("subject_id", "start", "end")
    def _compute_display_name(self):
        for slot in self:
            slot.display_name = f"{slot.subject_id.name or ''} {format_time(slot.start)}-{format_time(slot.end)}"

    def _clash_message(self, other, who, own_class=False):
        values = {"who": who, "subject": other.subject_id.name, "start": format_time(other.start), "end": format_time(other.end),
                  "day": dict(other._fields["weekday"]._description_selection(self.env))[other.weekday], "class": other.class_id.name}
        if own_class:
            return self.env._("%(who)s already has %(subject)s on %(day)s from %(start)s to %(end)s.", **values)
        return self.env._("%(who)s already has %(subject)s with %(class)s on %(day)s from %(start)s to %(end)s.", **values)

    @api.constrains("class_id", "subject_id", "teacher_id", "room_id", "weekday", "start", "end")
    def _check_slot(self):
        for slot in self:
            if not valid_lesson(slot.start, slot.end):
                raise ValidationError(self.env._(
                    "A lesson starts and ends between 07:00 and 20:00 and lasts from 15 minutes to 4 hours."))
            if slot.subject_id.level_id != slot.class_id.level_id:
                raise ValidationError(self.env._("%s is not a subject of this class's level.", slot.subject_id.name))
            if slot.teacher_id and slot.teacher_id.company_id != slot.company_id:
                raise ValidationError(self.env._("This teacher belongs to another school."))
            if slot.room_id and slot.room_id.company_id != slot.company_id:
                raise ValidationError(self.env._("This room belongs to another school."))
            # sudo: a clash with a lesson the user cannot read still counts.
            same_day = self.sudo().search([("id", "!=", slot.id), ("year_id", "=", slot.year_id.id),
                                           ("weekday", "=", slot.weekday)])
            checks = [(same_day.filtered(lambda s: s.class_id == slot.class_id), slot.class_id.name, True)]
            if slot.teacher_id:
                checks.append((same_day.filtered(lambda s: s.teacher_id == slot.teacher_id), slot.teacher_id.name, False))
            if slot.room_id:
                checks.append((same_day.filtered(lambda s: s.room_id == slot.room_id), slot.room_id.name, False))
            for others, who, own in checks:
                hit = clashes((slot.weekday, slot.start, slot.end), [(o.weekday, o.start, o.end, o) for o in others])
                if hit:
                    raise ValidationError(slot._clash_message(hit[0][3], who, own))


class AlgharbSchoolClass(models.Model):
    _inherit = "algharb.school.class"

    main_teacher_id = fields.Many2one("algharb.school.teacher", string="Main Teacher (record)", ondelete="set null",
                                      help="Takes the class's roll call. Its name replaces the main teacher's text.")
    assignment_ids = fields.One2many("algharb.school.assignment", "class_id", string="Teachers")
    slot_ids = fields.One2many("algharb.school.slot", "class_id", string="Timetable")
    room_id = fields.Many2one("algharb.school.room", string="Usual Room", ondelete="set null")


class AlgharbSchoolSubject(models.Model):
    _inherit = "algharb.school.subject"

    assignment_ids = fields.One2many("algharb.school.assignment", "subject_id", string="Teachers")


class ResUsers(models.Model):
    _inherit = "res.users"

    algharb_teacher_ids = fields.One2many("algharb.school.teacher", "user_id", string="Teacher Records")

    def _algharb_frontend_area(self):
        """Teachers who are not office staff land in the teachers' area of the frontend."""
        area = super()._algharb_frontend_area()
        if not area and self.has_group("algharb_school_ma.group_school_teacher") \
                and not self.has_group("algharb_school_ma.group_school_user"):
            return "teacher"
        return area
