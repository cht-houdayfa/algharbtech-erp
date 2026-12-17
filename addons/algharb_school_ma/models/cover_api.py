from collections import defaultdict
from datetime import timedelta

from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError

from ..lib.school import format_time, parse_time
from .cover import REASONS, STATES, days_between
from .school_api import _date, _ds
from .teachers_api import STAFF

CANDIDATES = 8  # substitutes offered for a lesson


def _month(env, value):
    """First and last day of a "YYYY-MM" month (this month by default)."""
    today = fields.Date.context_today(env["algharb.student"])
    try:
        first = fields.Date.to_date(f"{value}-01") if value else today.replace(day=1)
    except (TypeError, ValueError):
        raise UserError(env._("Choose a month.")) from None
    last = (first.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)
    return first, last


class AlgharbStudent(models.Model):
    """Web frontend API: teachers' absences and what happens to the lessons they miss."""
    _inherit = "algharb.student"

    # ------------------------------------------------------------------ helpers

    @api.model
    def _algharb_cover_staff(self):
        if not self.env.user.has_group(STAFF):
            raise AccessError(self.env._("Only the school's office can manage teachers' absences."))

    @api.model
    def _algharb_absence_get(self, absence_id):
        absence = self.env["algharb.school.teacher.absence"].browse(int(absence_id or 0)).exists()
        if not absence or absence.company_id != self.env.company:
            raise UserError(self.env._("This record no longer exists."))
        return absence

    @api.model
    def _algharb_absence_row(self, a):
        lessons = a._lessons()
        decided = {(c.slot_id.id, c.date): c.state for c in a.cover_ids}
        states = [decided.get((s.id, d)) for d, s in lessons]
        return {"id": a.id, "teacher_id": a.teacher_id.id, "teacher_name": a.teacher_id.name,
                "date_from": _ds(a.date_from), "date_to": _ds(a.date_to), "partial": a.partial,
                "start": format_time(a.start) if a.partial else "", "end": format_time(a.end) if a.partial else "",
                "reason": a.reason, "justified": a.justified, "note": a.note or "",
                "lessons": len(lessons), "open": states.count(None), "covered": states.count("covered"),
                "study": states.count("study"), "cancelled": states.count("cancelled")}

    @api.model
    def _algharb_busy_map(self, days):
        """{(teacher id, day): [(start, end)]} of every teacher's lessons, covers and absences on those days."""
        busy = defaultdict(list)
        if not days:
            return busy
        company = self.env.company
        Year = self.env["algharb.school.year"].sudo()
        slots_by_year = {}
        for day in days:
            year = Year._current(day)
            if not year:
                continue
            if year.id not in slots_by_year:
                slots_by_year[year.id] = self.env["algharb.school.slot"].sudo().search(
                    [("year_id", "=", year.id), ("teacher_id", "!=", False)])
            for s in slots_by_year[year.id].filtered(lambda s, d=day: s.weekday == str(d.weekday())):
                busy[(s.teacher_id.id, day)].append((s.start, s.end))
        for c in self.env["algharb.school.cover"].sudo().search(
                [("company_id", "=", company.id), ("date", "in", list(days)), ("substitute_id", "!=", False)]):
            busy[(c.substitute_id.id, c.date)].append((c.start, c.end, c.id))
        for a in self.env["algharb.school.teacher.absence"].sudo().search(
                [("company_id", "=", company.id), ("date_from", "<=", max(days)), ("date_to", ">=", min(days))]):
            for day in days:
                if a.date_from <= day <= a.date_to:
                    busy[(a.teacher_id.id, day)].append((a.start, a.end) if a.partial else (0.0, 24.0))
        return busy

    @api.model
    def _algharb_candidates(self, slot, day, absent, busy, teachers, covers_month, cover=None):
        """Teachers free during the lesson: who teaches the subject first, then who knows the class, then who has
        covered least this month."""
        subject = (slot.subject_id.name or "").strip().lower()
        rows = []
        for t in teachers:
            if t == absent:
                continue
            clash = any(b[0] < slot.end and b[1] > slot.start and not (cover and len(b) == 3 and b[2] == cover.id)
                        for b in busy.get((t.id, day), []))
            if clash:
                continue
            subjects = {(a.subject_id.name or "").strip().lower() for a in t.assignment_ids}
            same_subject = subject in subjects or (subject and subject in (t.specialty or "").lower())
            same_class = slot.class_id in t.assignment_ids.class_id
            rows.append({"id": t.id, "name": t.name, "same_subject": bool(same_subject), "same_class": bool(same_class),
                         "covers": covers_month.get(t.id, 0)})
        rows.sort(key=lambda r: (not r["same_subject"], not r["same_class"], r["covers"], r["name"]))
        return rows[:CANDIDATES]

    # ------------------------------------------------------------------ office

    @api.model
    def algharb_school_absences(self, month=None):
        """The month's teacher absences with how many of their lessons are still to decide, and the lessons to
        decide in the coming week."""
        self._algharb_cover_staff()
        first, last = _month(self.env, month)
        Absence = self.env["algharb.school.teacher.absence"]
        absences = Absence.search([("company_id", "=", self.env.company.id), ("date_from", "<=", last), ("date_to", ">=", first)])
        today = fields.Date.context_today(self)
        soon = Absence.search([("company_id", "=", self.env.company.id), ("date_from", "<=", today + timedelta(days=7)),
                               ("date_to", ">=", today)])
        to_decide = 0
        for a in soon:
            decided = {(c.slot_id.id, c.date) for c in a.cover_ids}
            to_decide += sum(1 for d, s in a._lessons() if today <= d <= today + timedelta(days=7) and (s.id, d) not in decided)
        teachers = self.env["algharb.school.teacher"].search([("company_id", "=", self.env.company.id)], order="name")
        return {"month": first.strftime("%Y-%m"), "date_from": _ds(first), "date_to": _ds(last), "today": _ds(today),
                "absences": [self._algharb_absence_row(a) for a in absences], "to_decide": to_decide,
                "teachers": [{"id": t.id, "name": t.name} for t in teachers],
                "reasons": [k for k, _l in REASONS], "states": [k for k, _l in STATES]}

    @api.model
    def algharb_school_absence_save(self, vals):
        """Records or changes an absence. Decisions on lessons it no longer covers are dropped."""
        self._algharb_cover_staff()
        vals = vals or {}
        Absence = self.env["algharb.school.teacher.absence"]
        absence = self._algharb_absence_get(vals["id"]) if vals.get("id") else Absence
        teacher = self.env["algharb.school.teacher"].browse(int(vals.get("teacher_id") or 0)).exists()
        if not teacher or teacher.company_id != self.env.company:
            raise UserError(self.env._("Choose the teacher."))
        start = _date(self.env, vals.get("date_from"), self.env._("The start date"), required=True)
        end = _date(self.env, vals.get("date_to"), self.env._("The end date")) or start
        reason = vals.get("reason") or "sick"
        if reason not in dict(REASONS):
            raise UserError(self.env._("Choose the reason."))
        partial = bool(vals.get("partial"))
        data = {"teacher_id": teacher.id, "date_from": start, "date_to": end, "partial": partial, "reason": reason,
                "justified": bool(vals.get("justified")), "note": str(vals.get("note") or "").strip()[:200] or False,
                "start": 0.0, "end": 0.0}
        if partial:
            data["start"], data["end"] = parse_time(vals.get("start")), parse_time(vals.get("end"))
            if data["start"] is None or data["end"] is None:
                raise UserError(self.env._("Enter the hours as 08:30."))
        if absence:
            absence.write(data)
            keep = {(s.id, d) for d, s in absence._lessons()}
            absence.cover_ids.filtered(lambda c: (c.slot_id.id, c.date) not in keep).unlink()
        else:
            absence = Absence.create({**data, "company_id": self.env.company.id})
        return self.algharb_school_absence_detail(absence.id)

    @api.model
    def algharb_school_absence_delete(self, absence_id):
        self._algharb_cover_staff()
        self._algharb_absence_get(absence_id).unlink()
        return True

    @api.model
    def algharb_school_absence_detail(self, absence_id):
        """The absence, every lesson it hits with its decision, and the free teachers who could cover each one."""
        self._algharb_cover_staff()
        absence = self._algharb_absence_get(absence_id)
        lessons = absence._lessons()
        days = sorted({d for d, _s in lessons})
        busy = self._algharb_busy_map(days)
        teachers = self.env["algharb.school.teacher"].sudo().search([("company_id", "=", self.env.company.id)], order="name")
        covers = {(c.slot_id.id, c.date): c for c in absence.cover_ids}
        months = {}
        for day in days:
            key = day.strftime("%Y-%m")
            if key not in months:
                first, last = _month(self.env, key)
                counts = defaultdict(int)
                for c in self.env["algharb.school.cover"].sudo().search([
                        ("company_id", "=", self.env.company.id), ("date", ">=", first), ("date", "<=", last),
                        ("substitute_id", "!=", False)]):
                    counts[c.substitute_id.id] += 1
                months[key] = counts
        rows = []
        for day, slot in lessons:
            cover = covers.get((slot.id, day))
            rows.append({
                "slot_id": slot.id, "date": _ds(day), "weekday": slot.weekday, "start": format_time(slot.start),
                "end": format_time(slot.end), "class_id": slot.class_id.id, "class_name": slot.class_id.name,
                "subject_name": slot.subject_id.name, "room_name": slot.room_id.name or "",
                "cover": {"state": cover.state, "substitute_id": cover.substitute_id.id or None,
                          "substitute_name": cover.substitute_id.name or "", "note": cover.note or ""} if cover else None,
                "candidates": self._algharb_candidates(slot, day, absence.teacher_id, busy, teachers,
                                                      months[day.strftime("%Y-%m")], cover),
            })
        return {"absence": self._algharb_absence_row(absence), "lessons": rows, "states": [k for k, _l in STATES],
                "reasons": [k for k, _l in REASONS],
                "teachers": [{"id": t.id, "name": t.name} for t in teachers]}

    @api.model
    def algharb_school_cover_set(self, absence_id, slot_id, date, state, substitute_id=None, note=None):
        """Decides what happens to one missed lesson: covered by a substitute, supervised study or cancelled; an
        empty state takes the decision back."""
        self._algharb_cover_staff()
        absence = self._algharb_absence_get(absence_id)
        day = _date(self.env, date, self.env._("The date"), required=True)
        slot = self.env["algharb.school.slot"].browse(int(slot_id or 0)).exists()
        if not slot or (day, slot) not in absence._lessons():
            raise UserError(self.env._("This lesson is not one the teacher misses."))
        Cover = self.env["algharb.school.cover"]
        cover = Cover.search([("slot_id", "=", slot.id), ("date", "=", day)], limit=1)
        if cover and cover.absence_id != absence:
            raise UserError(self.env._("This lesson is already decided under another absence."))
        if not state:
            cover.unlink()
            return self.algharb_school_absence_detail(absence.id)
        if state not in dict(STATES):
            raise UserError(self.env._("Choose what happens to the lesson."))
        substitute = self.env["algharb.school.teacher"].browse(int(substitute_id or 0)).exists() if state == "covered" else None
        if substitute and substitute.company_id != self.env.company:
            raise UserError(self.env._("Choose the substitute teacher."))
        data = {"state": state, "substitute_id": substitute.id if substitute else False,
                "note": str(note or "").strip()[:200] or False}
        if cover:
            cover.write(data)
        else:
            Cover.create({**data, "absence_id": absence.id, "slot_id": slot.id, "date": day})
        return self.algharb_school_absence_detail(absence.id)

    @api.model
    def algharb_school_cover_report(self, month=None):
        """Per teacher for the month: days away, hours missed and what became of them, and hours covered for others
        (for overtime pay)."""
        self._algharb_cover_staff()
        first, last = _month(self.env, month)
        stats = defaultdict(lambda: defaultdict(float))
        for a in self.env["algharb.school.teacher.absence"].search(
                [("company_id", "=", self.env.company.id), ("date_from", "<=", last), ("date_to", ">=", first)]):
            s = stats[a.teacher_id]
            for day in days_between(max(a.date_from, first), min(a.date_to, last)):
                s["days"] += 0.5 if a.partial else 1
            decided = {(c.slot_id.id, c.date): c.state for c in a.cover_ids}
            for day, slot in a._lessons():
                if first <= day <= last:
                    hours = slot.end - slot.start
                    s["missed"] += hours
                    s[decided.get((slot.id, day)) or "open"] += hours
        for c in self.env["algharb.school.cover"].search([("company_id", "=", self.env.company.id), ("date", ">=", first),
                                                          ("date", "<=", last), ("substitute_id", "!=", False)]):
            stats[c.substitute_id]["given"] += c.end - c.start
            stats[c.substitute_id]["given_count"] += 1
        rows = [{"teacher_id": t.id, "teacher_name": t.name, "days": s["days"], "missed": round(s["missed"], 2),
                 "covered": round(s["covered"], 2), "study": round(s["study"], 2), "cancelled": round(s["cancelled"], 2),
                 "open": round(s["open"], 2), "given": round(s["given"], 2), "given_count": int(s["given_count"])}
                for t, s in stats.items()]
        rows.sort(key=lambda r: r["teacher_name"])
        return {"month": first.strftime("%Y-%m"), "date_from": _ds(first), "date_to": _ds(last), "rows": rows}

    # ------------------------------------------------------------------ teachers' area

    @api.model
    def algharb_teacher_home(self, date=None):
        """Adds the lessons the teacher covers for colleagues this week, and the lessons of theirs that are covered."""
        res = super().algharb_teacher_home(date)
        teacher = self._algharb_me()
        day = fields.Date.to_date(res["date"])
        covers = self.env["algharb.school.cover"].sudo().search([
            ("substitute_id", "=", teacher.id), ("date", ">=", day), ("date", "<=", day + timedelta(days=7))])
        res["covers"] = [{"date": _ds(c.date), "start": format_time(c.start), "end": format_time(c.end),
                          "class_id": c.class_id.id, "class_name": c.class_id.name, "subject_name": c.subject_id.name,
                          "room_name": c.slot_id.room_id.name or "", "absent_name": c.absence_id.teacher_id.name,
                          "note": c.note or ""} for c in covers]
        return res
