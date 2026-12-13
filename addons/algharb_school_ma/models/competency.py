from datetime import timedelta

from odoo import api, fields, models
from odoo.exceptions import ValidationError

from .grades import TERMS

# Mastery levels, as in the ministry's pioneer schools (مدارس الريادة): not mastered, in progress, mastered.
LEVELS = [("1", "Not mastered"), ("2", "In progress"), ("3", "Mastered")]
MAX_PER_TERM = 12  # competencies of a subject in a term; the screens advise at most 8


class AlgharbSchoolCompetency(models.Model):
    """A competency of a subject at a level for a term (the grid the director publishes to the teachers). Its name is
    kept in each language."""
    _name = "algharb.school.competency"
    _description = "Competency"
    _order = "subject_id, term, sequence, id"

    subject_id = fields.Many2one("algharb.school.subject", string="Subject", required=True, ondelete="cascade", index=True)
    level_id = fields.Many2one(related="subject_id.level_id", store=True)
    company_id = fields.Many2one(related="subject_id.company_id", store=True, index=True)
    term = fields.Selection(TERMS, string="Term", required=True, default="1")
    code = fields.Char(string="Code", required=True)
    name = fields.Char(string="Competency", required=True, translate=True)
    sequence = fields.Integer(default=10)
    active = fields.Boolean(default=True)

    _subject_code_uniq = models.Constraint("UNIQUE(subject_id, term, code)", "This competency code already exists for the subject and term.")

    @api.constrains("subject_id", "term", "active")
    def _check_count(self):
        for comp in self.filtered("active"):
            if self.search_count([("subject_id", "=", comp.subject_id.id), ("term", "=", comp.term)]) > MAX_PER_TERM:
                raise ValidationError(self.env._("A subject has at most %s competencies in a term.", MAX_PER_TERM))


class AlgharbSchoolSubject(models.Model):
    _inherit = "algharb.school.subject"

    competency_ids = fields.One2many("algharb.school.competency", "subject_id", string="Competencies")
    competencies_published = fields.Boolean(
        string="Competencies Published", help="The teachers rate the pupils on the subject's competencies once published.")


class AlgharbSchoolMastery(models.Model):
    """A pupil's mastery of a competency in a school year, rated by the teacher (may be sent later from a phone without
    signal: the newest rating wins)."""
    _name = "algharb.school.mastery"
    _description = "Competency Mastery"

    student_id = fields.Many2one("algharb.student", string="Pupil", required=True, ondelete="cascade", index=True)
    competency_id = fields.Many2one("algharb.school.competency", string="Competency", required=True, ondelete="cascade",
                                    index=True)
    subject_id = fields.Many2one(related="competency_id.subject_id", store=True, index=True)
    term = fields.Selection(related="competency_id.term", store=True)
    year_id = fields.Many2one("algharb.school.year", string="School Year", required=True, ondelete="cascade", index=True)
    class_id = fields.Many2one("algharb.school.class", string="Class", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="class_id.company_id", store=True, index=True)
    level = fields.Selection(LEVELS, string="Mastery", required=True)
    user_id = fields.Many2one("res.users", string="Rated by", default=lambda self: self.env.user, ondelete="set null")
    taken_at = fields.Datetime(string="Rated At", default=fields.Datetime.now)

    _pupil_competency_uniq = models.Constraint("UNIQUE(student_id, competency_id, year_id)", "One rating per competency.")


class AlgharbSchoolObservationPurge(models.Model):
    _inherit = "algharb.school.observation"

    @api.model
    def _algharb_cron_purge(self):
        """Daily observations are kept for the school year and one more year (law 09-08: no longer than needed)."""
        limit = fields.Date.context_today(self) - timedelta(days=365)
        old = self.sudo().search([("class_id.year_id.date_end", "<", limit)], limit=5000)
        old.unlink()
        return len(old)
