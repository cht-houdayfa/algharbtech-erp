import hashlib
import json
from datetime import timedelta

from odoo import api, fields, models
from odoo.exceptions import UserError, ValidationError
from odoo.tools import html_sanitize

from ..lib.contract_text import DEFAULT_CLAUSES, fill, lang_key, text_to_html

FEE_FIELDS = ("tuition", "registration", "reregistration", "insurance")
CONTRACT_STATES = [("sent", "To Sign"), ("signed", "Signed"), ("cancelled", "Cancelled")]
SIGN_METHODS = [("portal", "Online"), ("paper", "On Paper")]
DOC_KINDS = [("certificate", "School Certificate"), ("leaving", "Leaving Certificate"),
             ("report_card", "Report Card"), ("other", "Other Document")]
DOC_STATES = [("open", "To Prepare"), ("done", "Issued"), ("cancelled", "Cancelled")]
DOC_HOURS = 72  # the standard contract: documents within 72 hours, even when fees are late


class AlgharbSchoolFee(models.Model):
    """The fees of a level for one school year. A year's grid is fixed once the year has started: fees may go
    down but never up during the year (standard school-family contract); increases go to the next year's grid,
    with their reason, and are announced to families before re-enrolment."""
    _name = "algharb.school.fee"
    _description = "School Fees of a Year"
    _order = "year_id desc, level_id"

    year_id = fields.Many2one("algharb.school.year", string="School Year", required=True, ondelete="cascade", index=True)
    level_id = fields.Many2one("algharb.school.level", string="Level", required=True, ondelete="cascade")
    company_id = fields.Many2one(related="year_id.company_id", store=True, index=True)
    currency_id = fields.Many2one(related="company_id.currency_id")
    tuition = fields.Monetary(string="Monthly Tuition", required=True)
    registration = fields.Monetary(string="Yearly Registration Fee")
    reregistration = fields.Monetary(string="Re-enrolment Fee")
    insurance = fields.Monetary(string="Yearly Insurance Fee")
    reason = fields.Char(string="Reason for the Change")
    published_on = fields.Date(string="Announced On", readonly=True)

    _year_level_uniq = models.Constraint("UNIQUE(year_id, level_id)", "A level has one fee grid per school year.")

    @api.constrains("tuition", "registration", "reregistration", "insurance")
    def _check_fees(self):
        if any(fee[f] < 0 for fee in self for f in FEE_FIELDS):
            raise ValidationError(self.env._("Fees cannot be negative."))

    def _algharb_started(self):
        self.ensure_one()
        return self.year_id.date_start <= fields.Date.context_today(self)

    def write(self, vals):
        if not self.env.context.get("algharb_fee_freeze"):
            for fee in self:
                if fee._algharb_started() and any(f in vals and float(vals[f] or 0) > fee[f] for f in FEE_FIELDS):
                    raise UserError(self.env._(
                        "The fees of %(year)s cannot rise: the school year has started (standard school-family "
                        "contract). Set the increase in the next year's fees.", year=fee.year_id.name))
        return super().write(vals)


class AlgharbSchoolLevel(models.Model):
    _inherit = "algharb.school.level"

    def _algharb_fees(self, year):
        """{tuition, registration, reregistration, insurance} of the level for `year`: its grid, else the level's fees."""
        self.ensure_one()
        grid = self.env["algharb.school.fee"].search([("year_id", "=", year.id), ("level_id", "=", self.id)], limit=1) \
            if year else False
        source = grid or self
        return {f: source[f] for f in FEE_FIELDS}

    def write(self, vals):
        """Raising a level's fees while a school year runs keeps that year's fees as they were: the running year
        gets a grid with the old amounts before the change (the new amounts are for the years without a grid)."""
        if any(f in vals for f in FEE_FIELDS):
            Fee = self.env["algharb.school.fee"].sudo()
            for level in self:
                if not any(float(vals.get(f, level[f]) or 0) > level[f] for f in FEE_FIELDS):
                    continue
                year = self.env["algharb.school.year"].with_company(level.company_id)._current()
                if year and year.date_start <= fields.Date.context_today(self) \
                        and not Fee.search_count([("year_id", "=", year.id), ("level_id", "=", level.id)]):
                    Fee.create({"year_id": year.id, "level_id": level.id, **{f: level[f] for f in FEE_FIELDS}})
        return super().write(vals)


