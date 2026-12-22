import base64
import binascii
import re

from odoo import api, fields, models
from odoo.exceptions import UserError

from ..lib.massar_fill import MassarFileError, fill, scan
from ..lib.school import format_time, parse_time
from .exam import KINDS, term_of
from .school_api import _date, _ds
from .teachers_api import STAFF

MAX_DAY = 2  # tests a class can sit on one day before the planner is warned


class AlgharbStudent(models.Model):
    """Web frontend API: the calendar of class tests and exams, and filling Massar's marks file."""
    _inherit = "algharb.student"

    # ------------------------------------------------------------------ tests and exams

    @api.model
    def _algharb_exam_row(self, exam):
        return {"id": exam.id, "class_id": exam.class_id.id, "class_name": exam.class_id.name,
                "subject_id": exam.subject_id.id, "subject_name": exam.subject_id.name, "kind": exam.kind,
                "date": _ds(exam.date), "start": format_time(exam.start) if exam.start else "",
                "duration": exam.duration, "term": exam.term, "test": exam.test, "topics": exam.topics or "",
                "teacher_name": exam.teacher_id.name or exam.author_id.name or ""}

    @api.model
    def _algharb_exam_same_day(self, exam):
        return self.env["algharb.school.exam"].sudo().search_count(
            [("class_id", "=", exam.class_id.id), ("date", "=", exam.date)])

    @api.model
    def algharb_school_exams(self, date_from=None, date_to=None, class_id=None):
        """Tests and exams between two dates: a teacher's classes, or the whole school for the office. Each class's
        days with more than MAX_DAY tests are flagged."""
        start = _date(self.env, date_from, self.env._("The start date")) or fields.Date.context_today(self)
        end = _date(self.env, date_to, self.env._("The end date")) or fields.Date.add(start, days=60)
        if (end - start).days > 400:
            raise UserError(self.env._("Choose a shorter period."))
        domain = [("company_id", "=", self.env.company.id), ("date", ">=", start), ("date", "<=", end)]
        if class_id:
            cls, _teacher = self._algharb_teaching(class_id)
            domain.append(("class_id", "=", cls.id))
            classes = cls
        elif self.env.user.has_group(STAFF):
            classes = None
        else:
            teacher = self._algharb_me()
            classes = teacher.sudo().assignment_ids.class_id | self.env["algharb.school.class"].sudo().search(
                [("main_teacher_id", "=", teacher.id)])
            domain.append(("class_id", "in", classes.ids))
        exams = self.env["algharb.school.exam"].sudo().search(domain)
        busy = {}
        for e in exams:
            busy[(e.class_id.id, e.date)] = busy.get((e.class_id.id, e.date), 0) + 1
        rows = []
        for e in exams:
            row = self._algharb_exam_row(e)
            row["crowded"] = busy[(e.class_id.id, e.date)] > MAX_DAY
            rows.append(row)
        return {"date_from": _ds(start), "date_to": _ds(end), "exams": rows, "max_day": MAX_DAY,
                "kinds": [k for k, _label in KINDS], "staff": self.env.user.has_group(STAFF),
                "choices": self._algharb_exam_choices()}

    @api.model
    def _algharb_exam_choices(self):
        """The classes and subjects of the current year the user may plan tests and fill Massar files for."""
        year = self.env["algharb.school.year"]._current()
        if not year:
            return []
        if self.env.user.has_group(STAFF):
            pairs = []
            subjects = self.env["algharb.school.subject"].sudo().search([("company_id", "=", self.env.company.id)])
            for cls in self.env["algharb.school.class"].sudo().search([("year_id", "=", year.id)], order="name"):
                pairs += [(cls, s) for s in subjects.filtered(lambda s, c=cls: s.level_id == c.level_id)]
        else:
            teacher = self._algharb_me()
            pairs = [(a.class_id, a.subject_id) for a in teacher.sudo().assignment_ids.filtered(lambda a: a.class_id.year_id == year)]
        return [{"class_id": c.id, "class_name": c.name, "subject_id": s.id, "subject_name": s.name,
                 "primary": c.level_id.cycle == "primary"} for c, s in pairs]

    @api.model
    def algharb_school_exam_save(self, vals):
        """Plans or moves a test of a class and subject (a teacher only for their own subjects)."""
        vals = vals or {}
        Exam = self.env["algharb.school.exam"].sudo()
        exam = Exam.browse(int(vals.get("id") or 0)).exists() if vals.get("id") else Exam
        if exam and exam.company_id != self.env.company:
            raise UserError(self.env._("This record no longer exists."))
        if exam:
            self._algharb_teaching(exam.class_id.id, exam.subject_id.id)  # may change the test it already has
        cls, teacher = self._algharb_teaching(vals.get("class_id"), vals.get("subject_id") or -1)
        if cls.year_id.state == "closed":
            raise UserError(self.env._("The school year %s is closed.", cls.year_id.name))
        subject = self.env["algharb.school.subject"].sudo().browse(int(vals.get("subject_id") or 0)).exists()
        if not subject or subject.level_id != cls.level_id:
            raise UserError(self.env._("Choose a subject of this class's level."))
        day = _date(self.env, vals.get("date"), self.env._("The date"), required=True)
        off = self.env["algharb.school.calendar"]._algharb_closed_on(day, cls.level_id)
        if off:
            raise UserError(self.env._("No school on that day (%s): choose another day for the test.", off))
        kind = vals.get("kind") or "test"
        if kind not in dict(KINDS):
            raise UserError(self.env._("Unknown kind of test."))
        try:
            start = parse_time(vals.get("start")) if vals.get("start") else 0.0
            duration = int(vals.get("duration") or 60)
            test = int(vals.get("test") or 1)
        except (TypeError, ValueError):
            raise UserError(self.env._("Check the time and the duration.")) from None
        if start is None:
            raise UserError(self.env._("Check the time and the duration."))
        same = Exam.search([("class_id", "=", cls.id), ("subject_id", "=", subject.id), ("term", "=", term_of(day)),
                            ("test", "=", test), ("id", "!=", exam.id or 0)], limit=1)
        if same:
            raise UserError(self.env._("Mark %(n)s of this term already has its test (%(date)s).", n=test, date=_ds(same.date)))
        data = {"class_id": cls.id, "subject_id": subject.id, "date": day, "kind": kind, "start": start,
                "duration": duration, "test": test, "topics": str(vals.get("topics") or "").strip()[:2000] or False,
                "author_id": self.env.uid}
        if teacher:
            data["teacher_id"] = teacher.id
        elif not exam.teacher_id:
            data["teacher_id"] = cls.sudo().assignment_ids.filtered(lambda a: a.subject_id == subject)[:1].teacher_id.id
        if exam:
            exam.write(data)
        else:
            exam = Exam.create({**data, "company_id": cls.company_id.id})
        count = self._algharb_exam_same_day(exam)
        return {"exam": self._algharb_exam_row(exam), "same_day": count, "crowded": count > MAX_DAY}

    @api.model
    def algharb_school_exam_delete(self, exam_id):
        exam = self.env["algharb.school.exam"].sudo().browse(int(exam_id or 0)).exists()
        if not exam or exam.company_id != self.env.company:
            raise UserError(self.env._("This record no longer exists."))
        self._algharb_teaching(exam.class_id.id, exam.subject_id.id)
        exam.unlink()
        return True

    # ------------------------------------------------------------------ Massar marks file

    @api.model
    def _algharb_massar_file(self, data_b64):
        try:
            return base64.b64decode(data_b64 or "", validate=True)
        except (binascii.Error, ValueError):
            raise UserError(self.env._("This is not an Excel file exported from Massar.")) from None

    @api.model
    def _algharb_massar_error(self, error):
        messages = {
            "not_xlsx": self.env._("This is not an Excel file exported from Massar."),
            "too_big": self.env._("The file is too big for a class's marks file."),
            "no_codes": self.env._("No Massar code found in this file: export the class's marks file from Massar."),
            "sheet": self.env._("This sheet is not in the file."),
            "column": self.env._("Choose one of the file's mark columns."),
        }
        return UserError(messages.get(error.code, messages["not_xlsx"]))

    @api.model
    def algharb_school_massar_scan(self, data_b64):
        """The sheets of a Massar marks file that list pupils, with the columns marks can go to."""
        self._algharb_massar_rights()
        try:
            return {"sheets": scan(self._algharb_massar_file(data_b64))}
        except MassarFileError as e:
            raise self._algharb_massar_error(e) from None

    @api.model
    def _algharb_massar_rights(self):
        if not (self.env.user.has_group(STAFF) or self.env.user.has_group("algharb_school_ma.group_school_teacher")):
            raise UserError(self.env._("Only the school's staff can use this screen."))

    @api.model
    def algharb_school_massar_fill(self, data_b64, sheet, column, class_id, subject_id, term, test, scale=None, filename=None):
        """Writes a class's marks of one subject, term and test (1-4) into the chosen column of the Massar file,
        out of 10 in primary school and 20 otherwise unless `scale` says. Returns the file and what was not done."""
        self._algharb_massar_rights()
        cls, _teacher = self._algharb_teaching(class_id, subject_id or -1)
        subject = self.env["algharb.school.subject"].sudo().browse(int(subject_id or 0)).exists()
        if not subject or subject.level_id != cls.level_id:
            raise UserError(self.env._("Choose a subject of this class's level."))
        kind = str(test) if str(test) in ("activity", "oral") else "test"
        if str(term) not in ("1", "2") or (kind == "test" and str(test) not in ("1", "2", "3", "4")):
            raise UserError(self.env._("Choose the term and the mark."))
        test = 1 if kind != "test" else int(test)
        scale = float(scale) if scale in (10, 20, "10", "20") else float(cls.level_id._algharb_scale())
        pupils = self.sudo().search([("class_id", "=", cls.id), ("state", "=", "enrolled")])
        grades = self.env["algharb.school.grade"].sudo().search([
            ("student_id", "in", pupils.ids), ("subject_id", "=", subject.id), ("year_id", "=", cls.year_id.id),
            ("term", "=", str(term)), ("kind", "=", kind), ("test", "=", test)])
        absent_zero = cls.company_id.algharb_school_absent_zero
        by_pupil = {g.student_id.id: (float(m) if (m := g._algharb_effective(absent_zero)) is not None else None)
                    for g in grades}
        marks = {p.massar_code.upper(): by_pupil.get(p.id) for p in pupils if p.massar_code}
        try:
            data, report = fill(self._algharb_massar_file(data_b64), sheet, int(column or 0), marks, scale)
        except MassarFileError as e:
            raise self._algharb_massar_error(e) from None
        names = {p.massar_code.upper(): p.name for p in pupils if p.massar_code}
        name = re.sub(r"[^\w.\- ]+", "", str(filename or "")).strip() or "massar.xlsx"
        return {
            "filename": name if name.lower().endswith(".xlsx") else name + ".xlsx",
            "data": base64.b64encode(data).decode(), "scale": scale, "written": report["written"],
            "no_mark": [{"code": c, "name": names.get(c, "")} for c in report["no_mark"]],
            "unknown": len(report["unknown"]),
            "missing": [{"code": c, "name": names.get(c, "")} for c in report["missing"]],
            "no_code": [p.name for p in pupils if not p.massar_code],
        }
