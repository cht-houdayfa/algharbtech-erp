from odoo import api, fields, models
from odoo.exceptions import ValidationError

DAY_FIELDS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")


class AlgharbAttendanceSchedule(models.Model):
    _name = "algharb.attendance.schedule"
    _description = "Working hours"
    _order = "is_default desc, name"

    name = fields.Char(required=True)
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    start_hour = fields.Float("Starts at", required=True, default=8.5)
    end_hour = fields.Float("Ends at", required=True, default=17.5,
                            help="An end before the start is the next morning (night shift).")
    break_minutes = fields.Integer("Break (minutes)", default=60)
    grace_minutes = fields.Integer("Tolerated lateness (minutes)", default=10)
    mon = fields.Boolean("Monday", default=True)
    tue = fields.Boolean("Tuesday", default=True)
    wed = fields.Boolean("Wednesday", default=True)
    thu = fields.Boolean("Thursday", default=True)
    fri = fields.Boolean("Friday", default=True)
    sat = fields.Boolean("Saturday")
    sun = fields.Boolean("Sunday")
    is_default = fields.Boolean("Default for the company")
    active = fields.Boolean(default=True)

    @api.constrains("start_hour", "end_hour", "break_minutes", "grace_minutes")
    def _check_hours(self):
        for schedule in self:
            if not (0 <= schedule.start_hour < 24 and 0 <= schedule.end_hour <= 24):
                raise ValidationError(self.env._("Hours go from 00:00 to 24:00."))
            length = (schedule.end_hour - schedule.start_hour) % 24 * 60
            if not length or not 0 <= schedule.break_minutes < length or not 0 <= schedule.grace_minutes <= 240:
                raise ValidationError(self.env._("These working hours, break or tolerance do not fit together."))

    @api.constrains("is_default", "company_id", "active")
    def _check_default(self):
        for schedule in self.filtered(lambda s: s.is_default and s.active):
            if self.search_count([("company_id", "=", schedule.company_id.id), ("is_default", "=", True)]) > 1:
                raise ValidationError(self.env._("The company already has default working hours."))

    def _algharb_values(self):
        if not self:
            return None
        self.ensure_one()
        return {"start": self.start_hour, "end": self.end_hour, "break": self.break_minutes,
                "grace": self.grace_minutes, "days": {i for i, f in enumerate(DAY_FIELDS) if self[f]}}

    def _algharb_row(self):
        self.ensure_one()
        return {"id": self.id, "name": self.name, "start": self.start_hour, "end": self.end_hour,
                "break": self.break_minutes, "grace": self.grace_minutes,
                "days": [i for i, f in enumerate(DAY_FIELDS) if self[f]], "default": self.is_default}