class AlgharbSchoolContractTemplate(models.Model):
    """The school's contract clauses for a school year, in each language (the director adapts the default text)."""
    _name = "algharb.school.contract.template"
    _description = "School-Family Contract Template"
    _order = "year_id desc"

    year_id = fields.Many2one("algharb.school.year", string="School Year", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="year_id.company_id", store=True, index=True)
    # Text, not Html: Odoo translates an Html field term by term, so saving one language replaced the others. The
    # value is built from escaped plain text, and sanitised again on each contract.
    clauses = fields.Text(string="Clauses", translate=True)

    _year_uniq = models.Constraint("UNIQUE(year_id)", "A school year has one contract template.")

    @api.model
    def _algharb_for(self, year):
        """The year's template, created with the default clauses in every installed language."""
        template = self.search([("year_id", "=", year.id)], limit=1)
        if not template:
            template = self.sudo().create({"year_id": year.id})
            template._algharb_reset()
        return template

    def _algharb_reset(self):
        for template in self.sudo():
            for code, _name in self.env["res.lang"].get_installed():
                template.with_context(lang=code).clauses = text_to_html(DEFAULT_CLAUSES[lang_key(code)])


class AlgharbSchoolContract(models.Model):
    """The yearly contract between the school and a pupil's family: the fees that pupil pays, the clauses of the
    year, in the family's language. Its content is fixed when it is issued (with a SHA-256 fingerprint) and
    signed by the guardian online, or recorded by the office as signed on paper."""
    _name = "algharb.school.contract"
    _description = "School-Family Contract"
    _order = "year_id desc, id desc"

    student_id = fields.Many2one("algharb.student", string="Pupil", required=True, ondelete="cascade", index=True)
    guardian_id = fields.Many2one("res.partner", string="Family", required=True, ondelete="restrict", index=True)
    year_id = fields.Many2one("algharb.school.year", string="School Year", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="year_id.company_id", store=True, index=True)
    currency_id = fields.Many2one(related="company_id.currency_id")
    state = fields.Selection(CONTRACT_STATES, string="Status", default="sent", required=True, index=True)
    lang = fields.Char(string="Language")
    content = fields.Json(string="Content", readonly=True)
    clauses = fields.Html(string="Clauses", sanitize=True, readonly=True)
    content_hash = fields.Char(string="Fingerprint (SHA-256)", readonly=True)
    issued_by_id = fields.Many2one("res.users", string="Issued By", default=lambda self: self.env.user, ondelete="set null")
    signed_on = fields.Datetime(string="Signed On", readonly=True)
    signer_name = fields.Char(string="Signed By", readonly=True)
    signer_user_id = fields.Many2one("res.users", string="Signing User", readonly=True, ondelete="set null")
    signer_ip = fields.Char(string="IP Address", readonly=True)
    sign_method = fields.Selection(SIGN_METHODS, string="Signature", readonly=True)
    recorded_by_id = fields.Many2one("res.users", string="Recorded By", readonly=True, ondelete="set null")
    reminded_on = fields.Datetime(string="Last Reminder", readonly=True)

    @api.constrains("student_id", "year_id", "state")
    def _check_one_per_year(self):
        for contract in self.filtered(lambda c: c.state != "cancelled"):
            if self.search_count([("id", "!=", contract.id), ("student_id", "=", contract.student_id.id),
                                  ("year_id", "=", contract.year_id.id), ("state", "!=", "cancelled")]):
                raise ValidationError(self.env._("%(pupil)s already has a contract for %(year)s.",
                                                 pupil=contract.student_id.name, year=contract.year_id.name))

    @staticmethod
    def _algharb_hash(content, clauses):
        data = json.dumps({"content": content, "clauses": clauses or ""}, sort_keys=True, ensure_ascii=False)
        return hashlib.sha256(data.encode()).hexdigest()

    def _algharb_intact(self):
        self.ensure_one()
        return self.content_hash == self._algharb_hash(self.content, str(self.clauses or ""))

    def _algharb_sign(self, name, method, user=None, ip=None, when=None):
        """Records the signature: online by the guardian's user, or on paper as recorded by the office."""
        self.ensure_one()
        if self.state != "sent":
            raise UserError(self.env._("This contract cannot be signed any more."))
        name = (name or "").strip()[:120]
        if len(name) < 3:
            raise UserError(self.env._("Write the full name of the person who signs."))
        if not self._algharb_intact():
            raise UserError(self.env._("This contract was changed after it was issued: ask the school to issue it again."))
        self.sudo().write({
            "state": "signed", "signer_name": name, "sign_method": method, "signed_on": when or fields.Datetime.now(),
            "signer_user_id": user.id if user and method == "portal" else False, "signer_ip": (ip or "")[:64] or False,
            "recorded_by_id": self.env.user.id if method == "paper" else False,
        })


