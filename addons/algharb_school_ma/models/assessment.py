from odoo import api, fields, models
from odoo.exceptions import ValidationError

from ..lib.assessment import DISTINCTIONS
from .grades import TERMS, TESTS

DISTINCTION_LABELS = [("honour", "Honour Roll"), ("congrats", "Congratulations"), ("encourage", "Encouragement"),
                      ("warning", "Warning"), ("reprimand", "Reprimand")]
assert tuple(k for k, _l in DISTINCTION_LABELS) == DISTINCTIONS


class ResCompany(models.Model):
    _inherit = "res.company"

    algharb_school_absent_zero = fields.Boolean(
        string="Absence Without Make-up Counts 0", default=True,
        help="A pupil absent from a test who did not sit the make-up test gets 0; otherwise the test is left out.")
    algharb_school_honour = fields.Float(string="Honour Roll From", default=16.0)
    algharb_school_congrats = fields.Float(string="Congratulations From", default=14.0)
    algharb_school_encourage = fields.Float(string="Encouragement From", default=12.0)
    algharb_school_warning = fields.Float(string="Warning Under", default=8.0)
    algharb_school_risk_floor = fields.Float(string="Early Warning Under", default=10.0)
    algharb_school_risk_drop = fields.Float(string="Early Warning on a Fall of", default=2.0)
    algharb_school_risk_family = fields.Boolean(string="Tell the Family on Early Warning", default=True)

    def _algharb_distinction_thresholds(self):
        self.ensure_one()
        return {"honour": self.algharb_school_honour, "congrats": self.algharb_school_congrats,
                "encourage": self.algharb_school_encourage, "warning": self.algharb_school_warning}


class AlgharbSchoolLevel(models.Model):
    _inherit = "algharb.school.level"

    algharb_tests = fields.Integer(string="Tests per Term", default=TESTS)
    algharb_mark_scale = fields.Selection(
        [("auto", "As Massar (10 in primary school, else 20)"), ("10", "Out of 10"), ("20", "Out of 20")],
        string="Marks Out of", default="auto", required=True)
    algharb_activity_weight = fields.Float(
        string="Integrated Activities Weight", default=0.0,
        help="How many tests the integrated activities mark weighs in a subject's average; 0 = not used.")
    algharb_oral_weight = fields.Float(string="Oral Weight", default=0.0,
                                       help="How many tests the oral mark weighs; 0 = not used.")

    @api.constrains("algharb_tests", "algharb_activity_weight", "algharb_oral_weight")
    def _check_assessment(self):
        for level in self:
            if not 1 <= level.algharb_tests <= TESTS:
                raise ValidationError(self.env._("A term has 1 to %s tests.", TESTS))
            if not 0 <= level.algharb_activity_weight <= 4 or not 0 <= level.algharb_oral_weight <= 4:
                raise ValidationError(self.env._("A weight is between 0 and 4 tests."))

    def _algharb_scale(self):
        self.ensure_one()
        if self.algharb_mark_scale in ("10", "20"):
            return int(self.algharb_mark_scale)
        return 10 if self.cycle == "primary" else 20


class AlgharbSchoolSubject(models.Model):
    _inherit = "algharb.school.subject"

    algharb_tests = fields.Integer(string="Tests per Term", default=0,
                                   help="0 = as the level; a subject can have fewer tests (e.g. physical education).")

    @api.constrains("algharb_tests")
    def _check_tests(self):
        if any(not 0 <= s.algharb_tests <= TESTS for s in self):
            raise ValidationError(self.env._("A term has 1 to %s tests.", TESTS))

    def _algharb_tests(self):
        self.ensure_one()
        return self.algharb_tests or self.level_id.algharb_tests or TESTS


class AlgharbSchoolYear(models.Model):
    _inherit = "algharb.school.year"

    algharb_marks_deadline_1 = fields.Date(string="First Term Marks Due")
    algharb_marks_deadline_2 = fields.Date(string="Second Term Marks Due")

    def _algharb_marks_deadline(self, term):
        self.ensure_one()
        return self.algharb_marks_deadline_1 if str(term) == "1" else self.algharb_marks_deadline_2


