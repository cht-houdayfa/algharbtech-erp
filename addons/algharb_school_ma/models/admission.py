import secrets
from datetime import timedelta

from odoo import api, fields, models
from odoo.exceptions import ValidationError

from ..lib.privacy import KEEP_UNDECIDED

STATES = [
    ("new", "Received"), ("review", "Under Review"), ("waitlist", "Waiting List"),
    ("accepted", "Accepted"), ("refused", "Refused"), ("cancelled", "Withdrawn"),
]
OPEN_STATES = ("new", "review", "waitlist")


class AlgharbSchoolApplication(models.Model):
    """A family's application for a new pupil, sent from the school's public admission form (or typed in by
    the office). Accepting it enrols the pupil in a class and bills the registration fee."""
    _name = "algharb.school.application"
    _description = "Admission Application"
    _inherit = ["mail.thread"]
    _order = "create_date desc, id desc"

    name = fields.Char(string="Reference", required=True, copy=False, readonly=True, default="/", index=True)
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    year_id = fields.Many2one("algharb.school.year", string="School Year", required=True, ondelete="restrict", index=True)
    level_id = fields.Many2one("algharb.school.level", string="Level", required=True, ondelete="restrict", index=True)
    state = fields.Selection(STATES, string="Status", default="new", required=True, tracking=True, index=True)
    access_token = fields.Char(copy=False, default=lambda self: secrets.token_urlsafe(18), groups="base.group_system")
    status_url = fields.Char(copy=False, groups="base.group_system", help="The family's link to follow the application.")

    child_name = fields.Char(string="Child's Name", required=True)
    child_name_latin = fields.Char(string="Name in Latin Letters")
    birth_date = fields.Date(string="Date of Birth", required=True)
    gender = fields.Selection([("female", "Girl"), ("male", "Boy")], string="Gender")
    previous_school = fields.Char(string="Previous School")
    massar_code = fields.Char(string="Massar Code")
    transport = fields.Boolean(string="School Transport")
    canteen = fields.Boolean(string="Canteen")
    needs = fields.Text(string="Health or Special Needs")

    guardian_name = fields.Char(string="Parent or Guardian", required=True)
    guardian_phone = fields.Char(string="Phone", required=True)
    guardian_email = fields.Char(string="Email")
    guardian_lang = fields.Selection([("ar", "Arabic"), ("fr", "French"), ("en", "English")], string="Language",
                                     default="fr", required=True)
    city = fields.Char(string="City")
    message = fields.Text(string="Message from the Family")
    consent_on = fields.Datetime(string="Agreed on", readonly=True, copy=False,
                                 help="When the family agreed, on the online form, that the school processes these details.")
    consent_notice = fields.Text(string="Notice Agreed to", readonly=True, copy=False)
    source = fields.Selection([("web", "Online Form"), ("office", "Office")], default="office", required=True)

    family_id = fields.Many2one("res.partner", string="Known Family", ondelete="set null",
                                help="A family of the school with the same phone or email: the pupil joins it.")
    internal_note = fields.Text(string="Internal Note")
    refusal_reason = fields.Text(string="Reason Given to the Family")
    decided_on = fields.Date(string="Decided on", readonly=True)
    student_id = fields.Many2one("algharb.student", string="Pupil", readonly=True, ondelete="set null")
    class_id = fields.Many2one(related="student_id.class_id", string="Class")
    invoice_id = fields.Many2one("account.move", string="Registration Invoice", readonly=True, ondelete="set null")

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if vals.get("name", "/") == "/":
                vals["name"] = self.env["ir.sequence"].with_company(vals.get("company_id") or self.env.company.id) \
                    .next_by_code("algharb.school.application") or "/"
        return super().create(vals_list)

    @api.constrains("year_id", "level_id", "company_id")
    def _check_company(self):
        for app in self:
            if app.year_id.company_id != app.company_id or app.level_id.company_id != app.company_id:
                raise ValidationError(self.env._("The year and the level belong to another school."))

    @api.model
    def _algharb_cron_purge(self):
        """The health details of applications refused or withdrawn a month ago are deleted (law 09-08)."""
        limit = fields.Date.context_today(self) - timedelta(days=KEEP_UNDECIDED)
        old = self.sudo().search([("needs", "!=", False), ("state", "in", ("refused", "cancelled")),
                                  ("decided_on", "<", limit)], limit=5000)
        old.write({"needs": False})
        return len(old)

    def _waitlist_position(self):
        """Rank of each application on its level's waiting list (first come, first served)."""
        positions = {}
        for app in self.filtered(lambda a: a.state == "waitlist"):
            before = self.search_count([
                ("company_id", "=", app.company_id.id), ("year_id", "=", app.year_id.id), ("level_id", "=", app.level_id.id),
                ("state", "=", "waitlist"), "|", ("create_date", "<", app.create_date),
                "&", ("create_date", "=", app.create_date), ("id", "<", app.id)])
            positions[app.id] = before + 1
        return positions