class AlgharbSchoolDocRequest(models.Model):
    """A family's request for a document of the pupil: the school issues it within 72 hours, even when fees are
    late (standard school-family contract)."""
    _name = "algharb.school.doc.request"
    _description = "Pupil Document Request"
    _order = "state, requested_on"

    student_id = fields.Many2one("algharb.student", string="Pupil", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="student_id.company_id", store=True, index=True)
    kind = fields.Selection(DOC_KINDS, string="Document", required=True)
    note = fields.Char(string="Note")
    state = fields.Selection(DOC_STATES, string="Status", default="open", required=True, index=True)
    requested_on = fields.Datetime(string="Requested On", default=fields.Datetime.now, required=True)
    requested_by_id = fields.Many2one("res.users", string="Requested By", default=lambda self: self.env.user,
                                      ondelete="set null")
    by_family = fields.Boolean(string="Asked by the Family")
    done_on = fields.Datetime(string="Issued On", readonly=True)
    done_by_id = fields.Many2one("res.users", string="Issued By", readonly=True, ondelete="set null")

    def _algharb_deadline(self):
        self.ensure_one()
        return self.requested_on + timedelta(hours=DOC_HOURS)

    def _algharb_overdue(self, now=None):
        self.ensure_one()
        return self.state == "open" and (now or fields.Datetime.now()) > self._algharb_deadline()


