from collections import Counter
from datetime import datetime, timezone

from odoo import api, fields, models
from odoo.exceptions import UserError

from ..lib.school import mention, subject_average, valid_mark
from .grades import TESTS
from .school_api import _date, _ds, _num


def _f(value):
    return float(value) if value is not None else None


class AlgharbStudent(models.Model):
    """Web frontend API, part two: attendance, subjects and marks, report cards, family reminders."""
    _inherit = "algharb.student"

    # ------------------------------------------------------------------ attendance

    @api.model
    def _algharb_class(self, class_id):
        return self._algharb_get("algharb.school.class", class_id)

    @api.model
    def algharb_school_roll(self, class_id, date=None):
        cls, _teacher = self._algharb_teaching(class_id)  # office staff, or a teacher of the class
        day = _date(self.env, date, self.env._("The date")) or fields.Date.context_today(self)
        roll = self.env["algharb.school.roll"].search([("class_id", "=", cls.id), ("date", "=", day)], limit=1)
        lines = {line.student_id.id: line for line in roll.line_ids}
        pupils = cls.student_ids.filtered(lambda s: s.state == "enrolled" and s.enrolment_date <= day).sorted("name")
        rolls = self.env["algharb.school.roll"].search([("class_id", "=", cls.id)], limit=10)
        health = self._algharb_health_alerts_map(pupils)  # only what the families agreed to share
        return {
            "class": self._algharb_class_row(cls), "date": _ds(day), "taken": bool(roll),
            "taken_by": roll.user_id.name or "",
            "pupils": [{"id": p.id, "name": p.name, "status": lines[p.id].kind if p.id in lines else "present",
                        "justified": lines[p.id].justified if p.id in lines else False,
                        "reason": (lines[p.id].reason or "") if p.id in lines else "",
                        "health": health[p.id]["alerts"] if p.id in health else [],
                        "severe": health[p.id]["severe"] if p.id in health else False} for p in pupils],
            "recent": [{"date": _ds(r.date), "absent": len(r.line_ids.filtered(lambda l: l.kind == "absent")),
                        "late": len(r.line_ids.filtered(lambda l: l.kind == "late"))} for r in rolls],
        }

    @api.model
    def algharb_school_roll_save(self, class_id, date, lines, request_id=None, taken_at=None):
        """Takes (or corrects) the roll of a day: lines [{student_id, status present|absent|late, justified, reason}].

        A roll taken on a phone without signal comes later with request_id (the sending's own number: sent twice, it is
        applied once) and taken_at (when it was taken, ms since 1970): it does not replace a roll saved after it was
        taken (conflict), and pupils who left the class meanwhile are skipped."""
        cls, _teacher = self._algharb_teaching(class_id)
        day = _date(self.env, date, self.env._("The date"), required=True)
        if day > fields.Date.context_today(self):
            raise UserError(self.env._("The roll cannot be taken for a future day."))
        off = self.env["algharb.school.calendar"]._algharb_closed_on(day, cls.level_id)
        if off:
            raise UserError(self.env._("No school on that day (%s): there is no roll to take.", off))
        request_id = str(request_id or "")[:64] or False
        now = fields.Datetime.now()
        when = now
        if taken_at not in (None, False, ""):
            try:
                when = min(datetime.fromtimestamp(float(taken_at) / 1000, timezone.utc).replace(tzinfo=None), now)
            except (TypeError, ValueError, OverflowError, OSError):
                raise UserError(self.env._("The time the roll was taken is not valid.")) from None
        Roll = self.env["algharb.school.roll"]
        roll = Roll.search([("class_id", "=", cls.id), ("date", "=", day)], limit=1)
        if roll and request_id and roll.request_id == request_id:
            return dict(self.algharb_school_roll(cls.id, _ds(day)), duplicate=True)
        if roll and roll.taken_at and roll.taken_at > when:
            return dict(self.algharb_school_roll(cls.id, _ds(day)), conflict=True)
        pupils = set(cls.student_ids.ids)
        vals = []
        for line in lines or []:
            sid = int(line.get("student_id") or 0)
            status = line.get("status")
            if sid not in pupils:
                if request_id:
                    continue  # left the class after the roll was taken
                raise UserError(self.env._("A pupil of the roll is not in this class."))
            if status not in ("present", "absent", "late"):
                raise UserError(self.env._("Choose present, absent or late."))
            if status != "present":
                vals.append({"student_id": sid, "kind": status,
                             "justified": bool(line.get("justified")), "reason": (line.get("reason") or "").strip()[:128]})
        roll = roll or Roll.create({"class_id": cls.id, "date": day})
        roll.write({"user_id": self.env.uid, "taken_at": when, "request_id": request_id})
        roll.line_ids.unlink()
        self.env["algharb.school.absence"].create([dict(v, roll_id=roll.id) for v in vals])
        return self.algharb_school_roll(cls.id, _ds(day))

    @api.model
    def algharb_school_overview(self):
        result = super().algharb_school_overview()
        today = fields.Date.context_today(self)
        rolls = self.env["algharb.school.roll"].search([("company_id", "=", self.env.company.id), ("date", "=", today)])
        kinds = Counter(rolls.line_ids.mapped("kind"))
        year_classes = {c["id"] for c in result["classes"]}
        result.update({"rolls_taken": len(rolls.filtered(lambda r: r.class_id.id in year_classes)),
                       "absent_today": kinds["absent"], "late_today": kinds["late"]})
        return result

    # ------------------------------------------------------------------ subjects and marks

    @api.model
    def _algharb_subject_row(self, subject):
        return {"id": subject.id, "name": subject.name, "level_id": subject.level_id.id, "coefficient": subject.coefficient,
                "sequence": subject.sequence, "active": subject.active}

    @api.model
    def algharb_school_subjects(self, level_id=None):
        self._algharb_check()
        domain = [("company_id", "=", self.env.company.id)]
        if level_id:
            domain.append(("level_id", "=", int(level_id)))
        subjects = self.env["algharb.school.subject"].with_context(active_test=False).search(domain)
        return [self._algharb_subject_row(s) for s in subjects]

    @api.model
    def algharb_school_subject_save(self, vals):
        self._algharb_check(manager=True)
        name = (vals.get("name") or "").strip()
        if not name:
            raise UserError(self.env._("Give the subject a name."))
        level = self._algharb_get("algharb.school.level", vals.get("level_id"))
        data = {"name": name, "level_id": level.id,
                "coefficient": _num(self.env, vals.get("coefficient") or 1, self.env._("The coefficient"), 20),
                "sequence": int(_num(self.env, vals.get("sequence") or 10, self.env._("The order")))}
        Subject = self.env["algharb.school.subject"].with_context(active_test=False)
        if vals.get("id"):
            subject = Subject.browse(int(vals["id"])).exists()
            if not subject or subject.company_id != self.env.company:
                raise UserError(self.env._("This record no longer exists."))
            subject.write({**data, "active": bool(vals.get("active", True))})
        else:
            if Subject.search_count([("level_id", "=", level.id), ("name", "=", name)]):
                raise UserError(self.env._("This subject already exists for the level."))
            subject = Subject.create(data)
        return self._algharb_subject_row(subject)

    @api.model
    def _algharb_term(self, term):
        term = str(term or "1")
        if term not in ("1", "2"):
            raise UserError(self.env._("Choose the first or second term."))
        return term

    @api.model
    def algharb_school_gradebook(self, class_id, term="1", subject_id=None):
        """Marks of a class in a subject for a term (four tests), with each pupil's average.
        A teacher sees only the subjects they teach in the class."""
        cls, teacher = self._algharb_teaching(class_id)
        term = self._algharb_term(term)
        subjects = self.env["algharb.school.subject"].search([("level_id", "=", cls.level_id.id)])
        if teacher:
            subjects = subjects.filtered(lambda s: s in cls.sudo().assignment_ids.filtered(
                lambda a: a.teacher_id == teacher).subject_id)
        subject = subjects.filtered(lambda s: s.id == int(subject_id or 0)) or subjects[:1]
        pupils = cls.student_ids.filtered(lambda s: s.state == "enrolled").sorted("name")
        grades = self.env["algharb.school.grade"].search([
            ("student_id", "in", pupils.ids), ("subject_id", "=", subject.id), ("year_id", "=", cls.year_id.id),
            ("term", "=", term)]) if subject else self.env["algharb.school.grade"]
        marks = {(g.student_id.id, g.test): g.mark for g in grades}
        rows = []
        for p in pupils:
            tests = [marks.get((p.id, i)) for i in range(1, TESTS + 1)]
            rows.append({"id": p.id, "name": p.name, "marks": tests, "average": _f(subject_average(tests))})
        return {"class": self._algharb_class_row(cls), "term": term, "tests": TESTS,
                "subjects": [self._algharb_subject_row(s) for s in subjects],
                "subject_id": subject.id or None, "pupils": rows}

    @api.model
    def algharb_school_grades_save(self, class_id, term, subject_id, marks):
        """marks: {student_id: [mark or None] * 4}. An empty mark removes it."""
        cls, _teacher = self._algharb_teaching(class_id, subject_id or -1)
        term = self._algharb_term(term)
        subject = self.env["algharb.school.subject"].browse(int(subject_id or 0)).exists()
        if not subject or subject.level_id != cls.level_id:
            raise UserError(self.env._("Choose a subject of this class's level."))
        pupils = set(cls.student_ids.ids)
        Grade = self.env["algharb.school.grade"]
        existing = {(g.student_id.id, g.test): g for g in Grade.search([
            ("student_id", "in", list(pupils)), ("subject_id", "=", subject.id), ("year_id", "=", cls.year_id.id),
            ("term", "=", term)])}
        to_create = []
        for sid, tests in (marks or {}).items():
            sid = int(sid)
            if sid not in pupils:
                raise UserError(self.env._("A pupil is not in this class."))
            for i, value in enumerate((tests or [])[:TESTS], start=1):
                grade = existing.get((sid, i))
                if value in (None, "", False):
                    if grade:
                        grade.unlink()
                    continue
                if not valid_mark(value):
                    raise UserError(self.env._("A mark is between 0 and 20."))
                if grade:
                    grade.mark = float(value)
                else:
                    to_create.append({"student_id": sid, "subject_id": subject.id, "year_id": cls.year_id.id,
                                      "term": term, "test": i, "mark": float(value)})
        Grade.create(to_create)
        return self.algharb_school_gradebook(cls.id, term, subject.id)

    @api.model
    def algharb_school_results(self, class_id, term="1"):
        """Class council: each pupil's general average, rank, mention and remark for a term."""
        self._algharb_check()
        cls = self._algharb_class(class_id)
        term = self._algharb_term(term)
        pupils = cls.student_ids.filtered(lambda s: s.state == "enrolled").sorted("name")
        if not pupils:
            return {"class": self._algharb_class_row(cls), "term": term, "subjects": [], "pupils": [], "stats": {}}
        subjects, results, rank, _sr, stats = pupils[0]._algharb_class_results(term)
        remarks = {r.student_id.id: r.remark or "" for r in self.env["algharb.school.remark"].search([
            ("student_id", "in", pupils.ids), ("year_id", "=", cls.year_id.id), ("term", "=", term)])}
        return {
            "class": self._algharb_class_row(cls), "term": term,
            "subjects": [{"id": s.id, "name": s.name, "coefficient": s.coefficient} for s in subjects],
            "pupils": [{"id": p.id, "name": p.name, "average": _f(results[p.id]["average"]), "rank": rank[p.id],
                        "mention": mention(results[p.id]["average"]), "remark": remarks.get(p.id, ""),
                        "subjects": {str(s.id): _f(results[p.id]["subjects"][s.id]["average"]) for s in subjects}}
                       for p in pupils],
            "stats": {k: _f(v) if k != "count" else v for k, v in stats.items()},
        }

    @api.model
    def algharb_school_remarks_save(self, class_id, term, remarks):
        self._algharb_check()
        cls = self._algharb_class(class_id)
        term = self._algharb_term(term)
        Remark = self.env["algharb.school.remark"]
        for sid, text in (remarks or {}).items():
            sid = int(sid)
            if sid not in cls.student_ids.ids:
                raise UserError(self.env._("A pupil is not in this class."))
            remark = Remark.search([("student_id", "=", sid), ("year_id", "=", cls.year_id.id), ("term", "=", term)])
            text = (text or "").strip()[:500]
            if remark:
                remark.remark = text
            elif text:
                Remark.create({"student_id": sid, "year_id": cls.year_id.id, "term": term, "remark": text})
        return self.algharb_school_results(cls.id, term)

    @api.model
    def algharb_school_student_detail(self, student_id):
        result = super().algharb_school_student_detail(student_id)
        student = self._algharb_get("algharb.student", student_id)
        year = student.class_id.year_id
        absences = student.absence_ids.filtered(lambda a: not year or a.roll_id.class_id.year_id == year)
        result.update({
            "absences": [{"date": _ds(a.date), "kind": a.kind, "justified": a.justified, "reason": a.reason or ""}
                         for a in absences[:30]],
            "absent": len(absences.filtered(lambda a: a.kind == "absent")),
            "unjustified": len(absences.filtered(lambda a: a.kind == "absent" and not a.justified)),
            "late": len(absences.filtered(lambda a: a.kind == "late")),
            "terms": [{"term": t, "average": _f(student._algharb_report_card(t)["average"])} for t in ("1", "2")]
            if student.class_id else [],
        })
        return result

    # ------------------------------------------------------------------ families

    @api.model
    def algharb_school_family(self, partner_id):
        result = super().algharb_school_family(partner_id)
        guardian = self._algharb_family(partner_id)
        result["reminded_on"] = _ds(guardian.algharb_school_reminded_on)
        return result

    @api.model
    def algharb_school_remind(self, partner_ids=None, force=False):
        """Emails the overdue reminder to the given families, or to every family with overdue fees."""
        self._algharb_check()
        if partner_ids:
            families = self.env["res.partner"].browse([self._algharb_family(pid).id for pid in partner_ids])
        else:
            families = self.search([("company_id", "=", self.env.company.id)]).guardian_id
            balances, overdue = self._algharb_balances(families)
            families = families.filtered(lambda p: overdue.get(p.id, 0) > 0)
        result = families._algharb_school_remind(force=bool(force))
        reasons = Counter(reason for _p, reason in result["skipped"])
        return {"sent": len(result["sent"]), "skipped": dict(reasons),
                "no_email": [p.name for p, reason in result["skipped"] if reason == "no_email"]}