class AlgharbSchoolMarkbook(models.Model):
    """A class's marks of one subject for a term: the teacher hands them in, the director validates them (then the
    families see them), and any later change is logged with its reason."""
    _name = "algharb.school.markbook"
    _description = "Term Marks of a Subject"
    _order = "class_id, term, subject_id"

    class_id = fields.Many2one("algharb.school.class", string="Class", required=True, ondelete="cascade", index=True)
    subject_id = fields.Many2one("algharb.school.subject", string="Subject", required=True, ondelete="cascade")
    term = fields.Selection(TERMS, string="Term", required=True)
    year_id = fields.Many2one(related="class_id.year_id", store=True)
    company_id = fields.Many2one(related="class_id.company_id", store=True, index=True)
    state = fields.Selection([("open", "Being Entered"), ("submitted", "Handed In"), ("validated", "Validated")],
                             string="Status", default="open", required=True)
    submitted_by = fields.Many2one("res.users", string="Handed in by", ondelete="set null")
    submitted_on = fields.Datetime(string="Handed in on")
    validated_by = fields.Many2one("res.users", string="Validated by", ondelete="set null")
    validated_on = fields.Datetime(string="Validated on")
    log_ids = fields.One2many("algharb.school.grade.log", "markbook_id", string="Changes")

    _class_subject_term_uniq = models.Constraint("UNIQUE(class_id, subject_id, term)", "One markbook per subject and term.")


class AlgharbSchoolGradeLog(models.Model):
    """A mark changed after the director validated the term's marks: who, when, before, after and why."""
    _name = "algharb.school.grade.log"
    _description = "Mark Change"
    _order = "id desc"

    markbook_id = fields.Many2one("algharb.school.markbook", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="markbook_id.company_id", store=True)
    student_id = fields.Many2one("algharb.student", string="Pupil", required=True, ondelete="cascade")
    kind = fields.Selection([("test", "Test"), ("activity", "Integrated Activities"), ("oral", "Oral")], required=True)
    test = fields.Integer(default=1)
    before = fields.Char(string="Before")
    after = fields.Char(string="After")
    reason = fields.Char(string="Reason", required=True)
    user_id = fields.Many2one("res.users", string="Changed by", default=lambda self: self.env.user, ondelete="set null")
    changed_on = fields.Datetime(string="Changed on", default=fields.Datetime.now)


class AlgharbSchoolRemark(models.Model):
    _inherit = "algharb.school.remark"

    distinction = fields.Selection(DISTINCTION_LABELS, string="Council Decision")


class AlgharbSchoolCouncil(models.Model):
    """The class council of a term: when it met, who sat, its general remarks; closing it fixes each pupil's remark
    and decision (honour roll ... reprimand) printed on the report card."""
    _name = "algharb.school.council"
    _description = "Class Council"
    _order = "class_id, term"

    class_id = fields.Many2one("algharb.school.class", string="Class", required=True, ondelete="cascade", index=True)
    term = fields.Selection(TERMS, string="Term", required=True)
    year_id = fields.Many2one(related="class_id.year_id", store=True)
    company_id = fields.Many2one(related="class_id.company_id", store=True, index=True)
    date = fields.Date(string="Date")
    attendees = fields.Text(string="Members Present")
    notes = fields.Text(string="General Remarks")
    state = fields.Selection([("draft", "Being Prepared"), ("closed", "Closed")], default="draft", required=True)
    closed_by = fields.Many2one("res.users", string="Closed by", ondelete="set null")
    closed_on = fields.Datetime(string="Closed on")

    _class_term_uniq = models.Constraint("UNIQUE(class_id, term)", "One council per class and term.")


class AlgharbSchoolRisk(models.Model):
    """A pupil whose validated marks of a term call for attention: an average under the school's floor, or a fall
    since the previous term. Kept once per pupil, term and reason, so nobody is told twice."""
    _name = "algharb.school.risk"
    _description = "Early Warning"
    _order = "id desc"

    student_id = fields.Many2one("algharb.student", string="Pupil", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="student_id.company_id", store=True, index=True)
    year_id = fields.Many2one("algharb.school.year", required=True, ondelete="cascade")
    class_id = fields.Many2one("algharb.school.class", string="Class", ondelete="set null")
    term = fields.Selection(TERMS, required=True)
    reason = fields.Selection([("low", "Average Under the Floor"), ("drop", "Fall Since the Previous Term")],
                              required=True)
    average = fields.Float(digits=(4, 2))
    previous = fields.Float(digits=(4, 2))
    active = fields.Boolean(default=True, help="Cleared once the average is back up.")

    _pupil_term_reason_uniq = models.Constraint("UNIQUE(student_id, year_id, term, reason)", "Already flagged.")
