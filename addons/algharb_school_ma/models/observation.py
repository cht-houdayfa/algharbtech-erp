from odoo import api, fields, models

# The school's default kinds of observation (code, icon, polarity, what the family is told).
DEFAULT_CATEGORIES = [
    ("participation", "✋", "positive", "digest"),
    ("good_answer", "⭐", "positive", "digest"),
    ("homework_missing", "📘", "negative", "threshold"),
    ("materials_missing", "🎒", "negative", "threshold"),
    ("behaviour", "⚠️", "negative", "threshold"),
]


class AlgharbSchoolObsCategory(models.Model):
    """A kind of quick observation a teacher records during a lesson. Never a mark: observations stay apart from the
    official /20 marks."""
    _name = "algharb.school.obs.category"
    _description = "Observation Kind"
    _order = "sequence, id"

    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    code = fields.Char(string="Code", help="Set on the school's default kinds, whose names are translated.")
    name = fields.Char(string="Name", help="The school's own name; empty for a default kind (translated name).")
    icon = fields.Char(string="Icon", default="•")
    polarity = fields.Selection([("positive", "Positive"), ("negative", "Negative"), ("neutral", "Neutral")],
                                string="Kind", required=True, default="positive")
    notify = fields.Selection([("digest", "In the weekly summary"), ("threshold", "When repeated"),
                               ("never", "Never")], string="Family", required=True, default="digest")
    threshold_count = fields.Integer(string="Times", default=3)
    threshold_days = fields.Integer(string="Within (days)", default=14)
    sequence = fields.Integer(default=10)
    active = fields.Boolean(default=True)

    _company_code_uniq = models.Constraint("UNIQUE(company_id, code)", "This kind of observation already exists.")

    def _label(self):
        """The name in the user's language: the school's own, or the default kind's translated one."""
        self.ensure_one()
        if self.name:
            return self.name
        _ = self.env._
        return {
            "participation": _("Participation"), "good_answer": _("Good answer"),
            "homework_missing": _("Homework not done"), "materials_missing": _("Materials forgotten"),
            "behaviour": _("Behaviour"),
        }.get(self.code, self.code or "")

    @api.model
    def _algharb_for(self, company):
        """The school's kinds, the defaults made the first time."""
        cats = self.sudo().with_context(active_test=False).search([("company_id", "=", company.id)])
        if not cats:
            cats = self.sudo().create([{"company_id": company.id, "code": code, "icon": icon, "polarity": pol,
                                        "notify": notify, "sequence": i * 10}
                                       for i, (code, icon, pol, notify) in enumerate(DEFAULT_CATEGORIES, 1)])
        return cats


class AlgharbSchoolObservation(models.Model):
    """A quick observation of a pupil during a lesson (participation, homework not done...), recorded on the teacher's
    phone in one tap; may be sent later from a phone without signal."""
    _name = "algharb.school.observation"
    _description = "Pupil Observation"
    _order = "date desc, id desc"

    company_id = fields.Many2one(related="class_id.company_id", store=True, index=True)
    student_id = fields.Many2one("algharb.student", string="Pupil", required=True, ondelete="cascade", index=True)
    class_id = fields.Many2one("algharb.school.class", string="Class", required=True, ondelete="cascade", index=True)
    subject_id = fields.Many2one("algharb.school.subject", string="Subject", ondelete="set null")
    teacher_id = fields.Many2one("algharb.school.teacher", string="Teacher", ondelete="set null")
    user_id = fields.Many2one("res.users", string="Recorded by", default=lambda self: self.env.user, ondelete="set null")
    date = fields.Date(string="Date", required=True, index=True)
    category_id = fields.Many2one("algharb.school.obs.category", string="Kind", required=True, ondelete="restrict",
                                  index=True)
    note = fields.Char(string="Note")
    inform_family = fields.Boolean(string="Tell the Family",
                                   help="The teacher asked for the family to be told (with the note).")
    family_notified = fields.Boolean(string="Family Told", copy=False)
    request_id = fields.Char(string="Sending", copy=False, index=True)
    taken_at = fields.Datetime(string="Taken At")
