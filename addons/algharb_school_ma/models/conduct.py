from odoo import api, fields, models
from odoo.exceptions import ValidationError

INCIDENT_KINDS = [("behaviour", "Disruptive Behaviour"), ("disrespect", "Disrespect"), ("violence", "Violence"),
                  ("cheating", "Cheating"), ("phone", "Mobile Phone"), ("damage", "Damage to Property"),
                  ("uniform", "Dress Code"), ("other", "Other")]
# The graded measures of Moroccan schools' internal regulations, lightest first.
MEASURES = [("note", "Note to the Family"), ("warning", "Warning"), ("formal_warning", "Formal Warning"),
            ("reprimand", "Reprimand"), ("exclusion", "Temporary Exclusion"), ("council", "Referred to the Discipline Council")]
INCIDENT_STATES = [("reported", "Reported"), ("decided", "Decided"), ("dismissed", "Dismissed")]
EXIT_REASONS = [("medical", "Health"), ("family", "Family Reason"), ("appointment", "Appointment"), ("other", "Other")]
RELATIONS = [("father", "Father"), ("mother", "Mother"), ("guardian", "Legal Guardian"), ("relative", "Relative"),
             ("other", "Other Authorised Person")]
CARE_ACTIONS = [("returned", "Back to Class"), ("rest", "Rested at the Infirmary"), ("parents_called", "Family Called"),
                ("sent_home", "Sent Home"), ("emergency", "Emergency Services Called")]


class AlgharbSchoolIncident(models.Model):
    """A breach of the school rules. A teacher or the office reports it; only the office decides the measure, and the
    family sees it once decided."""
    _name = "algharb.school.incident"
    _description = "Discipline Incident"
    _order = "date desc, id desc"

    company_id = fields.Many2one(related="student_id.company_id", store=True, index=True)
    student_id = fields.Many2one("algharb.student", string="Pupil", required=True, ondelete="cascade", index=True)
    class_id = fields.Many2one("algharb.school.class", string="Class", ondelete="set null", index=True)
    date = fields.Date(string="Date", required=True, default=fields.Date.context_today, index=True)
    kind = fields.Selection(INCIDENT_KINDS, string="Kind", required=True, default="behaviour")
    description = fields.Text(string="What Happened", required=True)
    reported_by = fields.Many2one("res.users", string="Reported by", default=lambda self: self.env.user, ondelete="set null")
    state = fields.Selection(INCIDENT_STATES, string="Status", required=True, default="reported", index=True)
    measure = fields.Selection(MEASURES, string="Measure")
    exclusion_from = fields.Date(string="Excluded from")
    exclusion_days = fields.Integer(string="Days of Exclusion")
    decision_note = fields.Text(string="Decision Note", help="Shown to the family.")
    decided_by = fields.Many2one("res.users", string="Decided by", ondelete="set null")
    decided_on = fields.Datetime(string="Decided on")

    @api.constrains("state", "measure", "exclusion_days", "exclusion_from")
    def _check_measure(self):
        for i in self:
            if i.state == "decided" and not i.measure:
                raise ValidationError(self.env._("Choose the measure."))
            if i.measure == "exclusion" and (not i.exclusion_from or not 1 <= i.exclusion_days <= 30):
                raise ValidationError(self.env._("A temporary exclusion needs its first day and 1 to 30 days."))


class AlgharbSchoolExit(models.Model):
    """A pupil leaving school during the day: why, who picked them up (and their ID card), who allowed it."""
    _name = "algharb.school.exit"
    _description = "Pupil Exit Permit"
    _order = "out_at desc, id desc"

    company_id = fields.Many2one(related="student_id.company_id", store=True, index=True)
    student_id = fields.Many2one("algharb.student", string="Pupil", required=True, ondelete="cascade", index=True)
    class_id = fields.Many2one("algharb.school.class", string="Class", ondelete="set null", index=True)
    out_at = fields.Datetime(string="Left at", required=True, default=fields.Datetime.now, index=True)
    back_at = fields.Datetime(string="Back at")
    reason = fields.Selection(EXIT_REASONS, string="Reason", required=True, default="family")
    note = fields.Char(string="Note")
    picked_by = fields.Char(string="Picked up by", required=True)
    relation = fields.Selection(RELATIONS, string="Relation", required=True, default="father")
    id_number = fields.Char(string="ID Card Number")
    authorised_by = fields.Many2one("res.users", string="Allowed by", default=lambda self: self.env.user, ondelete="set null")

    @api.constrains("out_at", "back_at")
    def _check_back(self):
        for e in self:
            if e.back_at and e.back_at < e.out_at:
                raise ValidationError(self.env._("The pupil cannot be back before leaving."))


class AlgharbSchoolInfirmary(models.Model):
    """A visit to the school's infirmary. The family sees the complaint and what was done; the care note stays with
    the office."""
    _name = "algharb.school.infirmary"
    _description = "Infirmary Visit"
    _order = "at desc, id desc"

    company_id = fields.Many2one(related="student_id.company_id", store=True, index=True)
    student_id = fields.Many2one("algharb.student", string="Pupil", required=True, ondelete="cascade", index=True)
    class_id = fields.Many2one("algharb.school.class", string="Class", ondelete="set null", index=True)
    at = fields.Datetime(string="When", required=True, default=fields.Datetime.now, index=True)
    complaint = fields.Char(string="Complaint", required=True)
    action = fields.Selection(CARE_ACTIONS, string="What Was Done", required=True, default="returned")
    care_note = fields.Text(string="Care Note (office only)")
    by_user = fields.Many2one("res.users", string="Seen by", default=lambda self: self.env.user, ondelete="set null")
