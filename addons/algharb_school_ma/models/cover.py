from datetime import timedelta

from odoo import api, fields, models
from odoo.exceptions import ValidationError

from ..lib.school import format_time

REASONS = [("sick", "Sick Leave"), ("training", "Training"), ("official", "Official Duty"), ("personal", "Personal Leave"),
           ("other", "Other")]
STATES = [("covered", "Covered by a Substitute"), ("study", "Supervised Study"), ("cancelled", "Cancelled")]


def days_between(start, end):
    """School days (Monday to Saturday) from start to end, both included."""
    day = start
    while day <= end:
        if day.weekday() <= 5:
            yield day
        day += timedelta(days=1)


class AlgharbSchoolTeacherAbsence(models.Model):
    """A teacher away from school for whole days, or for part of one day. The lessons of the timetable it hits are
    covered by another teacher, turned into supervised study, or cancelled (and the families told)."""
    _name = "algharb.school.teacher.absence"
    _description = "Teacher Absence"
    _order = "date_from desc, id desc"

    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    teacher_id = fields.Many2one("algharb.school.teacher", string="Teacher", required=True, ondelete="cascade", index=True)
    date_from = fields.Date(string="From", required=True, index=True)
    date_to = fields.Date(string="To", required=True, index=True)
    partial = fields.Boolean(string="Part of the Day", help="Only between the start and end times, on a single day.")
    start = fields.Float(string="From Time")
    end = fields.Float(string="To Time")
    reason = fields.Selection(REASONS, string="Reason", required=True, default="sick")
    justified = fields.Boolean(string="Justified", help="A medical certificate or an authorisation was handed in.")
    note = fields.Char(string="Note")
    author_id = fields.Many2one("res.users", string="Recorded by", default=lambda self: self.env.user, ondelete="set null")
    cover_ids = fields.One2many("algharb.school.cover", "absence_id", string="Lessons")

    @api.constrains("date_from", "date_to", "partial", "start", "end")
    def _check_dates(self):
        for a in self:
            if a.date_to < a.date_from:
                raise ValidationError(self.env._("The end date is before the start date."))
            if (a.date_to - a.date_from).days > 366:
                raise ValidationError(self.env._("An absence lasts one year at most."))
            if a.partial and (a.date_to != a.date_from or not 0 <= a.start < a.end <= 24):
                raise ValidationError(self.env._("Part of a day is one day, with a start time before the end time."))

    @api.constrains("teacher_id", "date_from", "date_to")
    def _check_overlap(self):
        for a in self:
            if self.search_count([("id", "!=", a.id), ("teacher_id", "=", a.teacher_id.id), ("date_from", "<=", a.date_to),
                                  ("date_to", ">=", a.date_from)]):
                raise ValidationError(self.env._("This teacher already has an absence on these days."))

    def _hits_hours(self, start, end):
        """Whether hours of a day fall in the absence (all of them on whole days)."""
        self.ensure_one()
        return not self.partial or (start < self.end and end > self.start)

    def _lessons(self):
        """[(day, slot)] the absence takes the teacher away from, in the timetable of the school year of each day."""
        self.ensure_one()
        Year = self.env["algharb.school.year"].sudo()
        out = []
        slots = self.teacher_id.sudo().slot_ids
        Cal = self.env["algharb.school.calendar"].sudo().with_company(self.company_id)
        closed = {}
        for level in slots.class_id.level_id:
            closed[level.id] = Cal._algharb_closed_days(self.date_from, self.date_to, level)
        for day in days_between(self.date_from, self.date_to):
            year = Year.with_company(self.company_id)._current(day)
            if not year or not year.date_start <= day <= year.date_end:
                continue
            for slot in slots.filtered(lambda s, y=year, d=day: s.year_id == y and s.weekday == str(d.weekday())):
                if day in closed.get(slot.class_id.level_id.id, {}):
                    continue  # holiday or school break: no lesson to cover
                if self._hits_hours(slot.start, slot.end):
                    out.append((day, slot))
        return sorted(out, key=lambda x: (x[0], x[1].start))


class AlgharbSchoolCover(models.Model):
    """What happens to one lesson a teacher misses: a substitute teaches it, it becomes supervised study, or it is
    cancelled. A lesson without a record is still to be decided."""
    _name = "algharb.school.cover"
    _description = "Lesson Cover"
    _order = "date, start"

    absence_id = fields.Many2one("algharb.school.teacher.absence", string="Absence", required=True, ondelete="cascade",
                                 index=True)
    company_id = fields.Many2one(related="absence_id.company_id", store=True, index=True)
    slot_id = fields.Many2one("algharb.school.slot", string="Lesson", required=True, ondelete="cascade", index=True)
    date = fields.Date(string="Date", required=True, index=True)
    class_id = fields.Many2one(related="slot_id.class_id", store=True, index=True)
    subject_id = fields.Many2one(related="slot_id.subject_id", store=True)
    start = fields.Float(related="slot_id.start", store=True)
    end = fields.Float(related="slot_id.end", store=True)
    state = fields.Selection(STATES, string="Decision", required=True, default="covered")
    substitute_id = fields.Many2one("algharb.school.teacher", string="Substitute", ondelete="set null", index=True)
    note = fields.Char(string="Note")

    _slot_date_uniq = models.Constraint("UNIQUE(slot_id, date)", "This lesson already has its decision.")

    def _compute_display_name(self):
        for c in self:
            c.display_name = f"{c.slot_id.subject_id.name or ''} {c.date} {format_time(c.start)}"

    @api.constrains("state", "substitute_id", "slot_id", "date")
    def _check_substitute(self):
        for c in self:
            if c.state == "covered" and not c.substitute_id:
                raise ValidationError(self.env._("Choose the substitute teacher."))
            if c.substitute_id and c.substitute_id == c.absence_id.teacher_id:
                raise ValidationError(self.env._("The substitute is the absent teacher."))
            if c.substitute_id and c.substitute_id._algharb_busy(c.date, c.start, c.end, except_cover=c):
                raise ValidationError(self.env._("%s is not free at that time.", c.substitute_id.name))


class AlgharbSchoolTeacher(models.Model):
    _inherit = "algharb.school.teacher"

    def _algharb_busy(self, day, start, end, except_cover=None):
        """Teaching their own lesson, covering another one, or away at that time of the day."""
        self.ensure_one()
        year = self.env["algharb.school.year"].sudo().with_company(self.company_id)._current(day)
        own = self.sudo().slot_ids.filtered(lambda s: s.year_id == year and s.weekday == str(day.weekday())
                                            and s.start < end and s.end > start) if year else False
        if own:
            return True
        covers = self.env["algharb.school.cover"].sudo().search([
            ("substitute_id", "=", self.id), ("date", "=", day), ("start", "<", end), ("end", ">", start),
            ("id", "!=", except_cover.id if except_cover else 0)])
        if covers:
            return True
        away = self.env["algharb.school.teacher.absence"].sudo().search([
            ("teacher_id", "=", self.id), ("date_from", "<=", day), ("date_to", ">=", day)])
        return any(a._hits_hours(start, end) for a in away)

