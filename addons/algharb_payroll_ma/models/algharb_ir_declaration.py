import base64
from collections import defaultdict
from datetime import date
from decimal import Decimal

from odoo import api, fields, models
from odoo.exceptions import UserError

from ..lib.ma_payroll import FAMILY_MAX_PERSONS
from ..lib.simpl_ir import (
    FIRST_YEAR_WITHOUT_CODE, Declarant, Declaration, Employee, SimplIrError, filename, rate_code, xml,
)

MARITAL = [("single", "Single"), ("married", "Married"), ("divorced", "Divorced"), ("widower", "Widowed")]


def _split_name(full):
    """'BENNANI SALMA' -> ('BENNANI', 'SALMA'): the CNSS name puts the last name first."""
    parts = (full or "").split(None, 1)
    return (parts[0], parts[1]) if len(parts) == 2 else ((parts or [""])[0], "")


class AlgharbIrDeclaration(models.Model):
    _name = "algharb.ir.declaration"
    _description = "Annual Salaries Declaration (9421)"
    _inherit = ["mail.thread"]
    _order = "year desc"

    name = fields.Char(compute="_compute_name")
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company)
    currency_id = fields.Many2one(related="company_id.currency_id")
    year = fields.Integer(required=True, default=lambda self: fields.Date.context_today(self).year - 1, tracking=True)
    state = fields.Selection(
        [("draft", "Draft"), ("computed", "Computed"), ("generated", "File Generated")],
        default="draft", required=True, tracking=True,
    )
    tax_id = fields.Char(string="Tax ID (IF)", help="Defaults to the company's tax identifier.")
    commune_code = fields.Char(related="company_id.ma_dgi_commune_code", readonly=False)
    representative_last_name = fields.Char(related="company_id.ma_representative_last_name", readonly=False)
    representative_first_name = fields.Char(related="company_id.ma_representative_first_name", readonly=False)
    representative_cin = fields.Char(related="company_id.ma_representative_cin", readonly=False)
    cnss_number = fields.Char(string="CNSS Affiliation Number")
    line_ids = fields.One2many("algharb.ir.declaration.line", "declaration_id", string="Employees")
    total_taxable = fields.Monetary(string="Taxable Gross", compute="_compute_totals")
    total_ir = fields.Monetary(string="IR Withheld", compute="_compute_totals")
    employee_count = fields.Integer(string="Number of Employees", compute="_compute_totals")
    declaration_file = fields.Binary(string="Declaration File (EDI)", attachment=True, readonly=True)
    declaration_filename = fields.Char(readonly=True)

    _year_uniq = models.Constraint(
        "UNIQUE(company_id, year)", "A salaries declaration already exists for this year.",
    )

    @api.depends("year")
    def _compute_name(self):
        for decl in self:
            decl.name = self.env._("Salaries Declaration %s", decl.year)

    @api.depends("line_ids.taxable_gross", "line_ids.ir")
    def _compute_totals(self):
        for decl in self:
            decl.total_taxable = sum(decl.line_ids.mapped("taxable_gross"))
            decl.total_ir = sum(decl.line_ids.mapped("ir"))
            decl.employee_count = len(decl.line_ids)

    def _default_tax_id(self):
        partner = self.company_id.partner_id
        return ("ma_if" in partner._fields and partner.ma_if) or self.company_id.vat or ""

    def _default_cnss_number(self):
        last = self.env["algharb.cnss.declaration"].search(
            [("company_id", "=", self.company_id.id), ("affiliate", "!=", False)], order="date_from desc", limit=1,
        )
        return last.affiliate or ""

    def action_compute(self):
        """One line per employee from the validated payslips of the year."""
        for decl in self:
            slips = self.env["algharb.payslip"].search([
                ("company_id", "=", decl.company_id.id), ("state", "=", "done"),
                ("date_from", ">=", date(decl.year, 1, 1)), ("date_from", "<=", date(decl.year, 12, 31)),
            ], order="date_from")
            if not slips:
                raise UserError(self.env._("No validated payslip in %s.", decl.year))
            by_employee = defaultdict(lambda: self.env["algharb.payslip"])
            for slip in slips:
                by_employee[slip.employee_id] |= slip
            commands = [fields.Command.clear()]
            for employee, group in by_employee.items():
                emp = employee.sudo()
                last, first = _split_name(emp.ma_cnss_name or emp.name)
                address = ", ".join(filter(None, [emp.private_street, emp.private_zip, emp.private_city]))
                commands.append(fields.Command.create({
                    "employee_id": employee.id,
                    "last_name": last,
                    "first_name": first,
                    "address": address,
                    "cin": emp.identification_id or "",
                    "cnss_number": emp.ssnid or "",
                    "number": emp.barcode or str(employee.id),
                    "marital": emp.marital if emp.marital in dict(MARITAL) else "single",
                    "reductions": min(group[-1].dependents, FAMILY_MAX_PERSONS),
                    "days": sum(group.mapped("cnss_days")),
                    "base_salary": sum(group.mapped("base_salary")),
                    "gross": sum(group.mapped("gross")) + sum(group.mapped("exempt_total")),
                    "exempt": sum(group.mapped("exempt_total")),
                    "taxable_gross": sum(group.mapped("gross")),
                    "frais_pro": sum(group.mapped("frais_pro")),
                    "social": sum(group.mapped("cnss_employee")) + sum(group.mapped("amo_employee"))
                    + sum(group.mapped("mutual_employee")),
                    "retirement": sum(group.mapped("cimr_employee")),
                    "net_taxable": sum(group.mapped("net_taxable")),
                    "ir": sum(group.mapped("ir")),
                    "payslip_count": len(group),
                }))
            decl.write({
                "line_ids": commands,
                "tax_id": decl.tax_id or decl._default_tax_id(),
                "cnss_number": decl.cnss_number or decl._default_cnss_number(),
                "declaration_file": False,
                "state": "computed",
            })
        return True

    def _declaration(self):
        company = self.company_id
        partner = company.partner_id
        address = ", ".join(filter(None, [partner.street, partner.street2, partner.zip, partner.city]))
        declarant = Declarant(
            tax_id=self.tax_id or "", company_name=company.name, commune_code=self.commune_code or "",
            address=address, representative_last_name=self.representative_last_name or "",
            representative_first_name=self.representative_first_name or "",
            representative_cin=self.representative_cin or "", cnss_number=self.cnss_number or "",
            rc_number=(partner["ma_rc"] if "ma_rc" in partner._fields else "") or company.company_registry or "", phone=partner.phone or "", email=partner.email or "",
        )
        D = lambda v: Decimal(str(v or 0))  # noqa: E731
        people = [Employee(
            last_name=l.last_name or "", first_name=l.first_name or "", address=l.address or "", cin=l.cin or "",
            cnss_number=l.cnss_number or "", number=l.number or "", marital=l.marital, reductions=l.reductions,
            days=l.days, base_salary=D(l.base_salary), gross=D(l.gross), exempt=D(l.exempt),
            taxable_gross=D(l.taxable_gross), frais_pro=D(l.frais_pro), social=D(l.social),
            retirement=D(l.retirement),
            net_taxable=D(l.net_taxable), ir=D(l.ir),
        ) for l in self.line_ids]
        return Declaration(declarant, self.year, date(self.year, 1, 1), date(self.year, 12, 31), people)

    def action_generate(self):
        self.ensure_one()
        if self.year >= FIRST_YEAR_WITHOUT_CODE:
            raise UserError(self.env._(
                "The file for %(year)s is not available yet: the tax administration has not published the code of the "
                "45%% professional expenses rate. The amounts of the declaration are ready.", year=self.year,
            ))
        if self.state == "draft":
            self.action_compute()
        try:
            data = xml(self._declaration())
        except SimplIrError as e:
            raise UserError(self.env._("The declaration file cannot be generated: %(error)s", error=e)) from e
        self.write({
            "declaration_file": base64.b64encode(data),
            "declaration_filename": filename(self.tax_id, self.year),
            "state": "generated",
        })
        return True

    def action_draft(self):
        self.write({"state": "draft", "declaration_file": False, "line_ids": [fields.Command.clear()]})


