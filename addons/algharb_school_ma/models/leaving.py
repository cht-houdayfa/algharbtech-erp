from odoo import api, fields, models
from odoo.exceptions import UserError
from odoo.tools import format_date

from .school_api import _ds
from .year_end_api import ARABIC


class AlgharbSchoolLeaving(models.Model):
    """A pupil's leaving certificate as issued: numbered, kept, and printed again the same. Unpaid fees never
    hold it back (standard school-family contract)."""
    _name = "algharb.school.leaving"
    _description = "Leaving Certificate"
    _order = "id desc"

    name = fields.Char(string="Number", required=True, readonly=True, copy=False,
                       default=lambda self: self.env["ir.sequence"].next_by_code("algharb.school.leaving") or "/")
    student_id = fields.Many2one("algharb.student", string="Pupil", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="student_id.company_id", store=True, index=True)
    pupil_name = fields.Char(string="Pupil's Name", required=True)
    name_latin = fields.Char(string="Name in Latin Letters")
    massar_code = fields.Char(string="Massar Code")
    birth_date = fields.Date(string="Date of Birth")
    class_name = fields.Char(string="Class")
    level_id = fields.Many2one("algharb.school.level", string="Level", ondelete="restrict")
    year_name = fields.Char(string="School Year")
    enrolment_date = fields.Date(string="Enrolment Date", required=True)
    leave_date = fields.Date(string="Leaving Date", required=True)
    issued_on = fields.Date(string="Issued On", required=True)
    issued_by = fields.Many2one("res.users", string="Issued By", ondelete="set null")

    _student_departure_uniq = models.Constraint(
        "UNIQUE(student_id, leave_date)", "This departure already has its certificate.")

    def _algharb_row(self):
        self.ensure_one()
        return {"id": self.id, "number": self.name, "student_id": self.student_id.id, "pupil": self.pupil_name,
                "massar_code": self.massar_code or "", "class_name": self.class_name or "",
                "level_name": self.level_id.name or "", "year_name": self.year_name or "",
                "enrolment_date": _ds(self.enrolment_date), "leave_date": _ds(self.leave_date),
                "issued_on": _ds(self.issued_on), "issued_by": self.issued_by.name or ""}

    def _algharb_text(self):
        """The certificate's sentences, in the language of the environment."""
        self.ensure_one()
        env = self.env
        values = {"school": self.company_id.name, "pupil": self.pupil_name, "massar": self.massar_code or "—",
                  "class": self.class_name or "—", "level": self.level_id.name or "—", "year": self.year_name or "—",
                  "start": format_date(env, self.enrolment_date), "end": format_date(env, self.leave_date)}
        if (env.lang or "").startswith("ar"):
            # Left-to-right marks keep codes, years and dates written in Latin digits whole in the Arabic sentence.
            values = {k: f"\u200e{v}\u200e" if v and not ARABIC.search(v) else v for k, v in values.items()}
        return {
            "body": env._("The director of %(school)s certifies that the pupil %(pupil)s, Massar code %(massar)s, was "
                          "enrolled in our school from %(start)s and has left it on %(end)s. Last class: %(class)s "
                          "(%(level)s), school year %(year)s.", **values),
            "purpose": env._("This certificate is issued at the request of the person concerned, to serve as needed."),
            "place": env._("Issued in %(city)s, on %(date)s.", city=self.company_id.city or "—",
                           date=format_date(env, self.issued_on)),
        }


class AlgharbStudent(models.Model):
    _inherit = "algharb.student"

    @api.model
    def algharb_school_leaving_issue(self, student_id):
        """The certificate of the pupil's departure; asked again, it keeps its number and takes corrections."""
        self._algharb_check()
        student = self._algharb_get("algharb.student", student_id)
        if student.state != "left" or not student.leave_date:
            raise UserError(self.env._("Record the date the pupil leaves before issuing the certificate."))
        Leaving = self.env["algharb.school.leaving"].sudo()
        certificate = Leaving.search([("student_id", "=", student.id), ("leave_date", "=", student.leave_date)])
        vals = {
            "pupil_name": student.name, "name_latin": student.name_latin, "massar_code": student.massar_code,
            "birth_date": student.birth_date, "class_name": student.class_id.name, "level_id": student.level_id.id,
            "year_name": student.class_id.year_id.name, "enrolment_date": student.enrolment_date,
        }
        if certificate:
            certificate.write(vals)
        else:
            certificate = Leaving.create({
                **vals, "student_id": student.id, "leave_date": student.leave_date,
                "issued_on": fields.Date.context_today(self), "issued_by": self.env.uid})
        return certificate._algharb_row()

    @api.model
    def algharb_school_student_detail(self, student_id):
        result = super().algharb_school_student_detail(student_id)
        student = self._algharb_get("algharb.student", student_id)
        result["leavings"] = [c._algharb_row() for c in
                              self.env["algharb.school.leaving"].sudo().search([("student_id", "=", student.id)])]
        return result
