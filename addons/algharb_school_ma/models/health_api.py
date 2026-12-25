import re

from odoo import api, fields, models
from odoo.exceptions import UserError

from .health import ALLERGY_LEVELS, BLOOD_GROUPS, CONDITIONS
from .school_api import _ds

TEXTS = {"allergies": 300, "conditions_note": 200, "special_needs": 1000, "medication": 1000, "emergency_plan": 1000, "doctor_name": 120,
         "insurance": 120, "vaccines_note": 200, "contact1_name": 120, "contact1_relation": 60, "contact2_name": 120,
         "contact2_relation": 60}
PHONES = ("doctor_phone", "contact1_phone", "contact2_phone")
FLAGS = ("epipen", "vaccines_ok", *CONDITIONS)
PHONE_RE = re.compile(r"^\+?[0-9 .\-()]{6,20}$")


class AlgharbStudent(models.Model):
    """Health records API: the office reads and changes them, the family fills them in (portal), teachers and the bus
    crew get only the alert line the family agreed to share."""
    _inherit = "algharb.student"

    def _algharb_health_record(self):
        self.ensure_one()
        return self.env["algharb.school.health"].sudo().search([("student_id", "=", self.id)], limit=1)

    def _algharb_health_alerts(self, shared_only=True):
        """The alert line of the pupil: [text] (only what the family agreed to share, when shared_only)."""
        self.ensure_one()
        record = self._algharb_health_record()
        if not record or (shared_only and not record.share_alerts):
            return []
        return record._alerts()

    @api.model
    def _algharb_health_alerts_map(self, students, shared_only=True):
        """{student id: {alerts, severe, phone}} of the pupils who have something to know."""
        out = {}
        for r in self.env["algharb.school.health"].sudo().search([("student_id", "in", students.ids)]):
            if shared_only and not r.share_alerts:
                continue
            alerts = r._alerts()
            if alerts:
                out[r.student_id.id] = {"alerts": alerts, "severe": r._severe(), "phone": r.contact1_phone or ""}
        return out

    def _algharb_health_row(self):
        self.ensure_one()
        r = self._algharb_health_record()
        year = self.class_id.year_id
        row = {"student_id": self.id, "name": self.name, "class_name": self.class_id.name or "",
               "guardian_name": self.guardian_id.name or "", "guardian_phone": self.guardian_id.phone or "",
               "exists": bool(r), "alerts": r._alerts() if r else [], "severe": r._severe() if r else False,
               "confirmed_on": _ds(r.confirmed_on) if r else None,
               "confirmed": bool(r and r.confirmed_on and year and r.confirmed_on >= year.date_start),
               "consent_by": r.consent_by_id.name or "" if r else "", "consent_on": _ds(r.consent_on) if r else None,
               "updated_by": r.updated_by_id.name or "" if r else "", "updated_on": _ds(r.write_date) if r else None,
               "blood_group": r.blood_group or "" if r else "", "allergy_level": r.allergy_level if r else "none",
               "share_alerts": r.share_alerts if r else False}
        for k in (*TEXTS, *PHONES):
            row[k] = (r[k] or "") if r else ""
        for k in FLAGS:
            row[k] = bool(r[k]) if r else False
        return row

    def _algharb_health_write(self, vals, family=False):
        """Writes the record from the form's values (all fields of the form are sent each time)."""
        self.ensure_one()
        vals = vals or {}
        data = {}
        for k, size in TEXTS.items():
            data[k] = str(vals.get(k) or "").strip()[:size] or False
        for k in PHONES:
            phone = str(vals.get(k) or "").strip()
            if phone and not PHONE_RE.match(phone):
                raise UserError(self.env._("%s is not a valid phone number.", phone))
            data[k] = phone or False
        for k in FLAGS:
            data[k] = bool(vals.get(k))
        level = vals.get("allergy_level") or "none"
        if level not in dict(ALLERGY_LEVELS):
            raise UserError(self.env._("Choose the allergies."))
        if level != "none" and not data["allergies"]:
            raise UserError(self.env._("Write what the pupil is allergic to."))
        blood = vals.get("blood_group") or False
        if blood and blood not in dict(BLOOD_GROUPS):
            raise UserError(self.env._("Unknown blood group."))
        if data["contact1_name"] and not data["contact1_phone"]:
            raise UserError(self.env._("Give the emergency contact's phone."))
        data.update({"allergy_level": level, "blood_group": blood, "updated_by_id": self.env.uid})
        if level == "none":
            data.update({"allergies": False, "epipen": False})
        record = self._algharb_health_record()
        share = bool(vals.get("share_alerts"))
        if share != bool(record.share_alerts):
            data.update({"share_alerts": share, "consent_by_id": self.env.uid if share else False,
                         "consent_on": fields.Datetime.now() if share else False})
        if family:
            data["confirmed_on"] = fields.Date.context_today(self)
        if record:
            record.write(data)
        else:
            self.env["algharb.school.health"].sudo().create(dict(data, student_id=self.id))
        return self._algharb_health_row()

    # ------------------------------------------------------------------ office

    @api.model
    def algharb_school_health(self, student_id):
        self._algharb_check()
        return self._algharb_get("algharb.student", student_id)._algharb_health_row()

    @api.model
    def algharb_school_health_save(self, student_id, vals):
        self._algharb_check()
        return self._algharb_get("algharb.student", student_id)._algharb_health_write(vals)

    @api.model
    def algharb_school_health_overview(self, class_id=None):
        """Every enrolled pupil (of a class) with what the school must know, and whether the family has checked the
        record this school year."""
        self._algharb_check()
        domain = [("company_id", "=", self.env.company.id), ("state", "=", "enrolled")]
        if class_id:
            domain.append(("class_id", "=", self._algharb_get("algharb.school.class", class_id).id))
        pupils = self.search(domain)
        records = {r.student_id.id: r for r in self.env["algharb.school.health"].sudo().search([("student_id", "in", pupils.ids)])}
        rows = []
        for p in pupils.sorted(lambda s: (s.class_id.level_id.sequence, s.class_id.name or "", s.name)):
            r = records.get(p.id)
            year = p.class_id.year_id
            rows.append({"id": p.id, "name": p.name, "class_id": p.class_id.id or None, "class_name": p.class_id.name or "",
                         "exists": bool(r), "alerts": r._alerts() if r else [], "severe": r._severe() if r else False,
                         "share_alerts": r.share_alerts if r else False, "special_needs": bool(r and r.special_needs),
                         "confirmed": bool(r and r.confirmed_on and year and r.confirmed_on >= year.date_start),
                         "contact": (r.contact1_phone if r else "") or p.guardian_id.phone or ""})
        Year = self.env["algharb.school.year"]._current()
        classes = Year.class_ids.sorted(lambda c: (c.level_id.sequence, c.name)) if Year else self.env["algharb.school.class"]
        return {"pupils": rows, "classes": [{"id": c.id, "name": c.name} for c in classes],
                "counts": {"pupils": len(rows), "records": sum(r["exists"] for r in rows),
                           "confirmed": sum(r["confirmed"] for r in rows), "alerts": sum(bool(r["alerts"]) for r in rows),
                           "severe": sum(r["severe"] for r in rows), "shared": sum(r["share_alerts"] for r in rows)},
                "blood_groups": [g for g, _l in BLOOD_GROUPS], "levels": [k for k, _l in ALLERGY_LEVELS]}