class AlgharbSchoolYear(models.Model):
    _inherit = "algharb.school.year"

    def _seats_by_level(self):
        """Per level of the year: seats in its classes, pupils already seated (re-enrolled pupils still in last
        year's class included) and seats left; capacity and left are None when a class has no set capacity."""
        self.ensure_one()
        reserved = {}
        for e in self.env["algharb.school.enrolment"].sudo().search(
                [("next_class_id.year_id", "=", self.id), ("moved", "=", False)]):
            reserved[e.next_class_id.id] = reserved.get(e.next_class_id.id, 0) + 1
        result = {}
        for cls in self.sudo().class_ids:
            row = result.setdefault(cls.level_id.id, {"capacity": 0, "pupils": 0, "classes": 0})
            row["classes"] += 1
            row["pupils"] += cls.student_count + reserved.get(cls.id, 0)
            if row["capacity"] is not None:
                row["capacity"] = row["capacity"] + cls.capacity if cls.capacity else None
        for row in result.values():
            row["left"] = max(row["capacity"] - row["pupils"], 0) if row["capacity"] is not None else None
        return result


class ResCompany(models.Model):
    _inherit = "res.company"

    algharb_school_admission_year_id = fields.Many2one(
        "algharb.school.year", string="Online Admissions For", ondelete="set null",
        help="The school year families can apply for on the public admission form. Empty: the form is closed.")
    algharb_school_admission_note = fields.Text(
        string="Admission Form Note", help="Shown to families above the form, e.g. documents to bring.")
    algharb_school_cndp_number = fields.Char(
        string="CNDP Authorisation", help="Number of the CNDP's authorisation, printed on the notice to families.")
    algharb_school_hosting_id = fields.Many2one(
        "res.country", string="Data Hosted In", ondelete="set null",
        help="The country of the server, told to families on the admission form when it is not Morocco.")

    def _algharb_privacy_notice(self):
        """What families are told before they send an application (law 09-08, article 5), in the language of the context:
        (the notice on the form, the details behind it), two lists of sentences."""
        self.ensure_one()
        _ = self.env._
        country = self.algharb_school_hosting_id
        # Each part keeps its own direction: an Arabic school name in a French notice, a phone number in an Arabic one.
        contact = " · ".join(f"\u2068{p}\u2069" for p in (self.name, self.phone, self.email) if p)
        notice = [_("These details are used to study the application and, if the child is accepted, to follow their "
                    "schooling. The school's office reads them.")]
        if country and country.code != "MA":
            notice.append(_("The data is hosted outside Morocco (%(country)s).", country=country.name))
        notice.append(_("To read, correct or object to them (law 09-08): %(contact)s.", contact=contact))
        if self.algharb_school_cndp_number:
            notice.append(_("CNDP authorisation no. %(number)s.", number=f"\u2068{self.algharb_school_cndp_number}\u2069"))
        details = [
            _("The health details go to the child's health record: teachers and the bus crew only see a short alert, "
              "and only if you agree to it."),
            _("If the application is refused or withdrawn, its health details are deleted after %(days)s days. The "
              "health record is deleted one year after the child leaves the school.", days=KEEP_UNDECIDED),
            _("The form is sent over the Internet, an open network: although the connection is encrypted, a third "
              "party could unlawfully read what is sent."),
        ]
        return notice, details
