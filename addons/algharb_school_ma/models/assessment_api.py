from odoo import api, fields, models
from odoo.exceptions import UserError

from ..lib.assessment import (DISTINCTIONS, distribution, from_scale, mean, risk_reasons, subject_mark,
                              success_rate, suggested_distinction, to_scale)
from ..lib.school import mention
from .school_api import _date, _ds, _num

KINDS = ("test", "activity", "oral")


def _f(value):
    return float(value) if value is not None else None


def _dt(value):
    return fields.Datetime.to_string(value) if value else None


def _code(cell):
    """A mark as the change log keeps it: "12.5", "abs", "abs:11", "ex" or "" (out of 20)."""
    if not cell:
        return ""
    if cell["status"] == "exempt":
        return "ex"
    if cell["status"] == "absent":
        return "abs" if cell["makeup"] is None else "abs:%g" % cell["makeup"]
    return "%g" % cell["mark"]


class AlgharbStudent(models.Model):
    """Web frontend API: continuous assessment (marks entry and validation, class councils, analysis, early
    warning). Marks travel on the level's scale (10 or 20) and are kept out of 20."""
    _inherit = "algharb.student"

    # ------------------------------------------------------------------ helpers
    @api.model
    def _algharb_is_manager(self):
        return self.env.user.has_group("algharb_school_ma.group_school_manager")

    @api.model
    def _algharb_markbook(self, cls, subject, term, create=False):
        Book = self.env["algharb.school.markbook"].sudo()
        book = Book.search([("class_id", "=", cls.id), ("subject_id", "=", subject.id), ("term", "=", term)], limit=1)
        if not book and create:
            book = Book.create({"class_id": cls.id, "subject_id": subject.id, "term": term})
        return book

    @api.model
    def _algharb_markbook_row(self, book, cls, term, teacher):
        state = book.state if book else "open"
        deadline = cls.year_id._algharb_marks_deadline(term)
        late = bool(deadline and fields.Date.context_today(self) > deadline)
        manager = self._algharb_is_manager()
        if state == "validated":
            can_edit = manager
        elif teacher:
            can_edit = state == "open" and not late
        else:
            can_edit = True
        return {
            "state": state, "deadline": _ds(deadline), "late": late,
            "submitted_by": book.submitted_by.name if book and book.submitted_by else "",
            "submitted_on": _dt(book.submitted_on) if book else None,
            "validated_by": book.validated_by.name if book and book.validated_by else "",
            "validated_on": _dt(book.validated_on) if book else None,
            "can_edit": can_edit, "needs_reason": state == "validated",
            "can_submit": state == "open" and (not teacher or not late),
            "can_validate": manager and state != "validated", "can_reopen": manager and state != "open",
            "log": [{"pupil": log.student_id.name, "kind": log.kind, "test": log.test, "before": log.before or "",
                     "after": log.after or "", "reason": log.reason, "user": log.user_id.name or "",
                     "on": _dt(log.changed_on)} for log in (book.log_ids[:30] if book else [])],
        }

    @api.model
    def _algharb_cell_out(self, cell, scale):
        if not cell:
            return None
        return {"status": cell["status"], "mark": _f(to_scale(cell["mark"], scale)),
                "makeup": _f(to_scale(cell["makeup"], scale))}

    @api.model
    def _algharb_cell_in(self, value, scale):
        """A cell sent by the frontend (on the level's scale) as stored values out of 20, or None to clear it."""
        if value in (None, "", False):
            return None
        if not isinstance(value, dict):
            value = {"status": "given", "mark": value}
        status = value.get("status") or "given"
        if status not in ("given", "absent", "exempt"):
            raise UserError(self.env._("A mark is a number, absent or exempted."))
        bad = self.env._("A mark is between 0 and %s.", scale)
        if status == "given":
            if value.get("mark") in (None, ""):
                return None
            mark = from_scale(value["mark"], scale)
            if mark is None:
                raise UserError(bad)
            return {"status": "given", "mark": float(mark), "makeup": None}
        makeup = None
        if status == "absent" and value.get("makeup") not in (None, ""):
            makeup = from_scale(value["makeup"], scale)
            if makeup is None:
                raise UserError(bad)
            makeup = float(makeup)
        return {"status": status, "mark": None, "makeup": makeup}

    # ------------------------------------------------------------------ marks entry
    @api.model
    def algharb_school_gradebook(self, class_id, term="1", subject_id=None):
        """Marks of a class in a subject for a term (its tests, and the integrated activities and the oral where
        the level counts them), each pupil's average, and where the marks stand (handed in, validated).
        A teacher sees only the subjects they teach in the class."""
        cls, teacher = self._algharb_teaching(class_id)
        term = self._algharb_term(term)
        subjects = self.env["algharb.school.subject"].search([("level_id", "=", cls.level_id.id)])
        if teacher:
            subjects = subjects.filtered(lambda s: s in cls.sudo().assignment_ids.filtered(
                lambda a: a.teacher_id == teacher).subject_id)
        subject = subjects.filtered(lambda s: s.id == int(subject_id or 0)) or subjects[:1]
        level = cls.level_id
        scale = level._algharb_scale()
        pupils = cls.student_ids.filtered(lambda s: s.state == "enrolled").sorted("name")
        grades = self.env["algharb.school.grade"].search([
            ("student_id", "in", pupils.ids), ("subject_id", "=", subject.id), ("year_id", "=", cls.year_id.id),
            ("term", "=", term)]) if subject else self.env["algharb.school.grade"]
        found = {(g.student_id.id, g.kind, g.test): g for g in grades}
        count = subject._algharb_tests() if subject else level.algharb_tests
        absent_zero = cls.company_id.algharb_school_absent_zero
        rows, missing, pending = [], 0, 0
        for p in pupils:
            cells = [found.get((p.id, "test", i)) for i in range(1, count + 1)]
            act, oral = found.get((p.id, "activity", 1)), found.get((p.id, "oral", 1))
            eff = [c._algharb_effective(absent_zero) if c else None for c in cells]
            average = subject_mark(eff, act._algharb_effective(absent_zero) if act else None,
                                   oral._algharb_effective(absent_zero) if oral else None,
                                   level.algharb_activity_weight, level.algharb_oral_weight)
            missing += sum(1 for c in cells if not c)
            pending += sum(1 for c in cells if c and c.status == "absent" and not c.has_makeup)
            rows.append({
                "id": p.id, "name": p.name,
                "cells": [self._algharb_cell_out(c._algharb_cell(), scale) if c else None for c in cells],
                "activity": self._algharb_cell_out(act._algharb_cell(), scale) if act else None,
                "oral": self._algharb_cell_out(oral._algharb_cell(), scale) if oral else None,
                "marks": [_f(to_scale(m, scale)) for m in eff], "average": _f(to_scale(average, scale))})
        book = self._algharb_markbook(cls, subject, term) if subject else None
        return {"class": self._algharb_class_row(cls), "term": term, "tests": count, "scale": scale,
                "activity": bool(level.algharb_activity_weight), "oral": bool(level.algharb_oral_weight),
                "absent_zero": absent_zero,
                "subjects": [self._algharb_subject_row(s) for s in subjects],
                "subject_id": subject.id or None, "pupils": rows, "missing": missing, "makeup_pending": pending,
                "markbook": self._algharb_markbook_row(book, cls, term, teacher) if subject else None}

    @api.model
    def algharb_school_grades_save(self, class_id, term, subject_id, marks, reason=None):
        """marks: {student_id: {"tests": [cell] * n, "activity": cell, "oral": cell}} (a plain list = the tests).
        A cell is a number on the level's scale, {"status": "absent", "makeup": 11}, {"status": "exempt"}, or empty
        to remove it. Once the director validated the marks, only the director changes them, with a reason."""
        cls, teacher = self._algharb_teaching(class_id, subject_id or -1)
        term = self._algharb_term(term)
        subject = self.env["algharb.school.subject"].browse(int(subject_id or 0)).exists()
        if not subject or subject.level_id != cls.level_id:
            raise UserError(self.env._("Choose a subject of this class's level."))
        book = self._algharb_markbook(cls, subject, term, create=True)
        row = self._algharb_markbook_row(book, cls, term, teacher)
        if not row["can_edit"]:
            if book.state == "validated":
                raise UserError(self.env._("The director validated these marks: only the director can change them."))
            if row["late"]:
                raise UserError(self.env._("The deadline for this term's marks has passed: ask the office."))
            raise UserError(self.env._("These marks are handed in: ask the director to reopen them."))
        reason = (reason or "").strip()[:200]
        if book.state == "validated" and not reason:
            raise UserError(self.env._("Say why these validated marks change."))
        scale = cls.level_id._algharb_scale()
        count = subject._algharb_tests()
        pupils = set(cls.student_ids.ids)
        Grade = self.env["algharb.school.grade"]
        existing = {(g.student_id.id, g.kind, g.test): g for g in Grade.search([
            ("student_id", "in", list(pupils)), ("subject_id", "=", subject.id), ("year_id", "=", cls.year_id.id),
            ("term", "=", term)])}
        to_create, logs = [], []
        for sid, data in (marks or {}).items():
            sid = int(sid)
            if sid not in pupils:
                raise UserError(self.env._("A pupil is not in this class."))
            if isinstance(data, list):
                data = {"tests": data}
            slots = [("test", i, v) for i, v in enumerate((data.get("tests") or [])[:count], start=1)]
            for kind in ("activity", "oral"):
                if kind in data:
                    slots.append((kind, 1, data[kind]))
            for kind, test, value in slots:
                cell = self._algharb_cell_in(value, scale)
                grade = existing.get((sid, kind, test))
                before = _code(grade._algharb_cell()) if grade else ""
                after = _code(cell)
                if before == after:
                    continue
                if book.state == "validated":
                    logs.append({"markbook_id": book.id, "student_id": sid, "kind": kind, "test": test,
                                 "before": before, "after": after, "reason": reason})
                if not cell:
                    grade.unlink()
                    continue
                vals = {"status": cell["status"], "mark": cell["mark"] or 0.0,
                        "has_makeup": cell["makeup"] is not None, "makeup": cell["makeup"] or 0.0}
                if grade:
                    grade.write(vals)
                else:
                    to_create.append({"student_id": sid, "subject_id": subject.id, "year_id": cls.year_id.id,
                                      "term": term, "kind": kind, "test": test, **vals})
        Grade.create(to_create)
        if logs:
            self.env["algharb.school.grade.log"].sudo().create(logs)
            self._algharb_check_risk(cls, term)
        return self.algharb_school_gradebook(cls.id, term, subject.id)

    @api.model
    def algharb_school_markbook_action(self, class_id, term, subject_id, action):
        """submit: the teacher (or the office) hands the marks in; validate: the director validates them (the
        families see them); reopen: the director gives them back for changes."""
        cls, teacher = self._algharb_teaching(class_id, subject_id or -1)
        term = self._algharb_term(term)
        subject = self.env["algharb.school.subject"].browse(int(subject_id or 0)).exists()
        if not subject or subject.level_id != cls.level_id:
            raise UserError(self.env._("Choose a subject of this class's level."))
        book = self._algharb_markbook(cls, subject, term, create=True)
        row = self._algharb_markbook_row(book, cls, term, teacher)
        now = fields.Datetime.now()
        if action == "submit" and row["can_submit"]:
            book.write({"state": "submitted", "submitted_by": self.env.uid, "submitted_on": now})
        elif action == "validate" and row["can_validate"]:
            vals = {"state": "validated", "validated_by": self.env.uid, "validated_on": now}
            if not book.submitted_on:
                vals.update(submitted_by=self.env.uid, submitted_on=now)
            book.write(vals)
            self._algharb_check_risk(cls, term)
        elif action == "reopen" and row["can_reopen"]:
            book.write({"state": "open", "validated_by": False, "validated_on": False})
        else:
            raise UserError(self.env._("You cannot do this with these marks."))
        return self.algharb_school_gradebook(cls.id, term, subject.id)

    @api.model
    def _algharb_markbook_states(self, cls, term):
        books = {b.subject_id.id: b for b in self.env["algharb.school.markbook"].sudo().search(
            [("class_id", "=", cls.id), ("term", "=", term)])}
        subjects = self.env["algharb.school.subject"].search([("level_id", "=", cls.level_id.id)])
        has_marks = set(self.env["algharb.school.grade"].sudo().search([
            ("student_id.class_id", "=", cls.id), ("year_id", "=", cls.year_id.id), ("term", "=", term)]).subject_id.ids)
        return [{"id": s.id, "name": s.name, "state": books[s.id].state if s.id in books else "open",
                 "has_marks": s.id in has_marks} for s in subjects]

    # ------------------------------------------------------------------ settings
    @api.model
    def algharb_school_assessment_settings(self):
        self._algharb_check()
        c = self.env.company
        levels = self.env["algharb.school.level"].search([("company_id", "=", c.id)])
        years = self.env["algharb.school.year"].search([("company_id", "=", c.id)], limit=3)
        return {
            "levels": [{"id": lv.id, "name": lv.name, "cycle": lv.cycle, "tests": lv.algharb_tests,
                        "scale": lv.algharb_mark_scale, "effective_scale": lv._algharb_scale(),
                        "activity_weight": lv.algharb_activity_weight, "oral_weight": lv.algharb_oral_weight,
                        "subjects": [{"id": s.id, "name": s.name, "tests": s.algharb_tests} for s in
                                     self.env["algharb.school.subject"].search([("level_id", "=", lv.id)])]}
                       for lv in levels],
            "years": [{"id": y.id, "name": y.name, "deadline_1": _ds(y.algharb_marks_deadline_1),
                       "deadline_2": _ds(y.algharb_marks_deadline_2)} for y in years],
            "rules": {"absent_zero": c.algharb_school_absent_zero, "honour": c.algharb_school_honour,
                      "congrats": c.algharb_school_congrats, "encourage": c.algharb_school_encourage,
                      "warning": c.algharb_school_warning, "risk_floor": c.algharb_school_risk_floor,
                      "risk_drop": c.algharb_school_risk_drop, "risk_family": c.algharb_school_risk_family,
                      "pass_average": c.algharb_school_pass_average},
            "manager": self._algharb_is_manager(),
        }

    @api.model
    def algharb_school_assessment_save(self, vals):
        """vals: levels {id: {tests, scale, activity_weight, oral_weight}}, subjects {id: tests},
        years {id: {deadline_1, deadline_2}}, rules {absent_zero, honour, ..., risk_family} (averages out of 20)."""
        self._algharb_check(manager=True)
        vals = vals or {}
        for lid, data in (vals.get("levels") or {}).items():
            level = self._algharb_get("algharb.school.level", lid).sudo()
            scale = str(data.get("scale") or "auto")
            if scale not in ("auto", "10", "20"):
                raise UserError(self.env._("Marks are out of 10 or 20."))
            level.write({
                "algharb_tests": int(_num(self.env, data.get("tests") or 4, self.env._("The number of tests"), 4) or 1),
                "algharb_mark_scale": scale,
                "algharb_activity_weight": _num(self.env, data.get("activity_weight"), self.env._("A weight"), 4),
                "algharb_oral_weight": _num(self.env, data.get("oral_weight"), self.env._("A weight"), 4)})
        for sid, tests in (vals.get("subjects") or {}).items():
            subject = self.env["algharb.school.subject"].sudo().browse(int(sid)).exists()
            if not subject or subject.company_id != self.env.company:
                raise UserError(self.env._("This record no longer exists."))
            subject.algharb_tests = int(_num(self.env, tests, self.env._("The number of tests"), 4))
        for yid, data in (vals.get("years") or {}).items():
            year = self._algharb_get("algharb.school.year", yid).sudo()
            first = _date(self.env, data.get("deadline_1"), self.env._("The deadline"))
            second = _date(self.env, data.get("deadline_2"), self.env._("The deadline"))
            for day in (first, second):
                if day and not year.date_start <= day <= year.date_end:
                    raise UserError(self.env._("The date is outside the school year."))
            year.write({"algharb_marks_deadline_1": first, "algharb_marks_deadline_2": second})
        rules = vals.get("rules")
        if rules:
            label = self.env._("An average")
            self.env.company.sudo().write({
                "algharb_school_absent_zero": bool(rules.get("absent_zero")),
                "algharb_school_honour": _num(self.env, rules.get("honour"), label, 20),
                "algharb_school_congrats": _num(self.env, rules.get("congrats"), label, 20),
                "algharb_school_encourage": _num(self.env, rules.get("encourage"), label, 20),
                "algharb_school_warning": _num(self.env, rules.get("warning"), label, 20),
                "algharb_school_risk_floor": _num(self.env, rules.get("risk_floor"), label, 20),
                "algharb_school_risk_drop": _num(self.env, rules.get("risk_drop"), label, 20),
                "algharb_school_risk_family": bool(rules.get("risk_family")),
            })
            c = self.env.company
            if not c.algharb_school_honour >= c.algharb_school_congrats >= c.algharb_school_encourage:
                raise UserError(self.env._("The honour roll needs the highest average, then congratulations, then "
                                           "encouragement."))
        return self.algharb_school_assessment_settings()

    # ------------------------------------------------------------------ class council
    @api.model
    def _algharb_council_rec(self, cls, term, create=False):
        Council = self.env["algharb.school.council"]
        council = Council.search([("class_id", "=", cls.id), ("term", "=", term)], limit=1)
        if not council and create:
            council = Council.create({"class_id": cls.id, "term": term})
        return council

    @api.model
    def algharb_school_council(self, class_id, term="1"):
        """The class council of a term: every pupil's average, rank, mention, absences, incidents and change since
        the previous term, the proposed and decided council decision and remark; the class's statistics; where
        each subject's marks stand."""
        self._algharb_check()
        cls = self._algharb_class(class_id)
        term = self._algharb_term(term)
        company = cls.company_id
        scale = cls.level_id._algharb_scale()
        council = self._algharb_council_rec(cls, term)
        pupils = cls.student_ids.filtered(lambda s: s.state == "enrolled").sorted("name")
        sc = lambda v: _f(to_scale(v, scale))  # noqa: E731
        result = {"class": self._algharb_class_row(cls), "term": term, "scale": scale,
                  "council": {"date": _ds(council.date), "attendees": council.attendees or "",
                              "notes": council.notes or "", "state": council.state or "draft",
                              "closed_by": council.closed_by.name or "", "closed_on": _dt(council.closed_on)},
                  "can_close": self._algharb_is_manager(), "markbooks": self._algharb_markbook_states(cls, term),
                  "pupils": [], "subjects": [], "stats": {}}
        if not pupils:
            return result
        subjects, results, rank, _sr, _stats = pupils[0]._algharb_class_results(term)
        previous = pupils[0]._algharb_class_results("1")[1] if term == "2" else {}
        remarks = {r.student_id.id: r for r in self.env["algharb.school.remark"].search([
            ("student_id", "in", pupils.ids), ("year_id", "=", cls.year_id.id), ("term", "=", term)])}
        start, end = cls.year_id._term_dates(term)
        absences = self.env["algharb.school.absence"].search([
            ("student_id", "in", pupils.ids), ("date", ">=", start), ("date", "<=", end)])
        incidents = self.env["algharb.school.incident"].search([
            ("student_id", "in", pupils.ids), ("state", "=", "decided"), ("date", ">=", start), ("date", "<=", end)])
        thresholds = company._algharb_distinction_thresholds()
        pass_mark = company.algharb_school_pass_average
        for p in pupils:
            avg = results[p.id]["average"]
            prev = previous.get(p.id, {}).get("average") if previous else None
            mine = absences.filtered(lambda a, p=p: a.student_id == p)
            remark = remarks.get(p.id)
            result["pupils"].append({
                "id": p.id, "name": p.name, "average": sc(avg), "rank": rank[p.id], "mention": mention(avg),
                "previous": sc(prev), "delta": _f(to_scale(avg - prev, scale)) if avg is not None and prev is not None else None,
                "suggested": suggested_distinction(avg, thresholds),
                "distinction": remark.distinction if remark and remark.distinction else None,
                "remark": remark.remark or "" if remark else "",
                "absent": len(mine.filtered(lambda a: a.kind == "absent")),
                "unjustified": len(mine.filtered(lambda a: a.kind == "absent" and not a.justified)),
                "late": len(mine.filtered(lambda a: a.kind == "late")),
                "incidents": len(incidents.filtered(lambda i, p=p: i.student_id == p)),
                "risk": risk_reasons(avg, prev, company.algharb_school_risk_floor, company.algharb_school_risk_drop),
                "subjects": {str(s.id): sc(results[p.id]["subjects"][s.id]["average"]) for s in subjects}})
        averages = [results[p.id]["average"] for p in pupils]
        given = [a for a in averages if a is not None]
        result["stats"] = {
            "count": len(given), "class_average": sc(mean(given)), "best": sc(max(given) if given else None),
            "lowest": sc(min(given) if given else None), "success": _f(success_rate(given, pass_mark)),
            "pass_mark": sc(pass_mark), "distribution": distribution(given),
            "distinctions": {k: sum(1 for r in result["pupils"] if r["distinction"] == k) for k in DISTINCTIONS}}
        for s in subjects:
            values = [results[p.id]["subjects"][s.id]["average"] for p in pupils]
            given_s = [v for v in values if v is not None]
            result["subjects"].append({
                "id": s.id, "name": s.name, "coefficient": s.coefficient, "average": sc(mean(given_s)),
                "success": _f(success_rate(given_s, pass_mark)), "best": sc(max(given_s) if given_s else None),
                "lowest": sc(min(given_s) if given_s else None)})
        return result

    @api.model
    def algharb_school_council_save(self, class_id, term, vals=None, pupils=None, suggest=False):
        """vals: {date, attendees, notes}; pupils: {student_id: {remark, distinction}}. suggest: give each pupil
        without a decision the proposed one."""
        self._algharb_check()
        cls = self._algharb_class(class_id)
        term = self._algharb_term(term)
        council = self._algharb_council_rec(cls, term, create=True)
        if council.state == "closed":
            raise UserError(self.env._("This council is closed: the director can reopen it."))
        vals = vals or {}
        council.write({"date": _date(self.env, vals.get("date"), self.env._("The date")) or council.date,
                       "attendees": (vals.get("attendees") if "attendees" in vals else council.attendees or "")[:2000],
                       "notes": (vals.get("notes") if "notes" in vals else council.notes or "")[:4000]})
        Remark = self.env["algharb.school.remark"]
        existing = {r.student_id.id: r for r in Remark.search(
            [("student_id", "in", cls.student_ids.ids), ("year_id", "=", cls.year_id.id), ("term", "=", term)])}
        proposals = {}
        if suggest:
            proposals = {r["id"]: r["suggested"] for r in self.algharb_school_council(cls.id, term)["pupils"]}
        rows = {int(k): v for k, v in (pupils or {}).items()}
        for sid in set(rows) | set(proposals):
            if sid not in cls.student_ids.ids:
                raise UserError(self.env._("A pupil is not in this class."))
            data = rows.get(sid, {})
            remark = existing.get(sid)
            distinction = data.get("distinction") if "distinction" in data else (remark.distinction if remark else None)
            if suggest and not distinction:
                distinction = proposals.get(sid)
            if distinction and distinction not in DISTINCTIONS:
                raise UserError(self.env._("Choose one of the council's decisions."))
            text = (data.get("remark") if "remark" in data else (remark.remark if remark else "")) or ""
            text = text.strip()[:500]
            if remark:
                remark.write({"remark": text, "distinction": distinction or False})
            elif text or distinction:
                Remark.create({"student_id": sid, "year_id": cls.year_id.id, "term": term, "remark": text,
                               "distinction": distinction or False})
        return self.algharb_school_council(cls.id, term)

    @api.model
    def algharb_school_council_close(self, class_id, term, close=True):
        self._algharb_check(manager=True)
        cls = self._algharb_class(class_id)
        term = self._algharb_term(term)
        council = self._algharb_council_rec(cls, term, create=True)
        if close:
            council.write({"state": "closed", "closed_by": self.env.uid, "closed_on": fields.Datetime.now(),
                           "date": council.date or fields.Date.context_today(self)})
        else:
            council.write({"state": "draft", "closed_by": False, "closed_on": False})
        return self.algharb_school_council(cls.id, term)

    @api.model
    def algharb_school_remarks_save(self, class_id, term, remarks):
        cls = self._algharb_class(class_id)
        if self._algharb_council_rec(cls, self._algharb_term(term)).state == "closed":
            raise UserError(self.env._("This council is closed: the director can reopen it."))
        return super().algharb_school_remarks_save(class_id, term, remarks)

    # ------------------------------------------------------------------ analysis and early warning
    @api.model
    def algharb_school_marks_analysis(self, term="1", level_id=None):
        """For the current school year: each class's results (average, success rate, spread), each subject across
        the classes of a level, each teacher's classes, the change since the first term, and the pupils flagged."""
        self._algharb_check()
        term = self._algharb_term(term)
        year = self.env["algharb.school.year"]._current()
        Class = self.env["algharb.school.class"]
        classes = Class.search([("year_id", "=", year.id)], order="level_id, name") if year else Class
        if level_id:
            classes = classes.filtered(lambda c: c.level_id.id == int(level_id))
        pass_mark = self.env.company.algharb_school_pass_average
        rows, by_subject, teachers = [], {}, []
        for cls in classes:
            pupils = cls.student_ids.filtered(lambda s: s.state == "enrolled")
            scale = cls.level_id._algharb_scale()
            sc = lambda v, scale=scale: _f(to_scale(v, scale))  # noqa: E731
            books = self._algharb_markbook_states(cls, term)
            row = {"id": cls.id, "name": cls.name, "level_id": cls.level_id.id, "level_name": cls.level_id.name,
                   "scale": scale, "pupils": len(pupils), "count": 0, "average": None, "success": None,
                   "best": None, "lowest": None, "distribution": [0] * 6, "previous": None,
                   "validated": sum(1 for b in books if b["state"] == "validated"),
                   "subjects": len(books)}
            if pupils:
                subjects, results, _rank, _sr, _st = pupils[0]._algharb_class_results(term)
                given = [r["average"] for pid, r in results.items() if pid in pupils.ids and r["average"] is not None]
                row.update(count=len(given), average=sc(mean(given)), success=_f(success_rate(given, pass_mark)),
                           best=sc(max(given) if given else None), lowest=sc(min(given) if given else None),
                           distribution=distribution(given))
                if term == "2":
                    first = pupils[0]._algharb_class_results("1")[1]
                    row["previous"] = sc(mean([r["average"] for pid, r in first.items() if pid in pupils.ids]))
                assignments = cls.sudo().assignment_ids
                for s in subjects:
                    values = [results[p.id]["subjects"][s.id]["average"] for p in pupils]
                    given_s = [v for v in values if v is not None]
                    entry = by_subject.setdefault((cls.level_id.id, s.name), {
                        "level_id": cls.level_id.id, "level_name": cls.level_id.name, "subject": s.name,
                        "scale": scale, "classes": []})
                    entry["classes"].append({"class": cls.name, "average": sc(mean(given_s)),
                                             "success": _f(success_rate(given_s, pass_mark))})
                    for a in assignments.filtered(lambda a, s=s: a.subject_id == s and a.teacher_id):
                        teachers.append({"teacher": a.teacher_id.name, "subject": s.name, "class": cls.name,
                                         "scale": scale, "average": sc(mean(given_s)),
                                         "success": _f(success_rate(given_s, pass_mark)), "count": len(given_s)})
            rows.append(row)
        risks = self.env["algharb.school.risk"].search(
            [("year_id", "=", year.id), ("term", "=", term), ("class_id", "in", classes.ids)]) if year else []
        flagged = {}
        for r in risks:
            scale = r.class_id.level_id._algharb_scale() if r.class_id else 20
            entry = flagged.setdefault(r.student_id.id, {
                "id": r.student_id.id, "name": r.student_id.name, "class": r.class_id.name or "", "scale": scale,
                "average": _f(to_scale(r.average, scale)), "previous": None, "reasons": []})
            entry["reasons"].append(r.reason)
            if r.reason == "drop":
                entry["previous"] = _f(to_scale(r.previous, scale))
        levels = self.env["algharb.school.level"].search([("company_id", "=", self.env.company.id)])
        return {"year": year.name if year else "", "term": term, "pass_average": pass_mark,
                "levels": [{"id": lv.id, "name": lv.name} for lv in levels], "level_id": int(level_id or 0) or None,
                "classes": rows, "subjects": sorted(by_subject.values(), key=lambda e: (e["level_name"], e["subject"])),
                "teachers": sorted(teachers, key=lambda t: (t["teacher"], t["subject"], t["class"])),
                "risks": sorted(flagged.values(), key=lambda e: (e["class"], e["name"]))}

    @api.model
    def _algharb_check_risk(self, cls, term):
        """Flags (once) the class's pupils whose validated marks put their term average under the school's floor
        or show a fall since the first term, clears those back up, and tells the newly flagged ones."""
        cls = cls.sudo()
        pupils = cls.student_ids.filtered(lambda s: s.state == "enrolled")
        if not pupils:
            return
        company = cls.company_id
        results = pupils[0]._algharb_class_results(term, validated_only=True)[1]
        previous = pupils[0]._algharb_class_results("1", validated_only=True)[1] if term == "2" else {}
        Risk = self.env["algharb.school.risk"].sudo().with_context(active_test=False)
        existing = {(r.student_id.id, r.reason): r for r in Risk.search(
            [("student_id", "in", pupils.ids), ("year_id", "=", cls.year_id.id), ("term", "=", term)])}
        new = Risk.browse()
        for p in pupils:
            avg = results.get(p.id, {}).get("average")
            prev = previous.get(p.id, {}).get("average") if previous else None
            reasons = risk_reasons(avg, prev, company.algharb_school_risk_floor, company.algharb_school_risk_drop)
            for reason in ("low", "drop"):
                risk = existing.get((p.id, reason))
                if reason in reasons:
                    vals = {"average": float(avg), "previous": float(prev or 0), "class_id": cls.id}
                    if risk:
                        if not risk.active:
                            new |= risk
                        risk.write({**vals, "active": True})
                    else:
                        new |= Risk.create({"student_id": p.id, "year_id": cls.year_id.id, "term": term,
                                            "reason": reason, **vals})
                elif risk and risk.active:
                    risk.active = False
        if new:
            self._algharb_notify_risk(new)

    @api.model
    def _algharb_notify_risk(self, risks):
        """Hook: the parents' portal tells the director and the families."""
        return risks

    @api.model
    def algharb_school_dashboard(self):
        result = super().algharb_school_dashboard()
        year = self.env["algharb.school.year"]._current()
        if not year or not result.get("year"):
            return result
        term = result.get("term") or "1"
        books = [b for cls in year.class_ids for b in self._algharb_markbook_states(cls, term) if b["has_marks"]]
        result["marks"] = {
            "term": term, "books": len(books), "validated": sum(1 for b in books if b["state"] == "validated"),
            "submitted": sum(1 for b in books if b["state"] == "submitted"),
            "risks": len(set(self.env["algharb.school.risk"].search(
                [("year_id", "=", year.id), ("term", "=", term)]).student_id.ids)),
        }
        return result

    @api.model
    def algharb_school_year_end(self, year_id=None):
        """Adds each pupil's class council decisions of both terms and the level's scale (averages stay out of 20)."""
        result = super().algharb_school_year_end(year_id)
        if not result.get("year"):
            return result
        remarks = {(r.student_id.id, r.term): r.distinction for r in self.env["algharb.school.remark"].search(
            [("year_id", "=", result["year"]["id"]), ("distinction", "!=", False)])}
        Class = self.env["algharb.school.class"]
        for cls in result["classes"]:
            cls["scale"] = Class.browse(cls["id"]).level_id._algharb_scale()
            for p in cls["pupils"]:
                p["distinction_1"] = remarks.get((p["id"], "1"))
                p["distinction_2"] = remarks.get((p["id"], "2"))
        return result

    @api.model
    def algharb_school_level_save(self, vals):
        row = super().algharb_school_level_save(vals)
        if (vals or {}).get("mark_scale") in ("auto", "10", "20"):
            self._algharb_get("algharb.school.level", row["id"]).sudo().algharb_mark_scale = vals["mark_scale"]
        return row
