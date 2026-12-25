from datetime import timedelta

from odoo import api, fields, models

from ..lib.privacy import KEEP_AFTER_LEAVING

BLOOD_GROUPS = [(g, g) for g in ("A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-")]
ALLERGY_LEVELS = [("none", "No Known Allergy"), ("mild", "Allergy"), ("severe", "Severe Allergy (risk of anaphylaxis)")]
CONDITIONS = ["asthma", "diabetes", "epilepsy", "heart"]


class AlgharbSchoolHealth(models.Model):
    """A pupil's health record: what the school must know to keep the child safe (allergies, conditions, treatment
    taken at school, what to do in an emergency, who to call). Health data is sensitive (law 09-08): the office
    staff and the family see the whole record; teachers and the bus crew only see a short alert line, and only
    when the family agreed to it. The record is deleted a year after the pupil leaves the school."""
    _name = "algharb.school.health"
    _description = "Pupil Health Record"
    _rec_name = "student_id"

    student_id = fields.Many2one("algharb.student", string="Pupil", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="student_id.company_id", store=True, index=True)
    blood_group = fields.Selection(BLOOD_GROUPS, string="Blood Group")
    allergy_level = fields.Selection(ALLERGY_LEVELS, string="Allergies", default="none", required=True)
    allergies = fields.Char(string="Allergic To", help="Foods, medicines, insect stings...")
    epipen = fields.Boolean(string="Adrenaline Auto-injector at School")
    asthma = fields.Boolean(string="Asthma")
    diabetes = fields.Boolean(string="Diabetes")
    epilepsy = fields.Boolean(string="Epilepsy")
    heart = fields.Boolean(string="Heart Condition")
    conditions_note = fields.Char(string="Other Conditions")
    special_needs = fields.Text(string="Health or Special Needs", help="As the family wrote it when applying; the "
                                "teachers never see it.")
    medication = fields.Text(string="Treatment Taken at School", help="Medicine, dose and time.")
    emergency_plan = fields.Text(string="What to Do in an Emergency")
    doctor_name = fields.Char(string="Doctor")
    doctor_phone = fields.Char(string="Doctor's Phone")
    insurance = fields.Char(string="Insurance", help="School insurance or health cover, with its number.")
    vaccines_ok = fields.Boolean(string="Vaccinations Up to Date")
    vaccines_note = fields.Char(string="Vaccinations Note")
    contact1_name = fields.Char(string="Emergency Contact")
    contact1_relation = fields.Char(string="Relation")
    contact1_phone = fields.Char(string="Phone")
    contact2_name = fields.Char(string="Second Emergency Contact")
    contact2_relation = fields.Char(string="Second Contact's Relation")
    contact2_phone = fields.Char(string="Second Contact's Phone")
    share_alerts = fields.Boolean(
        string="Teachers and Bus Crew See the Alert",
        help="The family agrees that the pupil's teachers and bus crew see a short alert line (allergy, condition, "
             "treatment) and the emergency contact.")
    consent_by_id = fields.Many2one("res.users", string="Agreed by", ondelete="set null")
    consent_on = fields.Datetime(string="Agreed on")
    confirmed_on = fields.Date(string="Checked by the Family on",
                               help="The family confirmed the record is up to date (asked again every school year).")
    updated_by_id = fields.Many2one("res.users", string="Last Changed by", ondelete="set null")

    _student_uniq = models.Constraint("UNIQUE(student_id)", "A pupil has one health record.")

    def _alerts(self):
        """The short alert line, in the user's language: [text] (empty when there is nothing to know)."""
        self.ensure_one()
        _ = self.env._
        out = []
        if self.allergy_level != "none":
            label = _("Severe allergy") if self.allergy_level == "severe" else _("Allergy")
            text = f"{label}: {self.allergies}" if self.allergies else label
            out.append(text + (" · " + _("auto-injector at school") if self.epipen else ""))
        labels = {"asthma": _("Asthma"), "diabetes": _("Diabetes"), "epilepsy": _("Epilepsy"), "heart": _("Heart condition")}
        out += [labels[c] for c in CONDITIONS if self[c]]
        if self.conditions_note:
            out.append(self.conditions_note)
        if self.medication:
            out.append(_("Treatment at school"))
        return out

    def _severe(self):
        self.ensure_one()
        return self.allergy_level == "severe" or self.diabetes or self.epilepsy or self.heart

    @api.model
    def _algharb_cron_purge(self):
        """Health records of pupils who left the school more than a year ago are deleted (law 09-08)."""
        limit = fields.Date.context_today(self) - timedelta(days=KEEP_AFTER_LEAVING)
        old = self.sudo().search([("student_id.state", "=", "left"), ("student_id.leave_date", "<", limit)], limit=5000)
        old.unlink()
        return len(old)
