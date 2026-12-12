from odoo import api, fields, models
from odoo.exceptions import ValidationError

from ..lib.school import mention, ranks, subject_average, weighted_average

TERMS = [("1", "First Term"), ("2", "Second Term")]
TESTS = 4


class AlgharbSchoolSubject(models.Model):
    _name = "algharb.school.subject"
    _description = "Subject"
    _order = "level_id, sequence, id"

    name = fields.Char(string="Subject", required=True, translate=True)
    level_id = fields.Many2one("algharb.school.level", string="Level", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="level_id.company_id", store=True, index=True)
    coefficient = fields.Float(string="Coefficient", default=1.0, required=True)
    sequence = fields.Integer(default=10)
    active = fields.Boolean(default=True)

    _level_name_uniq = models.Constraint("UNIQUE(level_id, name)", "This subject already exists for the level.")

    @api.constrains("coefficient")
    def _check_coefficient(self):
        if any(s.coefficient <= 0 or s.coefficient > 20 for s in self):
            raise ValidationError(self.env._("A coefficient is between 0 and 20."))


class AlgharbSchoolGrade(models.Model):
    """A mark out of 20 of a pupil in a subject: one per test (1 to 4) of a term."""
    _name = "algharb.school.grade"
    _description = "Mark"
    _order = "year_id, term, subject_id, test"

    student_id = fields.Many2one("algharb.student", string="Pupil", required=True, ondelete="cascade", index=True)
    subject_id = fields.Many2one("algharb.school.subject", string="Subject", required=True, ondelete="cascade", index=True)
    year_id = fields.Many2one("algharb.school.year", string="School Year", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="student_id.company_id", store=True, index=True)
    term = fields.Selection(TERMS, string="Term", required=True)
    test = fields.Integer(string="Test", required=True, default=1)
    mark = fields.Float(string="Mark /20", required=True, digits=(4, 2))

    _mark_uniq = models.Constraint("UNIQUE(student_id, subject_id, year_id, term, test)", "One mark per test.")

    @api.constrains("mark", "test")
    def _check_mark(self):
        for grade in self:
            if not 0 <= grade.mark <= 20:
                raise ValidationError(self.env._("A mark is between 0 and 20."))
            if not 1 <= grade.test <= TESTS:
                raise ValidationError(self.env._("A term has at most %s tests.", TESTS))


class AlgharbSchoolRemark(models.Model):
    """The class council's remark on a pupil's term, printed on the report card."""
    _name = "algharb.school.remark"
    _description = "Term Remark"

    student_id = fields.Many2one("algharb.student", required=True, ondelete="cascade", index=True)
    year_id = fields.Many2one("algharb.school.year", required=True, ondelete="cascade")
    company_id = fields.Many2one(related="student_id.company_id", store=True)
    term = fields.Selection(TERMS, required=True)
    remark = fields.Text(string="Remark")

    _remark_uniq = models.Constraint("UNIQUE(student_id, year_id, term)", "One remark per term.")


class AlgharbStudent(models.Model):
    _inherit = "algharb.student"

    absence_ids = fields.One2many("algharb.school.absence", "student_id", string="Absences")
    grade_ids = fields.One2many("algharb.school.grade", "student_id", string="Marks")

    def _algharb_class_results(self, term):
        """Per pupil of the class of self (its school year): subject averages, general average, rank."""
        self.ensure_one()
        cls = self.class_id
        pupils = cls.student_ids.filtered(lambda s: s.state == "enrolled") | self
        subjects = self.env["algharb.school.subject"].search([("level_id", "=", cls.level_id.id)])
        grades = self.env["algharb.school.grade"].search([
            ("student_id", "in", pupils.ids), ("year_id", "=", cls.year_id.id), ("term", "=", term),
            ("subject_id", "in", subjects.ids)])
        marks = {}
        for g in grades:
            marks.setdefault((g.student_id.id, g.subject_id.id), {})[g.test] = g.mark
        results = {}
        for pupil in pupils:
            per_subject = {}
            for subject in subjects:
                tests = marks.get((pupil.id, subject.id), {})
                per_subject[subject.id] = {"marks": [tests.get(i) for i in range(1, 5)],
                                           "average": subject_average(tests.values())}
            general = weighted_average([(v["average"], s.coefficient) for s in subjects
                                        for v in [per_subject[s.id]]])
            results[pupil.id] = {"subjects": per_subject, "average": general}
        rank = ranks({pid: r["average"] for pid, r in results.items()})
        subject_ranks = {}
        for subject in subjects:
            subject_ranks[subject.id] = ranks({pid: r["subjects"][subject.id]["average"] for pid, r in results.items()})
        averages = [r["average"] for r in results.values() if r["average"] is not None]
        return subjects, results, rank, subject_ranks, {
            "count": len([1 for r in results.values() if r["average"] is not None]),
            "best": max(averages) if averages else None, "lowest": min(averages) if averages else None,
            "class_average": (sum(averages) / len(averages)) if averages else None,
        }

    def _algharb_report_card(self, term):
        """Everything the report card of a term prints, for self."""
        self.ensure_one()
        subjects, results, rank, subject_ranks, stats = self._algharb_class_results(term)
        mine = results[self.id]
        year = self.class_id.year_id
        remark = self.env["algharb.school.remark"].search(
            [("student_id", "=", self.id), ("year_id", "=", year.id), ("term", "=", term)], limit=1)
        start, end = year._term_dates(term)
        absences = self.absence_ids.filtered(lambda a: start <= a.date <= end)
        return {
            "term": term, "year": year, "start": start, "end": end,
            "subjects": [{"subject": s, "marks": mine["subjects"][s.id]["marks"],
                          "average": mine["subjects"][s.id]["average"], "rank": subject_ranks[s.id][self.id]}
                         for s in subjects],
            "average": mine["average"], "rank": rank[self.id], "size": stats["count"],
            "mention": mention(mine["average"]), "best": stats["best"], "lowest": stats["lowest"],
            "class_average": stats["class_average"], "remark": remark.remark or "",
            "absent": len(absences.filtered(lambda a: a.kind == "absent")),
            "unjustified": len(absences.filtered(lambda a: a.kind == "absent" and not a.justified)),
            "late": len(absences.filtered(lambda a: a.kind == "late")),
            "competencies": self._algharb_competency_card(term),
        }
