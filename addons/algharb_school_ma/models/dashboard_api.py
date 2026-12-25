from collections import Counter, defaultdict
from datetime import timedelta

from odoo import api, fields, models

from ..lib.school import paid_share, rate, school_months
from .admission import OPEN_STATES
from .diary_api import week_of
from .school_api import _ds


class AlgharbStudent(models.Model):
    """Web frontend API: the director's dashboard, the school's figures of the current year in one call."""
    _inherit = "algharb.student"

    @api.model
    def _algharb_dashboard_money(self, year, classes, today):
        """Fees billed and collected per month of the year, and what each class's families still owe."""
        charges = self.env["algharb.school.charge"].search([
            ("company_id", "=", self.env.company.id), ("year_id", "=", year.id), ("move_id.state", "=", "posted"),
            ("move_id.move_type", "=", "out_invoice")])
        # Credit notes take their fees off what was billed: only the rest can be paid.
        notes = self.env["account.move"].sudo()._read_group(
            [("reversed_entry_id", "in", charges.move_id.ids), ("move_type", "=", "out_refund"), ("state", "=", "posted")],
            ["reversed_entry_id"], ["amount_total:sum"])
        credited = {move.id: amount for move, amount in notes}
        share = {m.id: paid_share(m.amount_total - credited.get(m.id, 0.0), m.amount_residual) for m in charges.move_id}
        months = {_ds(m): {"month": _ds(m), "billed": 0.0, "collected": 0.0}
                  for m in school_months(year.date_start, year.date_end)}
        per_class = defaultdict(lambda: {"billed": 0.0, "due": 0.0, "overdue": 0.0})
        class_of = {s.id: s.class_id.id for c in classes for s in c.student_ids}
        for ch in charges:
            paid = share[ch.move_id.id]
            row = months.setdefault(_ds(ch.month), {"month": _ds(ch.month), "billed": 0.0, "collected": 0.0})
            net = ch.net - ch.credited
            row["billed"] += net
            row["collected"] += net * paid
            cls = class_of.get(ch.student_id.id)
            if cls:
                due = net * (1 - paid)
                per_class[cls]["billed"] += net
                per_class[cls]["due"] += due
                if (ch.move_id.invoice_date_due or ch.move_id.invoice_date) < today:
                    per_class[cls]["overdue"] += due
        rows = [dict(r, billed=round(r["billed"], 2), collected=round(r["collected"], 2))
                for r in sorted(months.values(), key=lambda r: r["month"])]
        return rows, per_class

    @api.model
    def _algharb_dashboard_attendance(self, classes, start, end):
        """Per class over [start, end]: rolls taken, absences, lateness, unjustified absences; per pupil too."""
        rolls = self.env["algharb.school.roll"].search([
            ("class_id", "in", classes.ids), ("date", ">=", start), ("date", "<=", end)])
        roll_count = Counter(rolls.mapped("class_id.id"))
        per_class = defaultdict(Counter)
        per_pupil = defaultdict(Counter)
        for line in rolls.line_ids:
            key = line.kind if line.kind == "late" else ("absent_ok" if line.justified else "absent")
            per_class[line.roll_id.class_id.id][key] += 1
            per_pupil[line.student_id][key] += 1
        return roll_count, per_class, per_pupil

    @api.model
    def _algharb_dashboard_results(self, classes, year, pass_average):
        """The latest term with marks and, per class, its average, pass rate and pupils below the pass mark."""
        Grade = self.env["algharb.school.grade"]
        term = "2" if Grade.search_count([("year_id", "=", year.id), ("term", "=", "2")], limit=1) else "1"
        per_class, at_risk = {}, []
        for cls in classes:
            pupils = cls.student_ids.filtered(lambda s: s.state == "enrolled")
            if not pupils:
                continue
            _subjects, results, _rank, _sr, stats = pupils[0]._algharb_class_results(term)
            averages = {pid: float(r["average"]) for pid, r in results.items() if r["average"] is not None}
            below = [pid for pid, avg in averages.items() if avg < pass_average]
            per_class[cls.id] = {"average": float(stats["class_average"]) if stats["class_average"] is not None else None, "marked": len(averages),
                                 "pass_rate": rate(len(averages) - len(below), len(averages)), "below": len(below)}
            names = {p.id: p.name for p in pupils}
            at_risk += [{"id": pid, "name": names.get(pid, ""), "class_name": cls.name, "average": round(averages[pid], 2)}
                        for pid in below if pid in names]
        return term, per_class, sorted(at_risk, key=lambda r: r["average"])

    @api.model
    def _algharb_dashboard_diary(self, classes, today):
        """This school week up to today: the timetable's lessons (class, subject, day) and those written in the diary."""
        monday, _sat = week_of(today)
        last = min(today.weekday(), 5)
        slots = self.env["algharb.school.slot"].search([("class_id", "in", classes.ids)])
        planned = defaultdict(set)
        for s in slots:
            if int(s.weekday) <= last:
                planned[s.class_id.id].add((s.subject_id.id, int(s.weekday)))
        entries = self.env["algharb.school.diary"].search([
            ("class_id", "in", classes.ids), ("date", ">=", monday), ("date", "<=", today)])
        written = defaultdict(set)
        for e in entries:
            written[e.class_id.id].add((e.subject_id.id, e.date.weekday()))
        return {cid: (len(planned[cid] & written[cid]), len(planned[cid])) for cid in classes.ids}, \
            len(entries.filtered("homework"))

    @api.model
    def algharb_school_dashboard(self):
        """The director's dashboard of the current school year: seats, fees, attendance (last 30 days), results of
        the latest term, class diary this week, admissions and families' messages."""
        self._algharb_check()
        company = self.env.company
        today = fields.Date.context_today(self)
        year = self.env["algharb.school.year"]._current()
        if not year:
            return {"year": None, "currency": company.currency_id.name}
        classes = year.class_ids
        pass_average = company.algharb_school_pass_average or 10.0
        pupils = classes.student_ids.filtered(lambda s: s.state == "enrolled")
        end = min(today, year.date_end)
        start = max(year.date_start, end - timedelta(days=29))
        months, money = self._algharb_dashboard_money(year, classes, today)
        rolls, absences, per_pupil = self._algharb_dashboard_attendance(classes, start, end)
        term, results, at_risk = self._algharb_dashboard_results(classes, year, pass_average)
        diary, homework = self._algharb_dashboard_diary(classes, today) if year.date_start <= today <= year.date_end \
            else ({}, 0)
        rolls_today = set(self.env["algharb.school.roll"].search(
            [("class_id", "in", classes.ids), ("date", "=", today)]).mapped("class_id.id"))
        balances, overdue = self._algharb_balances(pupils.guardian_id)
        guardians = {g.id: g for g in pupils.guardian_id}
        late_families = sorted(((pid, amount) for pid, amount in overdue.items() if amount > 0),
                               key=lambda x: -x[1])[:8]

        class_rows = []
        for cls in classes:
            count = len(cls.student_ids.filtered(lambda s: s.state == "enrolled"))
            a = absences.get(cls.id, Counter())
            covered, planned = diary.get(cls.id, (0, 0))
            m = money.get(cls.id, {"billed": 0.0, "due": 0.0, "overdue": 0.0})
            res = results.get(cls.id, {})
            class_rows.append({
                "id": cls.id, "name": cls.name, "level_name": cls.level_id.name, "teacher": cls.teacher or "",
                "students": count, "capacity": cls.capacity,
                "billed": round(m["billed"], 2), "due": round(m["due"], 2), "overdue": round(m["overdue"], 2),
                "collection_rate": rate(m["billed"] - m["due"], m["billed"]),
                "rolls": rolls.get(cls.id, 0), "absent": a["absent"] + a["absent_ok"], "unjustified": a["absent"],
                "late": a["late"], "absence_rate": rate(a["absent"] + a["absent_ok"], rolls.get(cls.id, 0) * count),
                "roll_today": cls.id in rolls_today,
                "average": round(res["average"], 2) if res.get("average") is not None else None,
                "pass_rate": res.get("pass_rate"), "below": res.get("below", 0), "marked": res.get("marked", 0),
                "diary_covered": covered, "diary_planned": planned,
            })

        billed = sum(r["billed"] for r in months)
        collected = sum(r["collected"] for r in months)
        lessons = sum(r["rolls"] * r["students"] for r in class_rows)
        absent = sum(r["absent"] for r in class_rows)
        marked = sum(r["marked"] for r in class_rows)
        below = sum(r["below"] for r in class_rows)
        planned = sum(r["diary_planned"] for r in class_rows)
        averages = [(r["average"], r["marked"]) for r in class_rows if r["average"] is not None]
        absentees = sorted(
            ({"id": p.id, "name": p.name, "class_name": p.class_id.name, "absent": c["absent"] + c["absent_ok"],
              "unjustified": c["absent"], "late": c["late"]} for p, c in per_pupil.items() if p in pupils),
            key=lambda r: (-r["unjustified"], -r["absent"], -r["late"]))
        Message = self.env["algharb.school.message"]
        return {
            "year": self._algharb_year_row(year), "currency": company.currency_id.name, "today": _ds(today),
            "pass_average": pass_average, "term": term, "window": {"start": _ds(start), "end": _ds(end)},
            "kpis": {
                "students": len(pupils), "capacity": sum(classes.mapped("capacity")),
                "families": len(pupils.guardian_id),
                "billed": round(billed, 2), "collected": round(collected, 2),
                "collection_rate": rate(collected, billed),
                "receivable": round(sum(v for v in balances.values() if v > 0), 2),
                "overdue": round(sum(overdue.values()), 2),
                "absence_rate": rate(absent, lessons), "unjustified": sum(r["unjustified"] for r in class_rows),
                "average": round(sum(a * n for a, n in averages) / sum(n for _a, n in averages), 2) if averages else None,
                "pass_rate": rate(marked - below, marked), "below": below,
                "diary_rate": rate(sum(r["diary_covered"] for r in class_rows), planned), "homework": homework,
                "rolls_today": len(rolls_today), "classes": len(classes),
                "admissions": self.env["algharb.school.application"].search_count([
                    ("company_id", "=", company.id), ("state", "in", OPEN_STATES)]),
                "unread": Message.search_count([("company_id", "=", company.id), ("author", "=", "family"),
                                                ("read_by_school", "=", False)]),
            },
            "months": months, "classes": class_rows,
            "late_families": [{"id": pid, "name": guardians[pid].name, "overdue": round(amount, 2),
                               "children": len(pupils.filtered(lambda s, g=pid: s.guardian_id.id == g))}
                              for pid, amount in late_families],
            "obs_alerts": self._algharb_obs_alerts(classes, today),
            "day_off": self.env["algharb.school.calendar"]._algharb_closed_on(today, self.env["algharb.school.level"]),
            "upcoming": self._algharb_calendar_upcoming(days=30, limit=3),
            "at_risk": at_risk[:10], "absentees": [r for r in absentees if r["absent"] or r["late"]][:8],
        }
