import base64
from datetime import date

from odoo import api, fields, models
from odoo.exceptions import UserError

from ..lib.cnss_ebds import EbdsError, Line, alpha, build_declaration, parse_preetabli


def _digits(value):
    return "".join(c for c in (value or "") if c.isdigit())


class AlgharbCnssDeclaration(models.Model):
    _name = "algharb.cnss.declaration"
    _description = "CNSS Monthly Declaration (Damancom)"
    _inherit = ["mail.thread"]
    _order = "date_from desc"

    name = fields.Char(compute="_compute_name", store=True)
    company_id = fields.Many2one(
        "res.company", string="Company", required=True, default=lambda self: self.env.company,
    )
    currency_id = fields.Many2one(related="company_id.currency_id")
    preetabli_file = fields.Binary(
        string="Pre-established File", attachment=True, required=True,
        help="The AFFEBDS file downloaded from Damancom for this month.",
    )
    preetabli_filename = fields.Char()
    affiliate = fields.Char(string="Affiliation Number", readonly=True)
    period = fields.Char(readonly=True, help="YYYYMM, as written in the pre-established file.")
    date_from = fields.Date(string="Month", readonly=True)
    state = fields.Selection(
        [("draft", "Draft"), ("loaded", "Loaded"), ("generated", "File Generated")],
        default="draft", required=True, tracking=True,
    )
    line_ids = fields.One2many("algharb.cnss.declaration.line", "declaration_id", string="Lines")
    declaration_file = fields.Binary(string="Declaration File", attachment=True, readonly=True)
    declaration_filename = fields.Char(readonly=True)

    employee_count = fields.Integer(string="Employees", compute="_compute_totals")
    total_days = fields.Integer(string="Days", compute="_compute_totals")
    total_gross = fields.Monetary(string="Real Salaries", compute="_compute_totals")
    total_capped = fields.Monetary(string="Capped Salaries", compute="_compute_totals")
    warning_count = fields.Integer(string="Warnings", compute="_compute_totals")

    @api.depends("date_from", "affiliate")
    def _compute_name(self):
        for decl in self:
            month = decl.date_from.strftime("%m/%Y") if decl.date_from else ""
            decl.name = " - ".join(filter(None, ["CNSS", decl.affiliate, month]))

    @api.depends("line_ids.days", "line_ids.gross", "line_ids.capped", "line_ids.warning")
    def _compute_totals(self):
        for decl in self:
            lines = decl.line_ids
            decl.employee_count = len(lines)
            decl.total_days = sum(lines.mapped("days"))
            decl.total_gross = sum(lines.mapped("gross"))
            decl.total_capped = sum(lines.mapped("capped"))
            decl.warning_count = len(lines.filtered("warning"))

    def _preetabli(self):
        self.ensure_one()
        try:
            return parse_preetabli(base64.b64decode(self.preetabli_file or b""))
        except (EbdsError, ValueError, UnicodeDecodeError) as e:
            raise UserError(self.env._("The pre-established file cannot be read: %(error)s", error=e)) from e

    def action_load(self):
        """Read the CNSS file and match its employees with this month's payslips."""
        for decl in self:
            pre = decl._preetabli()
            year, month = int(pre.period[:4]), int(pre.period[4:6])
            date_from = date(year, month, 1)
            slips = self.env["algharb.payslip"].search([
                ("company_id", "=", decl.company_id.id), ("date_from", "=", date_from),
            ])
            if any(s.state != "done" for s in slips):
                raise UserError(self.env._("Validate all the payslips of %(month)s before the declaration.",
                                           month=date_from.strftime("%m/%Y")))
            by_number = {_digits(s.employee_id.ssnid): s for s in slips if _digits(s.employee_id.ssnid)}

            commands = [fields.Command.clear()]
            listed = set()
            for seq, insured in enumerate(pre.a02):
                listed.add(insured.number)
                slip = by_number.get(insured.number)
                commands.append(fields.Command.create({
                    "sequence": seq,
                    "kind": "existing",
                    "cnss_number": insured.number,
                    "cnss_name": insured.name,
                    "payslip_id": slip.id if slip else False,
                    "employee_id": slip.employee_id.id if slip else False,
                    "days": slip.cnss_days if slip else 0,
                    "gross": slip.cnss_base if slip else 0,
                }))
            for seq, slip in enumerate(slips.filtered(lambda s: _digits(s.employee_id.ssnid) not in listed), 10000):
                employee = slip.employee_id
                commands.append(fields.Command.create({
                    "sequence": seq,
                    "kind": "entrant",
                    "cnss_number": _digits(employee.ssnid),
                    "cnss_name": alpha(employee.ma_cnss_name or employee.name, 60).strip(),
                    "cin": employee.identification_id,
                    "payslip_id": slip.id,
                    "employee_id": employee.id,
                    "days": slip.cnss_days,
                    "gross": slip.cnss_base,
                }))
            decl.write({
                "affiliate": pre.affiliate,
                "period": pre.period,
                "date_from": date_from,
                "line_ids": commands,
                "state": "loaded",
                "declaration_file": False,
                "declaration_filename": False,
            })

    def action_generate(self):
        for decl in self:
            blocking = decl.line_ids.filtered(lambda l: l.kind == "entrant" and not l.cnss_name)
            if blocking:
                raise UserError(self.env._(
                    "Enter the name in Latin letters (field \"Name for CNSS\") for: %(names)s",
                    names=", ".join(blocking.employee_id.mapped("name")),
                ))
            pre = decl._preetabli()
            existing = {
                l.cnss_number: Line(l.cnss_number, l.days, l.gross)
                for l in decl.line_ids if l.kind == "existing"
            }
            entrants = [
                Line(l.cnss_number or "", l.days, l.gross, l.cnss_name, l.cin or "")
                for l in decl.line_ids if l.kind == "entrant"
            ]
            try:
                result = build_declaration(pre, existing, entrants)
            except EbdsError as e:
                raise UserError(str(e)) from e
            decl.write({
                "declaration_file": base64.b64encode(result.content),
                "declaration_filename": result.filename,
                "state": "generated",
            })

    def action_draft(self):
        self.write({"state": "draft", "line_ids": [fields.Command.clear()],
                    "declaration_file": False, "declaration_filename": False})


