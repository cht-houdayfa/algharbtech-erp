from collections import Counter
from datetime import timedelta

from odoo import api, fields, models
from odoo.exceptions import UserError

from odoo.addons.algharb_school_ma.models.diary_api import week_of


def _ds(value):
    return value.isoformat() if value else None


def _visible_negatives(observations):
    """The observations a family is told of: positives always (summary); a 'when repeated' kind once it happened the
    set number of times within the set days; 'never' only when the teacher asked to tell the family."""
    shown = observations.browse()
    by_kind = {}
    for o in observations.sorted("date"):
        cat = o.category_id
        if o.inform_family or cat.notify == "digest":
            shown |= o
        elif cat.notify == "threshold":
            dates = by_kind.setdefault((o.student_id.id, cat.id), [])
            dates.append(o.date)
            window = [d for d in dates if d > o.date - timedelta(days=cat.threshold_days)]
            if len(window) >= cat.threshold_count:
                shown |= observations.filtered(lambda x, c=cat, s=o.student_id, d=o.date: x.category_id == c
                                               and x.student_id == s and d - timedelta(days=c.threshold_days) < x.date <= d)
    return shown


class AlgharbSchoolParent(models.AbstractModel):
    """The parents' area: what the teachers noticed during lessons, positive first. Read through sudo, limited to the
    family's own children; never compared with the class."""
    _inherit = "algharb.school.parent"

    @api.model
    def algharb_parent_observations(self, student_id, weeks=4):
        child = self._algharb_child(student_id)
        if not child.company_id.algharb_school_obs_enabled:
            raise UserError(self.env._("The school has turned this feature off."))
        today = fields.Date.context_today(self)
        start = today - timedelta(weeks=max(1, min(int(weeks or 4), 12)))
        Obs = self.env["algharb.school.observation"].sudo()
        obs = Obs.search([("student_id", "=", child.id), ("date", ">=", start - timedelta(days=90))])
        shown = _visible_negatives(obs).filtered(lambda o: o.date >= start)
        monday, _saturday = week_of(today)
        week = Counter(o.category_id for o in shown if o.date >= monday and o.category_id.polarity == "positive")
        period = Counter(o.category_id for o in shown if o.category_id.polarity == "positive")
        return {
            "child": {"id": child.id, "name": child.name}, "date_from": _ds(start), "week_from": _ds(monday),
            "positives": [{"id": c.id, "name": c.with_context(lang=self.env.lang)._label(), "icon": c.icon,
                           "week": week[c], "period": n} for c, n in period.most_common()],
            "notes": [{"id": o.id, "date": _ds(o.date), "name": o.category_id._label(), "icon": o.category_id.icon,
                       "polarity": o.category_id.polarity, "subject": o.subject_id.name or "",
                       "note": (o.note or "") if o.inform_family else ""}
                      for o in shown.sorted("date", reverse=True) if o.category_id.polarity != "positive"][:50],
        }


class AlgharbSchoolObservation(models.Model):
    """Tells families, after school hours: what a teacher asked to pass on and kinds repeated too often (each day),
    and the week's positive summary (Friday)."""
    _inherit = "algharb.school.observation"

    @api.model
    def _algharb_cron_family(self, weekly=None):
        today = fields.Date.context_today(self)
        weekly = today.weekday() == 4 if weekly is None else weekly
        Push = self.env["algharb.push"]
        recent = self.sudo().search([("date", ">=", today - timedelta(days=90)),
                                     ("company_id.algharb_school_obs_enabled", "=", True)])
        shown = _visible_negatives(recent)
        alerts = shown.filtered(lambda o: not o.family_notified and o.category_id.polarity != "positive"
                                and o.date >= today - timedelta(days=7))
        for child, items in alerts.grouped("student_id").items():
            users = child.guardian_id._algharb_family_users()
            name = child.name
            Push._send(users, lambda env, name=name: (
                env._("A note from the school"), env._("The teachers left a note about %s.", name)),
                f"/parent/child/{child.id}", tag=f"obs-{child.id}")
        alerts.write({"family_notified": True})
        if not weekly:
            return
        monday, _saturday = week_of(today)
        week = shown.filtered(lambda o: o.date >= monday and o.category_id.polarity == "positive")
        for guardian, items in week.grouped(lambda o: o.student_id.guardian_id).items():
            per_child = {}
            for o in items:
                per_child.setdefault(o.student_id.name, Counter())[o.category_id] += 1
            summary = per_child
            Push._send(guardian._algharb_family_users(), lambda env, summary=summary: (
                env._("The week at school"),
                " · ".join(f"{child}: " + " ".join(f"{cat.icon}{n}" for cat, n in counts.most_common())
                           for child, counts in summary.items())),
                "/parent", tag="obs-week", key=f"obs-week:{guardian.id}:{monday}")