class AlgharbStudent(models.Model):
    _inherit = "algharb.student"

    contract_ids = fields.One2many("algharb.school.contract", "student_id", string="Contracts")

    def _algharb_contract_content(self, year, lang):
        """What the contract says for this pupil and year, in `lang` (fixed when the contract is issued)."""
        self.ensure_one()
        env = self.with_context(lang=lang).env
        company = self.company_id
        cls = self.class_id if self.class_id.year_id == year else (
            self.enrolment_ids.filtered(lambda e: e.year_id == year).class_id[:1]
            or self.enrolment_ids.filtered(lambda e: e.next_class_id.year_id == year).next_class_id[:1])
        level = cls.level_id or self.level_id
        fees = level._algharb_fees(year)
        months = len(year._months())
        lines = []
        registration = self._algharb_registration_fee(year, level)
        returning = bool(fees["reregistration"] and self.enrolment_ids.filtered(lambda e: e.year_id.date_start < year.date_start))
        if registration:
            lines.append({"kind": "registration", "label": env._("Re-enrolment fee") if returning else env._("Registration fee"),
                          "amount": registration, "period": env._("once a year")})
        if fees["insurance"]:
            lines.append({"kind": "insurance", "label": env._("School insurance"), "amount": fees["insurance"],
                          "period": env._("once a year")})
        if fees["tuition"]:
            lines.append({"kind": "tuition", "label": env._("Tuition"), "amount": fees["tuition"],
                          "period": env._("per month, %s months", months)})
        if self.transport and self._algharb_transport_fee():
            lines.append({"kind": "transport", "label": env._("School transport"), "amount": self._algharb_transport_fee(),
                          "period": env._("per month")})
        if self.canteen and self.canteen_plan == "month" and company.algharb_school_canteen_fee:
            lines.append({"kind": "canteen", "label": env._("Canteen"), "amount": company.algharb_school_canteen_fee,
                          "period": env._("per month")})
        elif self.canteen and self.canteen_plan == "meal" and company.algharb_school_meal_price:
            lines.append({"kind": "canteen", "label": env._("Canteen"), "amount": company.algharb_school_meal_price,
                          "period": env._("per meal taken")})
        reductions = []
        if self.scholarship:
            reductions.append(env._("Scholarship: %s%% of the tuition", round(self.scholarship, 2)))
        if company.algharb_school_sibling_discount:
            reductions.append(env._("From the second child of the family: %s%% off the tuition",
                                    round(company.algharb_school_sibling_discount, 2)))
        frequency = self.env["algharb.school.pay.plan"].sudo()._algharb_frequency(self.guardian_id, year)
        if frequency != "monthly":
            pct = company._algharb_plan_discount(frequency)
            plan = env._("Fees paid each term in advance") if frequency == "quarterly" \
                else env._("Fees paid for the whole year in advance")
            reductions.append(env._("%(plan)s: %(pct)s%% off the tuition", plan=plan, pct=round(pct, 2)) if pct else plan)
        insurance = company.with_context(lang=lang).algharb_school_insurance_note or ""
        family = self.guardian_id.sudo()
        relations = dict(family._fields["algharb_relation"]._description_selection(env))
        # Only what is known: a contract issued before these were kept is not issued again for nothing.
        guardians = {k: v for k, v in (
            ("guardian_relation", relations.get(family.algharb_relation)), ("guardian_cin", family.algharb_cin),
            ("guardian2", family.algharb_guardian2_name),
            ("guardian2_relation", relations.get(family.algharb_guardian2_relation))) if v}
        return {
            **guardians, "school": company.name, "school_address": ", ".join(p for p in (company.street, company.city) if p),
            "school_phone": company.phone or "", "school_email": company.email or "",
            "year": year.name, "year_start": str(year.date_start), "year_end": str(year.date_end),
            "pupil": self.name, "massar": self.massar_code or "", "birth_date": str(self.birth_date or ""),
            "class": cls.name or "", "level": level.with_context(lang=lang).name or "",
            "guardian": self.guardian_id.name, "guardian_phone": self.guardian_id.phone or "",
            "guardian_email": self.guardian_id.email or "",
            "currency": company.currency_id.name, "fees": lines, "reductions": reductions, "insurance": insurance,
        }

    def _algharb_contract_issue(self, year):
        """Issues the pupil's contract for `year` (in the family's language), or returns the open one. An unsigned
        contract whose fees or clauses changed since is cancelled and issued again."""
        self.ensure_one()
        Contract = self.env["algharb.school.contract"].sudo()
        lang = self.guardian_id.lang or self.env.lang or "fr_FR"
        content = self._algharb_contract_content(year, lang)
        template = self.env["algharb.school.contract.template"].sudo()._algharb_for(year)
        # As the contract's Html field keeps it, so that an unchanged contract has the same fingerprint.
        clauses = str(html_sanitize(fill(template.with_context(lang=lang).clauses or "", content["school"], year.name)))
        current = Contract.search([("student_id", "=", self.id), ("year_id", "=", year.id), ("state", "!=", "cancelled")],
                                  limit=1)
        new_hash = Contract._algharb_hash(content, clauses)
        if current and (current.state == "signed" or current.content_hash == new_hash):
            return current, False
        if current:
            current.state = "cancelled"
        contract = Contract.create({
            "student_id": self.id, "guardian_id": self.guardian_id.id, "year_id": year.id, "lang": lang,
            "content": content, "clauses": clauses, "issued_by_id": self.env.uid,
        })
        # The HTML field may be normalised when stored: fingerprint what is kept.
        contract.content_hash = Contract._algharb_hash(contract.content, str(contract.clauses or ""))
        return contract, True
