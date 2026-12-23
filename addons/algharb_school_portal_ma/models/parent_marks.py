from odoo import api, fields, models
from odoo.exceptions import UserError

from odoo.addons.algharb_school_ma.lib.assessment import to_scale
from odoo.addons.algharb_school_ma.models.exam import term_of


def _f(value):
    return round(float(value), 2) if value is not None else None


class AlgharbStudent(models.Model):
    _inherit = "algharb.student"

    @api.model
    def algharb_school_publish(self, class_id, term, publish=True):
        """The term's results go to the families only once the director validated every subject that has marks."""
        if publish:
            cls = self._algharb_class(class_id)
            waiting = [b["name"] for b in self._algharb_markbook_states(cls, self._algharb_term(term))
                       if b["has_marks"] and b["state"] != "validated"]
            if waiting:
                raise UserError(self.env._("Validate the marks of these subjects first: %s", ", ".join(waiting)))
        return super().algharb_school_publish(class_id, term, publish)

    @api.model
    def _algharb_notify_risk(self, risks):
        """The director learns which pupils of the class need attention; each family, if the school wants, learns
        about its own child."""
        risks = super()._algharb_notify_risk(risks)
        Push = self.env["algharb.push"]
        for cls in risks.class_id:
            mine = risks.filtered(lambda r, cls=cls: r.class_id == cls)
            company = cls.company_id
            managers = self.env.ref("algharb_school_ma.group_school_manager").sudo().user_ids.filtered(
                lambda u, company=company: not u.share and company in u.company_ids)
            count, name = len(mine.student_id), cls.name
            if managers:
                Push._send(managers, lambda env, count=count, name=name: (
                    env._("Early warning"),
                    env._("%(count)s pupil(s) of %(class)s need attention after the latest validated marks.",
                          count=count, **{"class": name}),
                ), f"/school/grades/analysis?term={mine[0].term}", tag=f"risk-{cls.id}",
                    key=f"risk:{cls.id}:{mine[0].term}:{','.join(map(str, sorted(mine.ids)))}")
            if not company.algharb_school_risk_family:
                continue
            scale = cls.level_id._algharb_scale()
            for pupil in mine.student_id:
                users = pupil.guardian_id._algharb_family_users().filtered("share")
                if not users:
                    continue
                reasons = mine.filtered(lambda r, pupil=pupil: r.student_id == pupil)
                avg = "%.2f" % to_scale(reasons[0].average, scale)
                child = pupil.name
                if "low" in reasons.mapped("reason"):
                    floor = "%g" % float(to_scale(company.algharb_school_risk_floor, scale))
                    message = lambda env, child=child, avg=avg, floor=floor, scale=scale: (  # noqa: E731
                        env._("%s's marks", child),
                        env._("%(child)s's average this term is %(avg)s / %(scale)s, under %(floor)s. The school "
                              "suggests talking with the teachers.", child=child, avg=avg, scale=scale, floor=floor))
                else:
                    prev = "%.2f" % to_scale(reasons[0].previous, scale)
                    message = lambda env, child=child, avg=avg, prev=prev, scale=scale: (  # noqa: E731
                        env._("%s's marks", child),
                        env._("%(child)s's average fell from %(prev)s to %(avg)s / %(scale)s since the first term.",
                              child=child, prev=prev, avg=avg, scale=scale))
                Push._send(users, message, f"/parent/child/{pupil.id}", tag=f"risk-pupil-{pupil.id}",
                           key=f"risk:{pupil.id}:{','.join(map(str, sorted(reasons.ids)))}")
        return risks


class AlgharbSchoolParent(models.AbstractModel):
    _inherit = "algharb.school.parent"

    @api.model
    def algharb_parent_marks(self, student_id, term=None):
        """A child's marks of a term, test by test, for the subjects whose marks the director validated; the
        averages of both terms subject by subject (progress); the warnings of the year."""
        child = self._algharb_child(student_id)
        cls = child.class_id.sudo()
        if not cls:
            return {"term": "1", "subjects": [], "progress": [], "risks": [], "scale": 20, "tests": 0}
        if str(term) not in ("1", "2"):
            today = fields.Date.context_today(self)
            term = term_of(today) if cls.year_id.date_start <= today <= cls.year_id.date_end else "1"
        term = str(term)
        level = cls.level_id
        scale = level._algharb_scale()
        child = child.sudo()
        results = {t: child._algharb_class_results(t, validated_only=True)[1].get(child.id, {}) for t in ("1", "2")}
        validated = set(self.env["algharb.school.markbook"].sudo().search(
            [("class_id", "=", cls.id), ("term", "=", term), ("state", "=", "validated")]).subject_id.ids)
        subjects = self.env["algharb.school.subject"].sudo().search([("level_id", "=", level.id)])
        out = lambda c: c and {"status": c["status"], "mark": _f(to_scale(c["mark"], scale)),  # noqa: E731
                               "makeup": _f(to_scale(c["makeup"], scale))}
        rows, progress = [], []
        for s in subjects:
            data = results[term].get("subjects", {}).get(s.id)
            ok = s.id in validated and data is not None
            rows.append({"id": s.id, "name": s.name, "coefficient": s.coefficient, "validated": ok,
                         "cells": [out(c) for c in data["cells"]] if ok else [],
                         "activity": _f(to_scale(data["activity"], scale)) if ok else None,
                         "oral": _f(to_scale(data["oral"], scale)) if ok else None,
                         "average": _f(to_scale(data["average"], scale)) if ok else None})
            t1 = results["1"].get("subjects", {}).get(s.id, {}).get("average")
            t2 = results["2"].get("subjects", {}).get(s.id, {}).get("average")
            if t1 is not None or t2 is not None:
                progress.append({"name": s.name, "t1": _f(to_scale(t1, scale)), "t2": _f(to_scale(t2, scale))})
        risks = self.env["algharb.school.risk"].sudo().search(
            [("student_id", "=", child.id), ("year_id", "=", cls.year_id.id)])
        return {
            "term": term, "scale": scale, "tests": max([s._algharb_tests() for s in subjects] or [0]),
            "activity": bool(level.algharb_activity_weight), "oral": bool(level.algharb_oral_weight),
            "subjects": rows, "progress": progress,
            "risks": [{"term": r.term, "reason": r.reason, "average": _f(to_scale(r.average, scale)),
                       "previous": _f(to_scale(r.previous, scale)) if r.reason == "drop" else None} for r in risks],
        }


class AlgharbStudentCouncil(models.Model):
    _inherit = "algharb.student"

    @api.model
    def algharb_school_council(self, class_id, term="1"):
        result = super().algharb_school_council(class_id, term)
        cls = self._algharb_class(class_id)
        result["published"] = self._algharb_published(cls, result["term"])
        result["can_publish"] = self.env.user.has_group("algharb_school_ma.group_school_manager")
        return result
