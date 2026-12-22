from odoo import api, fields, models
from odoo.exceptions import ValidationError

from ..lib.assessment import effective, subject_mark
from ..lib.school import mention, ranks, weighted_average

TERMS = [("1", "First Term"), ("2", "Second Term")]
TESTS = 4
GRADE_KINDS = [("test", "Test"), ("activity", "Integrated Activities"), ("oral", "Oral")]
GRADE_STATUSES = [("given", "Mark"), ("absent", "Absent"), ("exempt", "Exempted")]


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
    """A mark out of 20 of a pupil in a subject for a term: one per test (1 to 4), plus the integrated activities
    and the oral where the level counts them. A pupil absent from a test can sit a make-up test; an exempted pupil's
    test does not count."""
    _name = "algharb.school.grade"
    _description = "Mark"
    _order = "year_id, term, subject_id, kind, test"

    student_id = fields.Many2one("algharb.student", string="Pupil", required=True, ondelete="cascade", index=True)
    subject_id = fields.Many2one("algharb.school.subject", string="Subject", required=True, ondelete="cascade", index=True)
    year_id = fields.Many2one("algharb.school.year", string="School Year", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="student_id.company_id", store=True, index=True)
    term = fields.Selection(TERMS, string="Term", required=True)
    kind = fields.Selection(GRADE_KINDS, string="Kind", required=True, default="test")
    test = fields.Integer(string="Test", required=True, default=1)
    status = fields.Selection(GRADE_STATUSES, string="Status", required=True, default="given")
    mark = fields.Float(string="Mark /20", digits=(4, 2))
    has_makeup = fields.Boolean(string="Make-up Test Sat")
    makeup = fields.Float(string="Make-up Mark /20", digits=(4, 2))

    _mark_uniq = models.Constraint("UNIQUE(student_id, subject_id, year_id, term, kind, test)", "One mark per test.")

    @api.constrains("mark", "test", "kind", "makeup", "status")
    def _check_mark(self):
        for grade in self:
            if not 0 <= grade.mark <= 20 or not 0 <= grade.makeup <= 20:
                raise ValidationError(self.env._("A mark is between 0 and 20."))
            if grade.kind == "test" and not 1 <= grade.test <= TESTS:
                raise ValidationError(self.env._("A term has at most %s tests.", TESTS))
            if grade.kind != "test" and grade.test != 1:
                raise ValidationError(self.env._("A term has one activities mark and one oral mark."))

    def _algharb_effective(self, absent_zero=True):
        self.ensure_one()
        return effective(self.status, self.mark if self.status == "given" else None,
                         self.makeup if self.has_makeup else None, absent_zero)

    def _algharb_cell(self):
        """The mark as the frontend shows it (out of 20; the API converts it to the level's scale)."""
        self.ensure_one()
        return {"status": self.status, "mark": self.mark if self.status == "given" else None,
                "makeup": self.makeup if self.status == "absent" and self.has_makeup else None}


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

    def _algharb_class_results(self, term, validated_only=False):
        """Per pupil of the class of self (its school year): subject averages, general average, rank.
        validated_only: count only the subjects whose marks the director validated (early warning)."""
        self.ensure_one()
        cls = self.class_id
        pupils = cls.student_ids.filtered(lambda s: s.state == "enrolled") | self
        subjects = self.env["algharb.school.subject"].search([("level_id", "=", cls.level_id.id)])
        if validated_only:
            done = self.env["algharb.school.markbook"].sudo().search([
                ("class_id", "=", cls.id), ("term", "=", term), ("state", "=", "validated")]).subject_id
            subjects = subjects & done
        grades = self.env["algharb.school.grade"].search([
            ("student_id", "in", pupils.ids), ("year_id", "=", cls.year_id.id), ("term", "=", term),
            ("subject_id", "in", subjects.ids)])
        level = cls.level_id
        absent_zero = cls.company_id.algharb_school_absent_zero
        found = {}
        for g in grades:
            found.setdefault((g.student_id.id, g.subject_id.id), {})[(g.kind, g.test)] = g
        results = {}
        for pupil in pupils:
            per_subject = {}
            for subject in subjects:
                rows = found.get((pupil.id, subject.id), {})
                count = subject._algharb_tests()
                cells = [rows.get(("test", i)) for i in range(1, count + 1)]
                marks = [c._algharb_effective(absent_zero) if c else None for c in cells]
                act, oral = rows.get(("activity", 1)), rows.get(("oral", 1))
                act_mark = act._algharb_effective(absent_zero) if act else None
                oral_mark = oral._algharb_effective(absent_zero) if oral else None
                per_subject[subject.id] = {
                    "marks": marks, "cells": [c._algharb_cell() if c else None for c in cells],
                    "activity": act_mark, "oral": oral_mark,
                    "activity_cell": act._algharb_cell() if act else None, "oral_cell": oral._algharb_cell() if oral else None,
                    "average": subject_mark(marks, act_mark, oral_mark, level.algharb_activity_weight,
                                            level.algharb_oral_weight)}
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
            "subjects": [{"subject": s, "marks": mine["subjects"][s.id]["marks"], "cells": mine["subjects"][s.id]["cells"],
                          "activity": mine["subjects"][s.id]["activity"], "oral": mine["subjects"][s.id]["oral"],
                          "average": mine["subjects"][s.id]["average"], "rank": subject_ranks[s.id][self.id]}
                         for s in subjects],
            "scale": self.class_id.level_id._algharb_scale(),
            "tests": max([len(mine["subjects"][s.id]["marks"]) for s in subjects] or [0]),
            "activity": bool(self.class_id.level_id.algharb_activity_weight),
            "oral": bool(self.class_id.level_id.algharb_oral_weight),
            "distinction": remark.distinction or None,
            "average": mine["average"], "rank": rank[self.id], "size": stats["count"],
            "mention": mention(mine["average"]), "best": stats["best"], "lowest": stats["lowest"],
            "class_average": stats["class_average"], "remark": remark.remark or "",
            "absent": len(absences.filtered(lambda a: a.kind == "absent")),
            "unjustified": len(absences.filtered(lambda a: a.kind == "absent" and not a.justified)),
            "late": len(absences.filtered(lambda a: a.kind == "late")),
            "competencies": self._algharb_competency_card(term),
        }
