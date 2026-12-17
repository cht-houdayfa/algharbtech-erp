from datetime import timedelta

from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError

from ..lib.ma_calendar import NAMES, has_breaks, official_calendar
from .calendar import KINDS
from .school_api import _date, _ds
from .teachers_api import STAFF, TEACHER


class AlgharbStudent(models.Model):
    """School calendar API: public holidays, school breaks, closures and events."""
    _inherit = "algharb.student"

    @api.model
    def _algharb_calendar_row(self, r):
        return {"id": r.id, "name": r.name, "kind": r.kind, "date_from": _ds(r.date_from), "date_to": _ds(r.date_to),
                "closed": r.closed, "estimated": r.estimated, "note": r.note or "", "official": bool(r.official_key),
                "level_ids": r.level_ids.ids, "levels": r.level_ids.sorted("sequence").mapped("name")}

    @api.model
    def _algharb_school_days(self, start, end, closed):
        """Weekdays (Monday to Saturday) between start and end that are not in closed."""
        n, day = 0, start
        while day <= end:
            if day.weekday() <= 5 and day not in closed:
                n += 1
            day += timedelta(days=1)
        return n

    @api.model
    def algharb_school_calendar(self, year_id=None):
        """The calendar of a school year (the current one by default): its entries, and the school days left once
        the whole-school days off are taken out. Office staff and teachers."""
        staff = self.env.user.has_group(STAFF)
        if not staff and not self.env.user.has_group(TEACHER):
            raise AccessError(self.env._("Only the school's staff can use this screen."))
        Year = self.env["algharb.school.year"].sudo()
        year = Year.browse(int(year_id)).exists() if year_id else Year._current()
        if year and year.company_id != self.env.company:
            year = Year.browse()
        years = Year.search([("company_id", "=", self.env.company.id)], order="date_start desc")
        if not year:
            return {"year": None, "years": [self._algharb_year_row(y) for y in years], "entries": [], "staff": staff,
                    "kinds": [k for k, _l in KINDS], "levels": [], "today": _ds(fields.Date.context_today(self))}
        Cal = self.env["algharb.school.calendar"].sudo()
        entries = Cal.search(Cal._algharb_domain(year.date_start, year.date_end, closed=None))
        closed = Cal._algharb_closed_days(year.date_start, year.date_end, Cal.env["algharb.school.level"])
        levels = self.env["algharb.school.level"].sudo().search([("company_id", "=", self.env.company.id)], order="sequence")
        return {
            "year": self._algharb_year_row(year), "years": [self._algharb_year_row(y) for y in years], "staff": staff,
            "entries": [self._algharb_calendar_row(r) for r in entries],
            "school_days": self._algharb_school_days(year.date_start, year.date_end, closed),
            "days_off": len([d for d in closed if d.weekday() <= 5]),
            "has_official": has_breaks(year.date_start), "kinds": [k for k, _l in KINDS],
            "levels": [{"id": lv.id, "name": lv.name} for lv in levels],
            "today": _ds(fields.Date.context_today(self)),
        }

    @api.model
    def algharb_school_calendar_save(self, vals):
        """Adds or changes a calendar entry (office staff)."""
        self._algharb_check()
        vals = vals or {}
        Cal = self.env["algharb.school.calendar"]
        entry = Cal.browse(int(vals.get("id") or 0)).exists() if vals.get("id") else Cal
        if entry and entry.company_id != self.env.company:
            raise UserError(self.env._("This record no longer exists."))
        name = str(vals.get("name") or "").strip()[:120]
        if not name:
            raise UserError(self.env._("Give the day off or the event a name."))
        kind = vals.get("kind") or "closure"
        if kind not in dict(KINDS):
            raise UserError(self.env._("Unknown kind of calendar entry."))
        first = _date(self.env, vals.get("date_from"), self.env._("The first day"), required=True)
        last = _date(self.env, vals.get("date_to"), self.env._("The last day")) or first
        levels = self.env["algharb.school.level"].browse([int(i) for i in vals.get("level_ids") or []]).exists()
        if levels.filtered(lambda lv: lv.company_id != self.env.company):
            raise UserError(self.env._("This record no longer exists."))
        data = {"name": name, "kind": kind, "date_from": first, "date_to": last, "level_ids": [(6, 0, levels.ids)],
                "note": str(vals.get("note") or "").strip()[:200] or False, "estimated": bool(vals.get("estimated"))}
        if entry:
            if entry.official_key and entry.name != name:
                data.pop("name")  # an official holiday keeps its name in the three languages
            entry.write(data)
        else:
            entry = Cal.create(data)
        return self._algharb_calendar_row(entry)

    @api.model
    def algharb_school_calendar_delete(self, entry_id):
        self._algharb_check()
        entry = self.env["algharb.school.calendar"].browse(int(entry_id or 0)).exists()
        if not entry or entry.company_id != self.env.company:
            raise UserError(self.env._("This record no longer exists."))
        entry.unlink()
        return True

    @api.model
    def algharb_school_calendar_load(self, year_id):
        """Adds Morocco's public holidays and the Ministry's school breaks of a school year (those already loaded
        are left as they are). Returns how many were added."""
        self._algharb_check()
        year = self.env["algharb.school.year"].browse(int(year_id or 0)).exists()
        if not year or year.company_id != self.env.company:
            raise UserError(self.env._("This record no longer exists."))
        Cal = self.env["algharb.school.calendar"].with_context(algharb_calendar_load=True)
        existing = {(r.official_key, r.date_from) for r in Cal.search(
            [("company_id", "=", self.env.company.id), ("official_key", "!=", False)])}
        installed = {code for code, _n in self.env["res.lang"].get_installed()}
        added = 0
        for row in official_calendar(year.date_start, year.date_end):
            if (row["key"], row["date_from"]) in existing:
                continue
            en, fr, ar = NAMES[row["key"]]
            entry = Cal.create({"name": en, "kind": row["kind"], "date_from": row["date_from"],
                                "date_to": row["date_to"], "estimated": row["estimated"], "official_key": row["key"]})
            names = {code: text for code, text in (("fr_FR", fr), ("ar_001", ar)) if code in installed}
            if names:
                entry.update_field_translations("name", names)
            added += 1
        return {"added": added, "breaks": has_breaks(year.date_start)}

    @api.model
    def _algharb_calendar_upcoming(self, levels=None, days=60, limit=6):
        """Calendar entries from today on (for some levels, or the whole school), soonest first."""
        today = fields.Date.context_today(self)
        Cal = self.env["algharb.school.calendar"].sudo()
        domain = Cal._algharb_domain(today, today + timedelta(days=days), closed=None)
        if levels is not None:
            domain += ["|", ("level_ids", "=", False), ("level_ids", "in", levels.ids)]
        return [self._algharb_calendar_row(r) for r in Cal.search(domain, limit=limit)]