class AlgharbIrDeclarationLine(models.Model):
    _name = "algharb.ir.declaration.line"
    _description = "Annual Salaries Declaration Line"
    _order = "last_name, first_name"

    declaration_id = fields.Many2one("algharb.ir.declaration", required=True, ondelete="cascade", index=True)
    currency_id = fields.Many2one(related="declaration_id.currency_id")
    employee_id = fields.Many2one("hr.employee", string="Employee", required=True)
    last_name = fields.Char()
    first_name = fields.Char()
    address = fields.Char()
    cin = fields.Char(string="CIN")
    cnss_number = fields.Char(string="CNSS Number")
    number = fields.Char(string="Employee Number")
    marital = fields.Selection(MARITAL, string="Marital Status", required=True, default="single")
    reductions = fields.Integer(string="Dependents")
    days = fields.Integer()
    payslip_count = fields.Integer(string="Payslips")
    base_salary = fields.Monetary(string="Base Salary")
    gross = fields.Monetary(string="Gross Pay", help="All pay, exempt allowances included.")
    exempt = fields.Monetary(string="Exempt Allowances")
    taxable_gross = fields.Monetary(string="Taxable Gross")
    frais_pro = fields.Monetary(string="Professional Expenses")
    social = fields.Monetary(string="CNSS and AMO", help="Employee CNSS, AMO and complementary health insurance.")
    retirement = fields.Monetary(string="Retirement Contributions", help="Employee CIMR or other pension contributions.")
    net_taxable = fields.Monetary(string="Net Taxable Income")
    ir = fields.Monetary(string="IR Withheld")
    rate_code = fields.Char(string="Expenses Rate", compute="_compute_rate_code")
    warning = fields.Char(compute="_compute_rate_code")

    @api.depends("taxable_gross", "cin", "cnss_number", "address", "declaration_id.year")
    def _compute_rate_code(self):
        for line in self:
            line.rate_code = rate_code(line.taxable_gross, line.declaration_id.year)
            missing = []
            if not (line.cin or line.cnss_number):
                missing.append(self.env._("CIN or CNSS number"))
            if not line.address:
                missing.append(self.env._("address"))
            line.warning = ", ".join(missing)
