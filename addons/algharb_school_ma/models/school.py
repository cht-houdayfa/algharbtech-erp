from datetime import date, timedelta

from odoo import api, fields, models
from odoo.exceptions import ValidationError

from ..lib.school import school_months

CYCLES = [("preschool", "Preschool"), ("primary", "Primary"), ("middle", "Middle school"), ("high", "High school")]


class AlgharbSchoolYear(models.Model):
    _name = "algharb.school.year"
    _description = "School Year"
    _order = "date_start desc"

    name = fields.Char(string="Name", required=True, help="e.g. 2026-2027")
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    date_start = fields.Date(string="Start", required=True)
    date_end = fields.Date(string="End", required=True)
    class_ids = fields.One2many("algharb.school.class", "year_id", string="Classes")

    @api.constrains("date_start", "date_end", "company_id")
    def _check_dates(self):
        for year in self:
            if year.date_end <= year.date_start:
                raise ValidationError(self.env._("The school year must end after it starts."))
            overlap = self.search_count([
                ("id", "!=", year.id), ("company_id", "=", year.company_id.id),
                ("date_start", "<=", year.date_end), ("date_end", ">=", year.date_start),
            ])
            if overlap:
                raise ValidationError(self.env._("School years of a company cannot overlap."))

    def _months(self):
        self.ensure_one()
        return school_months(self.date_start, self.date_end)

    def _term_dates(self, term):
        """Moroccan school years have two terms: the first ends on 31 January."""
        self.ensure_one()
        split = date(self.date_start.year + (self.date_start.month > 1), 1, 31)
        if not self.date_start < split < self.date_end:
            split = self.date_start + (self.date_end - self.date_start) / 2
        return (self.date_start, split) if str(term) == "1" else (split + timedelta(days=1), self.date_end)

    @api.model
    def _current(self, on=None):
        on = on or fields.Date.context_today(self)
        year = self.search([("company_id", "=", self.env.company.id), ("date_start", "<=", on), ("date_end", ">=", on)], limit=1)
        return year or self.search([("company_id", "=", self.env.company.id), ("date_start", ">", on)], order="date_start", limit=1) \
            or self.search([("company_id", "=", self.env.company.id)], limit=1)


class AlgharbSchoolLevel(models.Model):
    _name = "algharb.school.level"
    _description = "School Level"
    _order = "sequence, id"

    name = fields.Char(string="Name", required=True, translate=True)
    sequence = fields.Integer(default=10)
    active = fields.Boolean(default=True)
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    currency_id = fields.Many2one(related="company_id.currency_id")
    cycle = fields.Selection(CYCLES, string="Cycle", required=True, default="primary")
    tuition = fields.Monetary(string="Monthly Tuition", required=True)
    registration = fields.Monetary(string="Yearly Registration Fee")
    insurance = fields.Monetary(
        string="Yearly Insurance Fee", help="Billed once a year apart from the registration; not billed while it is zero.")

    @api.constrains("tuition", "registration", "insurance")
    def _check_fees(self):
        if any(level.tuition < 0 or level.registration < 0 or level.insurance < 0 for level in self):
            raise ValidationError(self.env._("Fees cannot be negative."))


class AlgharbSchoolClass(models.Model):
    _name = "algharb.school.class"
    _description = "Class"
    _order = "year_id desc, level_sequence, name"

    name = fields.Char(string="Name", required=True, help="e.g. CE1-A")
    year_id = fields.Many2one("algharb.school.year", string="School Year", required=True, ondelete="restrict", index=True)
    level_id = fields.Many2one("algharb.school.level", string="Level", required=True, ondelete="restrict")
    level_sequence = fields.Integer(related="level_id.sequence", store=True)
    company_id = fields.Many2one(related="year_id.company_id", store=True, index=True)
    capacity = fields.Integer(string="Capacity", default=30)
    teacher = fields.Char(string="Main Teacher")
    student_ids = fields.One2many("algharb.student", "class_id", string="Pupils")
    student_count = fields.Integer(compute="_compute_student_count", string="Pupils Enrolled")

    _year_name_uniq = models.Constraint("UNIQUE(year_id, name)", "Class names are unique in a school year.")

    @api.depends("student_ids.state")
    def _compute_student_count(self):
        for cls in self:
            cls.student_count = len(cls.student_ids.filtered(lambda s: s.state == "enrolled"))

    @api.constrains("capacity")
    def _check_capacity(self):
        if any(c.capacity < 0 for c in self):
            raise ValidationError(self.env._("The capacity cannot be negative."))
