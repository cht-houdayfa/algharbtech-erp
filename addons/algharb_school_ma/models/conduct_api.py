from datetime import datetime, timedelta

import pytz

from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError

from .conduct import CARE_ACTIONS, EXIT_REASONS, INCIDENT_KINDS, MEASURES, RELATIONS
from .school_api import _date, _ds
from .teachers_api import STAFF

REPEAT = 3        # incidents in REPEAT_DAYS that flag a pupil for the office
REPEAT_DAYS = 30


class AlgharbStudent(models.Model):
    """Web frontend API: school life (discipline, exit permits, infirmary)."""
    _inherit = "algharb.student"

    # ------------------------------------------------------------------ helpers

    @api.model
    def _algharb_tz(self):
        return pytz.timezone(self.env.user.tz or self.env.company.partner_id.tz or "Africa/Casablanca")

    @api.model
    def _algharb_local(self, value):
        """A stored (UTC) datetime as the school's local "YYYY-MM-DD HH:MM"."""
        if not value:
            return None
        return pytz.utc.localize(value).astimezone(self._algharb_tz()).strftime("%Y-%m-%d %H:%M")

    @api.model
    def _algharb_utc(self, value, label):
        """A local "YYYY-MM-DD HH:MM" (or with a T) as a stored (UTC) datetime."""
        try:
            local = datetime.strptime(str(value).replace("T", " ")[:16], "%Y-%m-%d %H:%M")
        except (TypeError, ValueError):
            raise UserError(self.env._("%s is not a valid date and time.", label)) from None
        return self._algharb_tz().localize(local).astimezone(pytz.utc).replace(tzinfo=None)

    @api.model
    def _algharb_life_staff(self):
        if not self.env.user.has_group(STAFF):
            raise AccessError(self.env._("Only the school's office can do this."))

    @api.model
    def _algharb_life_pupil(self, student_id):
        pupil = self.sudo().browse(int(student_id or 0)).exists()
        if not pupil or pupil.company_id != self.env.company:
            raise UserError(self.env._("Choose the pupil."))
        return pupil

    @api.model
    def _algharb_incident_row(self, i):
        return {"id": i.id, "student_id": i.student_id.id, "student_name": i.student_id.name,
                "class_name": i.class_id.name or "", "date": _ds(i.date), "kind": i.kind, "description": i.description,
                "reported_by": i.reported_by.name or "", "state": i.state, "measure": i.measure or None,
                "exclusion_from": _ds(i.exclusion_from), "exclusion_days": i.exclusion_days,
                "decision_note": i.decision_note or "", "decided_by": i.decided_by.name or ""}

    @api.model
    def _algharb_exit_row(self, e):
        return {"id": e.id, "student_id": e.student_id.id, "student_name": e.student_id.name,
                "class_name": e.class_id.name or "", "out_at": self._algharb_local(e.out_at),
                "back_at": self._algharb_local(e.back_at), "reason": e.reason, "note": e.note or "",
                "picked_by": e.picked_by, "relation": e.relation, "id_number": e.id_number or "",
                "authorised_by": e.authorised_by.name or ""}

    @api.model
    def _algharb_visit_row(self, v, staff=True):
        row = {"id": v.id, "student_id": v.student_id.id, "student_name": v.student_id.name,
               "class_name": v.class_id.name or "", "at": self._algharb_local(v.at), "complaint": v.complaint,
               "action": v.action}
        if staff:
            row.update({"care_note": v.care_note or "", "by": v.by_user.name or ""})
        return row

    @api.model
    def _algharb_life_pupils(self, classes=None):
        domain = [("company_id", "=", self.env.company.id), ("state", "=", "enrolled"), ("class_id", "!=", False)]
        if classes is not None:
            domain.append(("class_id", "in", classes.ids))
        pupils = self.sudo().search(domain)
        return [{"id": p.id, "name": p.name, "class_id": p.class_id.id, "class_name": p.class_id.name,
                 "guardian_name": p.guardian_id.name or ""}
                for p in pupils.sorted(lambda p: (p.class_id.name or "", p.name or ""))]

    # ------------------------------------------------------------------ office

    @api.model
    def algharb_school_life(self, date_from=None, date_to=None, class_id=None, student_id=None):
        """Incidents, exit permits and infirmary visits of a period (30 days by default), the incidents waiting for a
        decision, and the pupils with several incidents lately."""
        self._algharb_life_staff()
        today = fields.Date.context_today(self)
        end = _date(self.env, date_to, self.env._("The end date")) or today
        start = _date(self.env, date_from, self.env._("The start date")) or end - timedelta(days=30)
        if (end - start).days > 400:
            raise UserError(self.env._("Choose a shorter period."))
        company = [("company_id", "=", self.env.company.id)]
        scope = []
        if class_id:
            scope.append(("class_id", "=", int(class_id)))
        if student_id:
            scope.append(("student_id", "=", int(student_id)))
        tz = self._algharb_tz()
        t0 = tz.localize(datetime.combine(start, datetime.min.time())).astimezone(pytz.utc).replace(tzinfo=None)
        t1 = tz.localize(datetime.combine(end + timedelta(days=1), datetime.min.time())).astimezone(pytz.utc).replace(tzinfo=None)
        Incident = self.env["algharb.school.incident"]
        incidents = Incident.search(company + scope + [("date", ">=", start), ("date", "<=", end)], limit=300)
        pending = Incident.search(company + scope + [("state", "=", "reported")], limit=100)
        exits = self.env["algharb.school.exit"].search(company + scope + [("out_at", ">=", t0), ("out_at", "<", t1)], limit=300)
        visits = self.env["algharb.school.infirmary"].search(company + scope + [("at", ">=", t0), ("at", "<", t1)], limit=300)
        recent = Incident._read_group(company + [("date", ">", today - timedelta(days=REPEAT_DAYS)), ("state", "!=", "dismissed")],
                                      ["student_id"], ["__count"])
        repeat = [{"student_id": pupil.id, "student_name": pupil.name, "count": count}
                  for pupil, count in recent if count >= REPEAT]
        return {
            "date_from": _ds(start), "date_to": _ds(end), "today": _ds(today),
            "incidents": [self._algharb_incident_row(i) for i in incidents],
            "pending": [self._algharb_incident_row(i) for i in pending],
            "exits": [self._algharb_exit_row(e) for e in exits],
            "visits": [self._algharb_visit_row(v) for v in visits],
            "repeat": sorted(repeat, key=lambda r: -r["count"]), "repeat_min": REPEAT, "repeat_days": REPEAT_DAYS,
            "pupils": self._algharb_life_pupils(),
            "kinds": [k for k, _l in INCIDENT_KINDS], "measures": [k for k, _l in MEASURES],
            "reasons": [k for k, _l in EXIT_REASONS], "relations": [k for k, _l in RELATIONS],
            "actions": [k for k, _l in CARE_ACTIONS],
        }

    @api.model
    def algharb_school_incident_report(self, vals):
        """Reports an incident. A teacher reports pupils of the classes they teach; the office decides later."""
        vals = vals or {}
        pupil = self._algharb_life_pupil(vals.get("student_id"))
        if not self.env.user.has_group(STAFF):
            self._algharb_teaching(pupil.class_id.id)  # raises unless the teacher teaches the pupil's class
        kind = vals.get("kind") or "behaviour"
        if kind not in dict(INCIDENT_KINDS):
            raise UserError(self.env._("Choose the kind of incident."))
        description = str(vals.get("description") or "").strip()[:2000]
        if not description:
            raise UserError(self.env._("Describe what happened."))
        day = _date(self.env, vals.get("date"), self.env._("The date")) or fields.Date.context_today(self)
        if day > fields.Date.context_today(self):
            raise UserError(self.env._("The date is in the future."))
        incident = self.env["algharb.school.incident"].sudo().create({
            "student_id": pupil.id, "class_id": pupil.class_id.id, "date": day, "kind": kind,
            "description": description, "reported_by": self.env.uid})
        return self._algharb_incident_row(incident)

    @api.model
    def algharb_school_incident_decide(self, incident_id, state, measure=None, exclusion_from=None, exclusion_days=0,
                                       note=None):
        """The office's decision on an incident: a measure (the family is told), dismissed, or back to waiting."""
        self._algharb_life_staff()
        incident = self.env["algharb.school.incident"].browse(int(incident_id or 0)).exists()
        if not incident or incident.company_id != self.env.company:
            raise UserError(self.env._("This record no longer exists."))
        if state not in ("decided", "dismissed", "reported"):
            raise UserError(self.env._("Choose the decision."))
        data = {"state": state, "measure": False, "exclusion_from": False, "exclusion_days": 0,
                "decision_note": str(note or "").strip()[:1000] or False,
                "decided_by": self.env.uid if state != "reported" else False,
                "decided_on": fields.Datetime.now() if state != "reported" else False}
        if state == "decided":
            if measure not in dict(MEASURES):
                raise UserError(self.env._("Choose the measure."))
            data["measure"] = measure
            if measure == "exclusion":
                data["exclusion_from"] = _date(self.env, exclusion_from, self.env._("The first day of exclusion"), required=True)
                data["exclusion_days"] = int(exclusion_days or 0)
        incident.write(data)
        return self._algharb_incident_row(incident)

    @api.model
    def algharb_school_incident_delete(self, incident_id):
        self._algharb_life_staff()
        incident = self.env["algharb.school.incident"].browse(int(incident_id or 0)).exists()
        if not incident or incident.company_id != self.env.company:
            raise UserError(self.env._("This record no longer exists."))
        incident.unlink()
        return True

    @api.model
    def algharb_school_exit_save(self, vals):
        """Lets a pupil leave during the day (the family is told)."""
        self._algharb_life_staff()
        vals = vals or {}
        pupil = self._algharb_life_pupil(vals.get("student_id"))
        reason, relation = vals.get("reason") or "family", vals.get("relation") or "father"
        if reason not in dict(EXIT_REASONS) or relation not in dict(RELATIONS):
            raise UserError(self.env._("Choose the reason and who picks the pupil up."))
        picked = str(vals.get("picked_by") or "").strip()[:120]
        if not picked:
            raise UserError(self.env._("Enter the name of the person picking the pupil up."))
        out_at = self._algharb_utc(vals["out_at"], self.env._("The time of leaving")) if vals.get("out_at") else fields.Datetime.now()
        exit_ = self.env["algharb.school.exit"].create({
            "student_id": pupil.id, "class_id": pupil.class_id.id, "out_at": out_at, "reason": reason,
            "note": str(vals.get("note") or "").strip()[:200] or False, "picked_by": picked, "relation": relation,
            "id_number": str(vals.get("id_number") or "").strip().upper()[:20] or False})
        return self._algharb_exit_row(exit_)

    @api.model
    def algharb_school_exit_back(self, exit_id):
        """The pupil came back to school the same day."""
        self._algharb_life_staff()
        exit_ = self.env["algharb.school.exit"].browse(int(exit_id or 0)).exists()
        if not exit_ or exit_.company_id != self.env.company:
            raise UserError(self.env._("This record no longer exists."))
        exit_.back_at = fields.Datetime.now()
        return self._algharb_exit_row(exit_)

    @api.model
    def algharb_school_infirmary_save(self, vals):
        """Records a visit to the infirmary (the family is told of the complaint and what was done)."""
        self._algharb_life_staff()
        vals = vals or {}
        pupil = self._algharb_life_pupil(vals.get("student_id"))
        action = vals.get("action") or "returned"
        if action not in dict(CARE_ACTIONS):
            raise UserError(self.env._("Choose what was done."))
        complaint = str(vals.get("complaint") or "").strip()[:200]
        if not complaint:
            raise UserError(self.env._("Enter the complaint."))
        at = self._algharb_utc(vals["at"], self.env._("The time of the visit")) if vals.get("at") else fields.Datetime.now()
        visit = self.env["algharb.school.infirmary"].create({
            "student_id": pupil.id, "class_id": pupil.class_id.id, "at": at, "complaint": complaint, "action": action,
            "care_note": str(vals.get("care_note") or "").strip()[:2000] or False})
        return self._algharb_visit_row(visit)

    # ------------------------------------------------------------------ teachers' area

    @api.model
    def algharb_teacher_incidents(self):
        """The pupils of the teacher's classes (to report one) and the teacher's own reports of the last 60 days."""
        teacher = self._algharb_me()
        year = self.env["algharb.school.year"]._current()
        classes = (teacher.sudo().assignment_ids.filtered(lambda a: a.year_id == year).class_id
                   | self.env["algharb.school.class"].sudo().search([("main_teacher_id", "=", teacher.id),
                                                                    ("year_id", "=", year.id)])) if year else None
        mine = self.env["algharb.school.incident"].sudo().search([
            ("reported_by", "=", self.env.uid), ("date", ">=", fields.Date.context_today(self) - timedelta(days=60))])
        return {"pupils": self._algharb_life_pupils(classes) if classes else [],
                "kinds": [k for k, _l in INCIDENT_KINDS], "today": _ds(fields.Date.context_today(self)),
                "reports": [self._algharb_incident_row(i) for i in mine]}
