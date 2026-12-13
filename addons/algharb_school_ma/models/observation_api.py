from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone

from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError

from .diary_api import MANAGER
from .school_api import _date, _ds
from .teachers_api import STAFF

MAX_ITEMS = 300   # observations sent at once (a class's lesson)
BACK_DAYS = 7     # a teacher may record a lesson of the last week (a phone that stayed without signal)


class AlgharbStudent(models.Model):
    """Web frontend API: quick observations during a lesson (teachers' phones), the office's summaries and the
    kinds of observation the director sets."""
    _inherit = "algharb.student"

    @api.model
    def _algharb_obs_row(self, obs):
        return {"id": obs.id, "student_id": obs.student_id.id, "category_id": obs.category_id.id,
                "date": _ds(obs.date), "note": obs.note or "", "inform": obs.inform_family,
                "subject_name": obs.subject_id.name or "", "by": obs.user_id.name or "",
                "mine": obs.user_id == self.env.user}

    @api.model
    def _algharb_obs_categories(self, active_only=True):
        cats = self.env["algharb.school.obs.category"]._algharb_for(self.env.company)
        if active_only:
            cats = cats.filtered("active")
        return [{"id": c.id, "code": c.code or "", "name": c._label(), "custom_name": c.name or "", "icon": c.icon,
                 "polarity": c.polarity, "notify": c.notify, "threshold_count": c.threshold_count,
                 "threshold_days": c.threshold_days, "active": c.active} for c in cats]

    @api.model
    def _algharb_obs_lesson(self, class_id, subject_id, date):
        """The class (and subject) the user may observe on that day: office staff, or a teacher of the class."""
        cls, teacher = self._algharb_teaching(class_id, subject_id or None)
        subject = self.env["algharb.school.subject"].browse(int(subject_id or 0)).exists() if subject_id else None
        if subject and subject.level_id != cls.level_id:
            raise UserError(self.env._("This subject is not taught at this level."))
        day = _date(self.env, date, self.env._("The date")) or fields.Date.context_today(self)
        today = fields.Date.context_today(self)
        if day > today:
            raise UserError(self.env._("Observations cannot be recorded for a future day."))
        if teacher and day < today - timedelta(days=BACK_DAYS):
            raise UserError(self.env._("Observations can only be recorded for the last week."))
        return cls, subject, teacher, day

    @api.model
    def algharb_school_obs_sheet(self, class_id, subject_id=None, date=None):
        """The lesson's sheet: the kinds, the pupils and the day's observations in this class (and subject)."""
        self._algharb_require("observations")
        cls, subject, _teacher, day = self._algharb_obs_lesson(class_id, subject_id, date)
        pupils = cls.student_ids.filtered(lambda s: s.state == "enrolled" and s.enrolment_date <= day).sorted("name")
        domain = [("class_id", "=", cls.id), ("date", "=", day)]
        if subject:
            domain.append(("subject_id", "=", subject.id))
        obs = self.env["algharb.school.observation"].sudo().search(domain, order="id")
        return {
            "class": {"id": cls.id, "name": cls.name}, "subject": {"id": subject.id, "name": subject.name} if subject else None,
            "date": _ds(day), "today": _ds(fields.Date.context_today(self)),
            "categories": self._algharb_obs_categories(),
            "pupils": [{"id": p.id, "name": p.name} for p in pupils],
            "observations": [self._algharb_obs_row(o) for o in obs],
        }

    @api.model
    def algharb_school_obs_save(self, class_id, subject_id, date, items, request_id=None, taken_at=None):
        """Records the lesson's observations [{student_id, category_id, note, inform}] in one sending. A sending (its
        request_id) is applied once; pupils who left the class meanwhile are skipped."""
        self._algharb_require("observations")
        cls, subject, teacher, day = self._algharb_obs_lesson(class_id, subject_id, date)
        Obs = self.env["algharb.school.observation"].sudo()
        request_id = str(request_id or "")[:64] or False
        if request_id and Obs.search_count([("request_id", "=", request_id)]):
            return dict(self.algharb_school_obs_sheet(cls.id, subject.id if subject else None, _ds(day)), duplicate=True)
        if not isinstance(items, list) or len(items) > MAX_ITEMS:
            raise UserError(self.env._("Too many observations at once."))
        now = fields.Datetime.now()
        when = now
        if taken_at not in (None, False, ""):
            try:
                when = min(datetime.fromtimestamp(float(taken_at) / 1000, timezone.utc).replace(tzinfo=None), now)
            except (TypeError, ValueError, OverflowError, OSError):
                raise UserError(self.env._("The time of the observations is not valid.")) from None
        pupils = set(cls.student_ids.filtered(lambda s: s.state == "enrolled").ids)
        cats = {c["id"] for c in self._algharb_obs_categories()}
        vals = []
        for item in items:
            if not isinstance(item, dict):
                continue
            sid, cid = int(item.get("student_id") or 0), int(item.get("category_id") or 0)
            if cid not in cats:
                raise UserError(self.env._("This kind of observation is not used by the school."))
            if sid not in pupils:
                if request_id:
                    continue  # left the class after the lesson
                raise UserError(self.env._("A pupil is not in this class."))
            vals.append({"student_id": sid, "class_id": cls.id, "subject_id": subject.id if subject else False,
                         "teacher_id": teacher.id if teacher else False, "user_id": self.env.uid, "date": day,
                         "category_id": cid, "note": str(item.get("note") or "").strip()[:200] or False,
                         "inform_family": bool(item.get("inform")), "request_id": request_id, "taken_at": when})
        Obs.create(vals)
        return self.algharb_school_obs_sheet(cls.id, subject.id if subject else None, _ds(day))

    @api.model
    def algharb_school_obs_delete(self, obs_id):
        """Removes an observation: a teacher their own, on the same day; the office any."""
        obs = self.env["algharb.school.observation"].sudo().browse(int(obs_id or 0)).exists()
        if not obs or obs.company_id != self.env.company:
            raise UserError(self.env._("This record no longer exists."))
        if not self.env.user.has_group(STAFF):
            self._algharb_teaching(obs.class_id.id)
            if obs.user_id != self.env.user or obs.date != fields.Date.context_today(self):
                raise AccessError(self.env._("You can only remove your own observations of today."))
        obs.unlink()
        return True

    @api.model
    def algharb_school_obs_summary(self, class_id, date_from=None, date_to=None):
        """A class over a period (four weeks by default): each pupil's count per kind, for the office and the class's
        teachers (read only)."""
        cls, _teacher = self._algharb_teaching(class_id)
        end = _date(self.env, date_to, self.env._("The date")) or fields.Date.context_today(self)
        start = _date(self.env, date_from, self.env._("The date")) or end - timedelta(days=27)
        obs = self.env["algharb.school.observation"].sudo().search(
            [("class_id", "=", cls.id), ("date", ">=", start), ("date", "<=", end)])
        counts = defaultdict(Counter)
        for o in obs:
            counts[o.student_id.id][o.category_id.id] += 1
        pupils = cls.student_ids.filtered(lambda s: s.state == "enrolled").sorted("name")
        return {
            "class": {"id": cls.id, "name": cls.name}, "date_from": _ds(start), "date_to": _ds(end),
            "categories": self._algharb_obs_categories(),
            "pupils": [{"id": p.id, "name": p.name, "counts": {str(k): v for k, v in counts[p.id].items()},
                        "total": sum(counts[p.id].values())} for p in pupils],
            "unobserved": [p.id for p in pupils if not counts[p.id]],
        }

    @api.model
    def algharb_school_obs_pupil(self, student_id, date_from=None, date_to=None):
        """One pupil's observations over a period (eight weeks by default), newest first."""
        student = self._algharb_get("algharb.student", student_id)
        self._algharb_teaching(student.class_id.id)
        end = _date(self.env, date_to, self.env._("The date")) or fields.Date.context_today(self)
        start = _date(self.env, date_from, self.env._("The date")) or end - timedelta(days=55)
        obs = self.env["algharb.school.observation"].sudo().search(
            [("student_id", "=", student.id), ("date", ">=", start), ("date", "<=", end)], limit=500)
        return {"student": {"id": student.id, "name": student.name, "class_id": student.class_id.id,
                            "class_name": student.class_id.name},
                "date_from": _ds(start), "date_to": _ds(end), "categories": self._algharb_obs_categories(False),
                "observations": [self._algharb_obs_row(o) for o in obs]}

    @api.model
    def algharb_school_obs_categories(self):
        self._algharb_check()
        return {"categories": self._algharb_obs_categories(False), "manager": self.env.user.has_group(MANAGER)}

    @api.model
    def algharb_school_obs_category_save(self, vals):
        """The director's settings of a kind (name, icon, kind, what the family is told, threshold, active), or a new kind."""
        self._algharb_check(manager=True)
        Cat = self.env["algharb.school.obs.category"].sudo()
        cat = Cat.with_context(active_test=False).browse(int(vals.get("id") or 0)).exists()
        if cat and cat.company_id != self.env.company:
            raise UserError(self.env._("This record no longer exists."))
        name = str(vals.get("name") or "").strip()[:40]
        if not cat and not name:
            raise UserError(self.env._("Give the new kind a name."))
        polarity = vals.get("polarity") or (cat.polarity if cat else "positive")
        notify = vals.get("notify") or (cat.notify if cat else "digest")
        if polarity not in ("positive", "negative", "neutral") or notify not in ("digest", "threshold", "never"):
            raise UserError(self.env._("Choose a valid kind and family setting."))
        try:
            count = max(1, min(int(vals.get("threshold_count") or (cat.threshold_count if cat else 3)), 20))
            days = max(1, min(int(vals.get("threshold_days") or (cat.threshold_days if cat else 14)), 90))
        except (TypeError, ValueError):
            raise UserError(self.env._("The threshold must be a number.")) from None
        data = {"polarity": polarity, "notify": notify, "threshold_count": count, "threshold_days": days,
                "icon": str(vals.get("icon") or (cat.icon if cat else "•"))[:4]}
        if "active" in vals:
            data["active"] = bool(vals["active"])
        if name:
            data["name"] = name
        elif cat and cat.code and "name" in vals:
            data["name"] = False  # back to the translated default name
        if cat:
            cat.write(data)
        else:
            Cat._algharb_for(self.env.company)
            cat = Cat.create(dict(data, company_id=self.env.company.id, sequence=100))
        return self.algharb_school_obs_categories()
