from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone

from odoo import api, fields, models
from odoo.exceptions import UserError

from .competency import MAX_PER_TERM
from .school_api import LANGS, _ds

ADVISED_PER_TERM = 8
MAX_RATINGS = 2000  # ratings sent at once (a class's whole grid)


class AlgharbStudent(models.Model):
    """Web frontend API: the competency grids the director publishes, the teachers' ratings of mastery (three levels,
    as in the pioneer schools), the evidence shown beside the marks and the report card's competencies. Mastery never
    turns into a mark."""
    _inherit = "algharb.student"

    # ------------------------------------------------------------------ the school's switches
    @api.model
    def _algharb_feature_on(self, feature):
        company = self.env.company
        return bool(company.algharb_school_obs_enabled if feature == "observations" else company.algharb_school_comp_enabled)

    @api.model
    def _algharb_require(self, feature):
        if not self._algharb_feature_on(feature):
            raise UserError(self.env._("The school has turned this feature off.") if feature == "observations"
                            else self.env._("The school has turned competency assessment off."))

    @api.model
    def algharb_school_features(self):
        """Which of the optional teaching features the school uses."""
        return {"observations": self._algharb_feature_on("observations"),
                "competencies": self._algharb_feature_on("competencies"),
                "manager": self.env.user.has_group("algharb_school_ma.group_school_manager")}

    @api.model
    def algharb_school_features_save(self, vals):
        """The director turns observations during lessons or competency assessment on or off. Turning off keeps what
        was recorded: it is hidden, and shown again when turned back on."""
        self._algharb_check(manager=True)
        data = {}
        if "observations" in vals:
            data["algharb_school_obs_enabled"] = bool(vals["observations"])
        if "competencies" in vals:
            data["algharb_school_comp_enabled"] = bool(vals["competencies"])
        self.env.company.sudo().write(data)
        return self.algharb_school_features()

    # ------------------------------------------------------------------ helpers
    @api.model
    def _algharb_comp_langs(self):
        """The languages a competency is named in: those of the database, and English (the stored source)."""
        return {short: code for short, code in LANGS.items() if code == "en_US" or self.env["res.lang"]._lang_get(code)}

    @api.model
    def _algharb_comp_names(self, comp):
        return {short: comp.with_context(lang=code).name or "" for short, code in self._algharb_comp_langs().items()}

    @api.model
    def _algharb_comp_row(self, comp, names=False):
        row = {"id": comp.id, "code": comp.code, "name": comp.name, "term": comp.term, "sequence": comp.sequence,
               "active": comp.active}
        if names:
            row["names"] = self._algharb_comp_names(comp)
        return row

    @api.model
    def _algharb_comp_subject(self, cls, subject_id):
        subject = self.env["algharb.school.subject"].browse(int(subject_id or 0)).exists()
        if not subject or subject.level_id != cls.level_id:
            raise UserError(self.env._("Choose a subject of this class's level."))
        return subject

    @api.model
    def _algharb_competency_card(self, term):
        """The competencies of self's published grids for a term with self's mastery, subject by subject."""
        self.ensure_one()
        if not self.company_id.algharb_school_comp_enabled:
            return []
        year = self.class_id.year_id
        subjects = self.env["algharb.school.subject"].sudo().search(
            [("level_id", "=", self.level_id.id), ("competencies_published", "=", True)])
        comps = self.env["algharb.school.competency"].sudo().search(
            [("subject_id", "in", subjects.ids), ("term", "=", str(term))])
        if not comps:
            return []
        rated = {m.competency_id.id: m.level for m in self.env["algharb.school.mastery"].sudo().search(
            [("student_id", "=", self.id), ("competency_id", "in", comps.ids), ("year_id", "=", year.id)])}
        out = []
        for subject in subjects:
            mine = comps.filtered(lambda c, s=subject: c.subject_id == s)
            if mine:
                out.append({"subject": subject.name, "items": [{"code": c.code, "name": c.name,
                                                                "level": rated.get(c.id)} for c in mine]})
        return out

    # ------------------------------------------------------------------ the director's grids
    @api.model
    def algharb_school_comp_grid(self, level_id=None):
        """The competency grids of a level, subject by subject and term by term."""
        self._algharb_check()
        levels = self.env["algharb.school.level"].search([("company_id", "=", self.env.company.id)])
        level = levels.filtered(lambda lv: lv.id == int(level_id or 0)) or levels[:1]
        subjects = self.env["algharb.school.subject"].search([("level_id", "=", level.id)]) if level else []
        return {
            "levels": [{"id": lv.id, "name": lv.name} for lv in levels], "level_id": level.id or None,
            "manager": self.env.user.has_group("algharb_school_ma.group_school_manager"),
            "advised": ADVISED_PER_TERM, "max": MAX_PER_TERM,
            "languages": list(self._algharb_comp_langs()),
            "subjects": [{"id": s.id, "name": s.name, "published": s.competencies_published,
                          "competencies": [self._algharb_comp_row(c, names=True) for c in s.competency_ids]}
                         for s in subjects],
        }

    @api.model
    def algharb_school_comp_save(self, vals):
        """Adds or changes a competency: {id?, subject_id, term, code, names: {ar, fr, en}, sequence, active}."""
        self._algharb_check(manager=True)
        Comp = self.env["algharb.school.competency"].with_context(active_test=False)
        comp = Comp.browse(int(vals.get("id") or 0)).exists()
        if comp and comp.company_id != self.env.company:
            raise UserError(self.env._("This record no longer exists."))
        subject = comp.subject_id if comp else self.env["algharb.school.subject"].browse(int(vals.get("subject_id") or 0)).exists()
        if not subject or subject.company_id != self.env.company:
            raise UserError(self.env._("Choose a subject."))
        names = {k: str(v or "").strip()[:160] for k, v in (vals.get("names") or {}).items() if k in LANGS}
        code = str(vals.get("code") or (comp.code if comp else "")).strip()[:12]
        if not code:
            raise UserError(self.env._("Give the competency a short code, e.g. L1."))
        term = str(vals.get("term") or (comp.term if comp else "1"))
        if term not in ("1", "2"):
            raise UserError(self.env._("Choose the first or second term."))
        if not comp and not any(names.values()):
            raise UserError(self.env._("Give the competency a name."))
        data = {"code": code, "term": term}
        if "sequence" in vals:
            data["sequence"] = int(vals.get("sequence") or 0)
        if "active" in vals:
            data["active"] = bool(vals["active"])
        if not comp:
            first = next(v for v in names.values() if v)
            comp = Comp.create(dict(data, subject_id=subject.id, name=first))
        else:
            comp.write(data)
        fallback = next((v for v in names.values() if v), "")
        for short, code_lang in self._algharb_comp_langs().items():
            if names.get(short) or (short in names and fallback):
                comp.with_context(lang=code_lang).name = names.get(short) or fallback
        return self.algharb_school_comp_grid(subject.level_id.id)

    @api.model
    def algharb_school_comp_publish(self, subject_id, published=True):
        self._algharb_check(manager=True)
        subject = self.env["algharb.school.subject"].browse(int(subject_id or 0)).exists()
        if not subject or subject.company_id != self.env.company:
            raise UserError(self.env._("Choose a subject."))
        if published and not subject.competency_ids:
            raise UserError(self.env._("Add the subject's competencies before publishing them."))
        subject.competencies_published = bool(published)
        return self.algharb_school_comp_grid(subject.level_id.id)

    # ------------------------------------------------------------------ the teachers' ratings
    @api.model
    def algharb_school_comp_sheet(self, class_id, subject_id, term="1"):
        """A class's ratings of a subject's published competencies for a term."""
        self._algharb_require("competencies")
        cls, _teacher = self._algharb_teaching(class_id, subject_id)
        subject = self._algharb_comp_subject(cls, subject_id)
        term = self._algharb_term(term)
        comps = subject.sudo().competency_ids.filtered(lambda c: c.term == term) if subject.competencies_published \
            else self.env["algharb.school.competency"]
        pupils = cls.student_ids.filtered(lambda s: s.state == "enrolled").sorted("name")
        ratings = self.env["algharb.school.mastery"].sudo().search(
            [("class_id", "=", cls.id), ("competency_id", "in", comps.ids), ("year_id", "=", cls.year_id.id)])
        levels = defaultdict(dict)
        for r in ratings:
            levels[str(r.student_id.id)][str(r.competency_id.id)] = r.level
        return {
            "class": {"id": cls.id, "name": cls.name}, "subject": {"id": subject.id, "name": subject.name},
            "term": term, "published": subject.competencies_published, "closed": cls.year_id.state == "closed",
            "competencies": [self._algharb_comp_row(c) for c in comps],
            "pupils": [{"id": p.id, "name": p.name} for p in pupils], "levels": levels,
            "rated": len(ratings.filtered(lambda r: r.student_id in pupils)), "expected": len(comps) * len(pupils),
        }

    @api.model
    def algharb_school_comp_rate(self, class_id, subject_id, term, items, taken_at=None):
        """Records ratings [{student_id, competency_id, level: "1"|"2"|"3"|"" (not rated)}]. A rating sent later from a
        phone without signal never replaces a newer one."""
        self._algharb_require("competencies")
        cls, _teacher = self._algharb_teaching(class_id, subject_id)
        subject = self._algharb_comp_subject(cls, subject_id)
        term = self._algharb_term(term)
        if cls.year_id.state == "closed":
            raise UserError(self.env._("This school year is closed: its marks can no longer change."))
        if not subject.competencies_published:
            raise UserError(self.env._("The director has not published this subject's competencies yet."))
        if not isinstance(items, list) or len(items) > MAX_RATINGS:
            raise UserError(self.env._("Too many ratings at once."))
        now = fields.Datetime.now()
        when = now
        if taken_at not in (None, False, ""):
            try:
                when = min(datetime.fromtimestamp(float(taken_at) / 1000, timezone.utc).replace(tzinfo=None), now)
            except (TypeError, ValueError, OverflowError, OSError):
                raise UserError(self.env._("The time of the ratings is not valid.")) from None
        comps = set(subject.sudo().competency_ids.filtered(lambda c: c.term == term).ids)
        pupils = set(cls.student_ids.filtered(lambda s: s.state == "enrolled").ids)
        Mastery = self.env["algharb.school.mastery"].sudo()
        existing = {(m.student_id.id, m.competency_id.id): m for m in Mastery.search(
            [("class_id", "=", cls.id), ("competency_id", "in", list(comps)), ("year_id", "=", cls.year_id.id)])}
        skipped, to_create = 0, []
        for item in items:
            if not isinstance(item, dict):
                continue
            sid, cid = int(item.get("student_id") or 0), int(item.get("competency_id") or 0)
            level = str(item.get("level") or "")
            if cid not in comps:
                raise UserError(self.env._("This competency is not in the subject's grid for the term."))
            if level not in ("", "1", "2", "3"):
                raise UserError(self.env._("Choose a valid mastery level."))
            if sid not in pupils:
                skipped += 1  # left the class meanwhile
                continue
            rating = existing.get((sid, cid))
            if rating and rating.taken_at and rating.taken_at > when:
                skipped += 1
                continue
            if not level:
                if rating:
                    rating.unlink()
            elif rating:
                rating.write({"level": level, "user_id": self.env.uid, "taken_at": when})
            else:
                to_create.append({"student_id": sid, "competency_id": cid, "year_id": cls.year_id.id,
                                  "class_id": cls.id, "level": level, "user_id": self.env.uid, "taken_at": when})
        Mastery.create(to_create)
        return dict(self.algharb_school_comp_sheet(cls.id, subject.id, term), skipped=skipped)

    # ------------------------------------------------------------------ evidence beside the marks
    @api.model
    def algharb_school_comp_evidence(self, class_id, subject_id, term="1"):
        """What the teacher has on each pupil for the term in a subject: observations by kind and mastery levels.
        Shown beside the marks; no mark is suggested."""
        cls, _teacher = self._algharb_teaching(class_id, subject_id)
        subject = self._algharb_comp_subject(cls, subject_id)
        term = self._algharb_term(term)
        start, end = cls.year_id._term_dates(term)
        obs = self.env["algharb.school.observation"].sudo().search([
            ("class_id", "=", cls.id), ("subject_id", "=", subject.id), ("date", ">=", start), ("date", "<=", end)])
        counts = defaultdict(Counter)
        for o in obs:
            counts[o.student_id.id][o.category_id.id] += 1
        comps = subject.sudo().competency_ids.filtered(lambda c: c.term == term) \
            if subject.competencies_published and self._algharb_feature_on("competencies") else self.env["algharb.school.competency"]
        if not self._algharb_feature_on("observations"):
            obs = obs.browse()
            counts.clear()
        mastery = defaultdict(Counter)
        for m in self.env["algharb.school.mastery"].sudo().search(
                [("class_id", "=", cls.id), ("competency_id", "in", comps.ids), ("year_id", "=", cls.year_id.id)]):
            mastery[m.student_id.id][m.level] += 1
        pupils = cls.student_ids.filtered(lambda s: s.state == "enrolled").sorted("name")
        return {
            "term": term, "date_from": _ds(start), "date_to": _ds(end), "competencies": len(comps),
            "categories": self._algharb_obs_categories() if self._algharb_feature_on("observations") else [],
            "pupils": [{"id": p.id, "observations": {str(k): v for k, v in counts[p.id].items()},
                        "mastery": {lv: mastery[p.id][lv] for lv in ("1", "2", "3")}} for p in pupils],
        }

    # ------------------------------------------------------------------ alerts for the dashboard
    @api.model
    def _algharb_obs_alerts(self, classes, today):
        """Homework not done three times in a subject within three weeks; pupils of a class whose teachers observe
        who were not observed for two weeks (about ten school days). Never sent to families."""
        if not self._algharb_feature_on("observations"):
            return []
        Obs = self.env["algharb.school.observation"].sudo()
        recent = Obs.search([("class_id", "in", classes.ids), ("date", ">=", today - timedelta(days=21))])
        homework = Counter((o.student_id, o.subject_id) for o in recent if o.category_id.code == "homework_missing")
        alerts = [{"kind": "homework", "student_id": s.id, "name": s.name, "class_name": s.class_id.name,
                   "subject": subj.name or "", "count": n} for (s, subj), n in homework.most_common() if n >= 3][:10]
        window = recent.filtered(lambda o: o.date >= today - timedelta(days=13))
        seen = set(window.student_id.ids)
        for cls in window.class_id:
            last = {o.student_id.id: o.date for o in Obs.search([("class_id", "=", cls.id)], order="date asc")}
            for p in cls.student_ids.filtered(lambda s: s.state == "enrolled" and s.id not in seen).sorted("name"):
                alerts.append({"kind": "unobserved", "student_id": p.id, "name": p.name, "class_name": cls.name,
                               "since": _ds(last.get(p.id))})
        return alerts[:30]