class AlgharbCnssDeclarationLine(models.Model):
    _name = "algharb.cnss.declaration.line"
    _description = "CNSS Declaration Line"
    _order = "sequence, id"

    declaration_id = fields.Many2one("algharb.cnss.declaration", required=True, ondelete="cascade", index=True)
    currency_id = fields.Many2one(related="declaration_id.currency_id")
    sequence = fields.Integer()
    kind = fields.Selection(
        [("existing", "Listed by the CNSS"), ("entrant", "New Employee")], required=True,
    )
    employee_id = fields.Many2one("hr.employee", string="Employee")
    payslip_id = fields.Many2one("algharb.payslip", string="Payslip")
    cnss_number = fields.Char(string="CNSS Number")
    cnss_name = fields.Char(string="Name at the CNSS")
    cin = fields.Char(string="CIN")
    days = fields.Integer(string="Days")
    gross = fields.Monetary(string="Real Salary")
    capped = fields.Monetary(string="Capped Salary", compute="_compute_capped")
    warning = fields.Char(compute="_compute_warning")

    @api.depends("gross")
    def _compute_capped(self):
        for line in self:
            line.capped = min(line.gross, 6000.0)

    @api.depends("kind", "payslip_id", "cnss_name", "cnss_number")
    def _compute_warning(self):
        for line in self:
            if line.kind == "existing" and not line.payslip_id:
                line.warning = self.env._("No payslip this month: declared with 0 days")
            elif line.kind == "entrant" and not line.cnss_name:
                line.warning = self.env._("Name in Latin letters missing")
            elif line.kind == "entrant" and not line.cnss_number:
                line.warning = self.env._("No CNSS number yet")
            else:
                line.warning = False
