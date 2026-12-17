from datetime import timedelta

from odoo import api, fields, models
from odoo.exceptions import ValidationError

KINDS = [("public", "Public Holiday"), ("vacation", "School Break"), ("closure", "School Closed"),
         ("event", "School Event")]


class AlgharbSchoolCalendar(models.Model):
    """A day or a span of days in the school's calendar: a public holiday, a school break or an exceptional closure
    (no lessons, rolls, meals or tests, and a teacher's absence has nothing to cover), or an event the school stays
    open for (meeting, ceremony, trip). Levels empty: the whole school."""
    _name = "algharb.school.calendar"
    _description = "School Calendar Day"
    _order = "date_from, id"

    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    name = fields.Char(string="Name", required=True, translate=True)
    kind = fields.Selection(KINDS, string="Kind", required=True, default="vacation")
    date_from = fields.Date(string="From", required=True, index=True)
    date_to = fields.Date(string="To", required=True, index=True)
    level_ids = fields.Many2many("algharb.school.level", string="Levels",
                                 help="Only these levels. Empty: the whole school.")
    estimated = fields.Boolean(string="Date to Confirm",
                               help="Religious holidays follow the moon sighting: the date may move by a day.")
    note = fields.Char(string="Note")
    official_key = fields.Char(string="Official Holiday", readonly=True,
                               help="Set on days loaded from the official calendar, so loading again adds no copy.")
    closed = fields.Boolean(string="No Lessons", compute="_compute_closed", store=True, index=True)

    @api.depends("kind")
    def _compute_closed(self):
        for r in self:
            r.closed = r.kind != "event"

    @api.constrains("date_from", "date_to")
    def _check_dates(self):
        for r in self:
            if r.date_to < r.date_from:
                raise ValidationError(self.env._("The last day comes before the first one."))
            if (r.date_to - r.date_from).days > 92:
                raise ValidationError(self.env._("A calendar entry lasts three months at most."))

    @api.model
    def _algharb_domain(self, start, end, level=None, closed=True):
        domain = [("company_id", "=", self.env.company.id), ("date_from", "<=", end), ("date_to", ">=", start)]
        if closed is not None:
            domain.append(("closed", "=", closed))
        if level is not None:
            domain += ["|", ("level_ids", "=", False), ("level_ids", "in", level.ids)] if level else [("level_ids", "=", False)]
        return domain

    @api.model
    def _algharb_closed_days(self, start, end, level=None):
        """{day: name} of the days without lessons between start and end for a level (None: any level; an empty
        level record: whole-school closures only)."""
        out = {}
        for r in self.sudo().search(self._algharb_domain(start, end, level)):
            day = max(r.date_from, start)
            while day <= min(r.date_to, end):
                out.setdefault(day, r.name)
                day += timedelta(days=1)
        return out

    @api.model
    def _algharb_closed_on(self, day, level=None):
        """The name of what closes the school (for that level) on day, or False."""
        return self._algharb_closed_days(day, day, level).get(day, False)
