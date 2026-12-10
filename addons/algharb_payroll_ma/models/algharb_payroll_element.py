from odoo import api, fields, models
from odoo.exceptions import UserError, ValidationError

# Default salary elements of a Moroccan company. Exempt caps come from the CGI
# (art. 57) and the CNSS practice; to be validated by a chartered accountant.
# (code, kind, per_day, ir_cap, cnss_cap, en, fr, ar)
DEFAULT_ELEMENTS = (
    ("PERF", "taxable", False, None, None, "Performance bonus", "Prime de rendement", "منحة المردودية"),
    ("M13", "taxable", False, None, None, "13th month", "13e mois", "الشهر الثالث عشر"),
    ("AID", "taxable", False, None, None, "Eid bonus", "Prime de l'Aïd", "منحة العيد"),
    ("COMM", "taxable", False, None, None, "Sales commission", "Commission sur ventes", "عمولة المبيعات"),
    ("TRANS", "exempt", False, 500, 500, "Transport allowance (urban area)",
     "Indemnité de transport (périmètre urbain)", "تعويض النقل (داخل المدار الحضري)"),
    ("TRANSX", "exempt", False, 750, 750, "Transport allowance (outside the urban area)",
     "Indemnité de transport (hors périmètre urbain)", "تعويض النقل (خارج المدار الحضري)"),
    ("MEAL", "exempt", True, 40, 30, "Meal vouchers", "Titres-repas", "تذاكر الأكل"),
    ("EXP", "exempt", False, None, None, "Reimbursement of justified expenses",
     "Remboursement de frais justifiés", "استرجاع مصاريف مبررة"),
)


class AlgharbPayrollElement(models.Model):
    _name = "algharb.payroll.element"
    _description = "Salary Element"
    _order = "kind desc, sequence, id"

    name = fields.Char(string="Name", required=True, translate=True)
    code = fields.Char(string="Code")
    sequence = fields.Integer(default=10)
    active = fields.Boolean(default=True)
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    kind = fields.Selection(
        [("taxable", "Taxable bonus"), ("exempt", "Exempt allowance")], string="Kind", required=True,
        default="taxable",
        help="Taxable bonuses are subject to CNSS, AMO and IR. Exempt allowances are not, up to their caps; "
        "the part over a cap is taxed like a bonus.",
    )
    per_day = fields.Boolean(
        string="Cap per Day", help="The caps are per day worked (e.g. meal vouchers), otherwise per month.",
    )
    ir_capped = fields.Boolean(string="IR Cap", help="Unticked: exempt from IR whatever the amount.")
    ir_cap = fields.Float(string="IR Exemption Cap")
    cnss_capped = fields.Boolean(string="CNSS Cap", help="Unticked: exempt from CNSS whatever the amount.")
    cnss_cap = fields.Float(string="CNSS Exemption Cap")

    @api.constrains("ir_cap", "cnss_cap")
    def _check_caps(self):
        if any(e.ir_cap < 0 or e.cnss_cap < 0 for e in self):
            raise ValidationError(self.env._("Exemption caps cannot be negative."))

    def _caps(self, days):
        """(IR cap, CNSS cap) of the month; None when there is no cap."""
        self.ensure_one()
        from ..lib.ma_payroll import allowance_cap
        ir = allowance_cap(self.ir_cap, self.per_day, days) if self.ir_capped else None
        cnss = allowance_cap(self.cnss_cap, self.per_day, days) if self.cnss_capped else None
        return ir, cnss

    @api.model
    def _algharb_ensure_defaults(self, company=None):
        """Creates the default elements of a company once."""
        company = company or self.env.company
        Element = self.sudo().with_context(active_test=False, lang="en_US")
        if Element.search_count([("company_id", "=", company.id)], limit=1):
            return
        for seq, (code, kind, per_day, ir_cap, cnss_cap, en, fr, ar) in enumerate(DEFAULT_ELEMENTS):
            element = Element.create({
                "name": en, "code": code, "kind": kind, "per_day": per_day, "sequence": seq,
                "company_id": company.id,
                "ir_capped": ir_cap is not None, "ir_cap": ir_cap or 0,
                "cnss_capped": cnss_cap is not None, "cnss_cap": cnss_cap or 0,
            })
            langs = {code for code, _name in self.env["res.lang"].get_installed()}
            element.update_field_translations("name", {
                lang: value for lang, value in (("fr_FR", fr), ("ar_001", ar)) if lang in langs
            })


class AlgharbEmployeeElement(models.Model):
    """A salary element paid every month to an employee, copied onto each new payslip."""
    _name = "algharb.employee.element"
    _description = "Recurring Salary Element"
    _order = "employee_id, id"

    employee_id = fields.Many2one("hr.employee", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="employee_id.company_id", store=True)
    element_id = fields.Many2one(
        "algharb.payroll.element", string="Element", required=True, ondelete="restrict",
        domain="[('company_id', '=', company_id)]",
    )
    amount = fields.Float(string="Monthly Amount", required=True)

    @api.constrains("amount")
    def _check_amount(self):
        if any(line.amount <= 0 for line in self):
            raise ValidationError(self.env._("The amount must be positive."))


class AlgharbPayslipLine(models.Model):
    """A named bonus or allowance on a payslip."""
    _name = "algharb.payslip.line"
    _description = "Payslip Element"
    _order = "payslip_id, id"

    payslip_id = fields.Many2one("algharb.payslip", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="payslip_id.company_id", store=True)
    currency_id = fields.Many2one(related="payslip_id.currency_id")
    element_id = fields.Many2one(
        "algharb.payroll.element", string="Element", required=True, ondelete="restrict",
        domain="[('company_id', '=', company_id)]",
    )
    kind = fields.Selection(related="element_id.kind")
    amount = fields.Monetary(string="Amount", required=True)
    days = fields.Float(
        string="Days", help="Days worked, for an allowance capped per day. Empty: the days declared to the CNSS.",
    )
    ir_exempt = fields.Monetary(string="Exempt from IR", compute="_compute_split")
    ir_excess = fields.Monetary(string="Taxed over the IR Cap", compute="_compute_split")
    cnss_excess = fields.Monetary(string="Subject to CNSS over its Cap", compute="_compute_split")

    @api.depends("amount", "days", "element_id", "payslip_id.cnss_days")
    def _compute_split(self):
        from ..lib.ma_payroll import allowance_split
        for line in self:
            if line.element_id.kind != "exempt":
                line.ir_exempt = line.ir_excess = line.cnss_excess = 0
                continue
            ir_cap, cnss_cap = line.element_id._caps(line._days())
            exempt, excess = allowance_split(line.amount, ir_cap)
            line.ir_exempt, line.ir_excess = float(exempt), float(excess)
            line.cnss_excess = float(allowance_split(line.amount, cnss_cap)[1])

    def _days(self):
        self.ensure_one()
        return self.days or self.payslip_id.cnss_days

    @api.constrains("amount", "days")
    def _check_amount(self):
        for line in self:
            if line.amount <= 0:
                raise ValidationError(self.env._("The amount must be positive."))
            if line.days < 0 or line.days > 31:
                raise ValidationError(self.env._("Days must be between 0 and 31."))

    @api.model_create_multi
    def create(self, vals_list):
        lines = super().create(vals_list)
        lines.payslip_id._algharb_check_draft()
        return lines

    def write(self, vals):
        self.payslip_id._algharb_check_draft()
        return super().write(vals)

    def unlink(self):
        self.payslip_id._algharb_check_draft()
        return super().unlink()
