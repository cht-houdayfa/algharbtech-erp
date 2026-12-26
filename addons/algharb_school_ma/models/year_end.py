from odoo import api, fields, models
from odoo.exceptions import UserError, ValidationError

DECISIONS = [("promoted", "Promoted"), ("repeat", "Repeats the Year"), ("graduated", "Completed the School"),
             ("left", "Leaves the School")]


class ResCompany(models.Model):
    _inherit = "res.company"

    algharb_school_pass_average = fields.Float(
        string="Pass Average", default=10.0, digits=(4, 2),
        help="Yearly average out of 20 a pupil needs to move up to the next level.",
    )


class AlgharbSchoolLevel(models.Model):
    _inherit = "algharb.school.level"

    next_level_id = fields.Many2one(
        "algharb.school.level", string="Next Level", ondelete="set null",
        domain="[('company_id', '=', company_id), ('id', '!=', id)]",
        help="Level a pupil moves up to at the end of the year. Empty: not set yet, unless this is the last level.",
    )
    is_last_level = fields.Boolean(
        string="Last Level", help="Pupils who pass this level complete the school: it has no next level.",
    )
    reregistration = fields.Monetary(
        string="Re-enrolment Fee", help="Yearly fee of returning pupils; when empty, the registration fee applies.",
    )

    def _algharb_has_next(self):
        """True with a next level, False for the school's last level, None while neither is set."""
        self.ensure_one()
        return True if self.next_level_id else False if self.is_last_level else None

    @api.onchange("next_level_id")
    def _onchange_next_level(self):
        if self.next_level_id:
            self.is_last_level = False

    @api.onchange("is_last_level")
    def _onchange_is_last_level(self):
        if self.is_last_level:
            self.next_level_id = False

    @api.constrains("next_level_id", "is_last_level", "reregistration")
    def _check_next_level(self):
        for level in self:
            if level.reregistration < 0:
                raise ValidationError(self.env._("Fees cannot be negative."))
            if level.is_last_level and level.next_level_id:
                raise ValidationError(self.env._("%s is either the last level or has a next level, not both.", level.name))
            seen, current = {level.id}, level.next_level_id
            while current:
                if current.id in seen:
                    raise ValidationError(self.env._("The next levels cannot loop back to a previous level."))
                seen.add(current.id)
                current = current.next_level_id


class AlgharbSchoolYear(models.Model):
    _inherit = "algharb.school.year"

    state = fields.Selection([("open", "Open"), ("closed", "Closed")], string="Status", default="open", required=True)
    closed_on = fields.Date(string="Closed On", readonly=True)
    enrolment_ids = fields.One2many("algharb.school.enrolment", "year_id", string="Results of the Year")

    def _algharb_check_open(self):
        for year in self:
            if year.state == "closed":
                raise UserError(self.env._("The school year %s is closed: reopen it to change its marks.", year.name))


class AlgharbSchoolEnrolment(models.Model):
    """A pupil's year in the school: class, results and the class council's decision, kept after they move on."""
    _name = "algharb.school.enrolment"
    _description = "Pupil's School Year"
    _order = "year_id desc, student_id"

    student_id = fields.Many2one("algharb.student", string="Pupil", required=True, ondelete="cascade", index=True)
    year_id = fields.Many2one("algharb.school.year", string="School Year", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="year_id.company_id", store=True, index=True)
    class_id = fields.Many2one("algharb.school.class", string="Class", required=True, ondelete="restrict")
    level_id = fields.Many2one(related="class_id.level_id", store=True)
    average_1 = fields.Float(string="First Term Average", digits=(4, 2))
    average_2 = fields.Float(string="Second Term Average", digits=(4, 2))
    average = fields.Float(string="Yearly Average", digits=(4, 2))
    has_average = fields.Boolean(string="Has Marks")
    rank = fields.Integer(string="Rank")
    class_size = fields.Integer(string="Pupils Ranked")
    decision = fields.Selection(DECISIONS, string="Decision", required=True)
    next_level_id = fields.Many2one("algharb.school.level", string="Next Year's Level", ondelete="set null")
    next_class_id = fields.Many2one("algharb.school.class", string="Next Year's Class", ondelete="set null", index=True)
    moved = fields.Boolean(string="Moved to the Next Class", help="The pupil now sits in the next year's class.")

    _student_year_uniq = models.Constraint("UNIQUE(student_id, year_id)", "A pupil has one result per school year.")

    @api.constrains("next_class_id", "decision")
    def _check_next_class(self):
        for line in self:
            if line.next_class_id and line.decision not in ("promoted", "repeat"):
                raise ValidationError(self.env._("Only a promoted or repeating pupil is re-enrolled."))


class AlgharbSchoolGrade(models.Model):
    _inherit = "algharb.school.grade"

    @api.model_create_multi
    def create(self, vals_list):
        years = self.env["algharb.school.year"].browse({v["year_id"] for v in vals_list if v.get("year_id")})
        years._algharb_check_open()
        return super().create(vals_list)

    def write(self, vals):
        self.year_id._algharb_check_open()
        return super().write(vals)

    def unlink(self):
        self.year_id._algharb_check_open()
        return super().unlink()


class AlgharbStudent(models.Model):
    _inherit = "algharb.student"

    enrolment_ids = fields.One2many("algharb.school.enrolment", "student_id", string="School Years")

    def _algharb_registration_fee(self, year, level=None):
        """Yearly fee of the pupil for `year`: the re-enrolment fee of the level once they had an earlier year."""
        self.ensure_one()
        level = level or self.level_id
        fees = level._algharb_fees(year)
        returning = self.enrolment_ids.filtered(lambda e: e.year_id.date_start < year.date_start)
        return fees["reregistration"] if returning and fees["reregistration"] else fees["registration"]

    def _algharb_yearly_fees(self, year, level=None):
        """[(kind, amount)] the pupil owes once for `year`: registration (or re-enrolment) and insurance."""
        self.ensure_one()
        insurance = (level or self.level_id)._algharb_fees(year)["insurance"]
        fees = [("registration", self._algharb_registration_fee(year, level)), ("insurance", insurance)]
        return [(kind, amount) for kind, amount in fees if amount]
