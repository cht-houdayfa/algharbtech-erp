from datetime import date, timedelta
from decimal import Decimal

from odoo import api, fields, models
from odoo.exceptions import UserError
from odoo.tools import float_compare

from ..lib.payment_delays import filing_deadline, legal_due_date, quarter_dates, situation

# Companies whose turnover (excluding VAT) is above this amount must file every quarter.
DECLARATION_THRESHOLD = 2_000_000
SALES_PREFIXES = ("711", "712")  # Ventes de marchandises / de biens et services produits


class AlgharbPaymentDelay(models.Model):
    _name = "algharb.payment.delay"
    _description = "Moroccan Payment Delays Declaration"
    _inherit = ["mail.thread"]
    _order = "year desc, quarter desc"

    name = fields.Char(compute="_compute_name")  # not stored: shown in the reader's language
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company)
    currency_id = fields.Many2one(related="company_id.currency_id")
    year = fields.Integer(required=True, default=lambda self: fields.Date.context_today(self).year)
    quarter = fields.Selection([("1", "Q1"), ("2", "Q2"), ("3", "Q3"), ("4", "Q4")], required=True, default="1")
    date_from = fields.Date(compute="_compute_dates", store=True)
    date_to = fields.Date(compute="_compute_dates", store=True)
    deadline = fields.Date(string="Filing Deadline", compute="_compute_dates", store=True)
    state = fields.Selection(
        [("draft", "Draft"), ("computed", "Computed"), ("filed", "Filed")],
        default="draft", required=True, tracking=True,
    )
    filed_date = fields.Date(tracking=True, copy=False)
    policy_rate = fields.Float(string="Policy Rate (%)", digits=(5, 2), readonly=True)
    turnover_previous = fields.Monetary(
        string="Previous Year Turnover (excl. VAT)", readonly=True,
        help="Sales of goods and services (accounts 711 and 712) of the previous fiscal year.",
    )
    declaration_required = fields.Boolean(
        readonly=True, help="Required when the previous year's turnover is above 2,000,000 MAD.",
    )
    line_ids = fields.One2many("algharb.payment.delay.line", "declaration_id", string="Bills Paid Late or Unpaid")
    line_count = fields.Integer(compute="_compute_totals", store=True)
    total_amount = fields.Monetary(string="Bills Total (incl. VAT)", compute="_compute_totals", store=True)
    total_paid_late = fields.Monetary(string="Paid Late This Quarter", compute="_compute_totals", store=True)
    total_unpaid = fields.Monetary(string="Unpaid at Quarter End", compute="_compute_totals", store=True)
    total_fine = fields.Monetary(string="Fine to Pay", compute="_compute_totals", store=True)

    _quarter_uniq = models.Constraint(
        "UNIQUE(company_id, year, quarter)", "A payment delays declaration already exists for this quarter.",
    )

    @api.depends("year", "quarter")
    def _compute_name(self):
        for rec in self:
            rec.name = self.env._("Payment Delays Q%(quarter)s %(year)s", quarter=rec.quarter, year=rec.year)

    @api.depends("year", "quarter")
    def _compute_dates(self):
        for rec in self:
            if rec.year and rec.quarter:
                rec.date_from, rec.date_to = quarter_dates(rec.year, int(rec.quarter))
                rec.deadline = filing_deadline(rec.date_to)
            else:
                rec.date_from = rec.date_to = rec.deadline = False

    @api.depends("line_ids.amount_total", "line_ids.paid_late", "line_ids.unpaid", "line_ids.fine")
    def _compute_totals(self):
        for rec in self:
            lines = rec.line_ids
            rec.line_count = len(lines)
            rec.total_amount = sum(lines.mapped("amount_total"))
            rec.total_paid_late = sum(lines.mapped("paid_late"))
            rec.total_unpaid = sum(lines.mapped("unpaid"))
            rec.total_fine = sum(lines.mapped("fine"))

    # ------------------------------------------------------------------ helpers
    def _turnover_previous(self):
        company = self.company_id
        fy = company.compute_fiscalyear_dates(self.date_from)
        previous = company.compute_fiscalyear_dates(fy["date_from"] - timedelta(days=1))
        Line = self.env["account.move.line"].with_company(company)
        domain = [
            ("company_id", "child_of", company.id), ("parent_state", "=", "posted"),
            ("date", ">=", previous["date_from"]), ("date", "<=", previous["date_to"]),
            "|", ("account_id.code", "=like", SALES_PREFIXES[0] + "%"), ("account_id.code", "=like", SALES_PREFIXES[1] + "%"),
        ]
        return -sum(balance for (balance,) in Line._read_group(domain, [], ["balance:sum"]) if balance)

    def _bills(self):
        """Vendor bills that may be overdue at the quarter end: still open now, or settled since the quarter began."""
        return self.env["account.move"].search([
            ("company_id", "child_of", self.company_id.id), ("move_type", "=", "in_invoice"), ("state", "=", "posted"),
            ("invoice_date", "<=", self.date_to),
            "|", ("amount_residual", "!=", 0), ("line_ids.matched_debit_ids.max_date", ">=", self.date_from),
        ], order="invoice_date, id")

    @staticmethod
    def _settlements(bill):
        payable = bill.line_ids.filtered(lambda l: l.account_id.account_type == "liability_payable")
        return [(p.max_date, Decimal(str(p.amount))) for p in payable.matched_debit_ids]

    @staticmethod
    def _due_date(bill):
        agreed = bill.invoice_date_due if bill.invoice_payment_term_id else None
        return legal_due_date(bill.invoice_date, agreed)

    def _previous_fines(self, bill):
        lines = self.env["algharb.payment.delay.line"].search([
            ("move_id", "=", bill.id), ("declaration_id.state", "=", "filed"),
            ("declaration_id.date_to", "<", self.date_to), ("declaration_id.company_id", "=", self.company_id.id),
        ])
        return sum(lines.mapped("fine"))

    # ------------------------------------------------------------------ actions
    def action_compute(self):
        for rec in self:
            if rec.state == "filed":
                raise UserError(self.env._("This declaration is filed. Reopen it before computing it again."))
            rate = rec.company_id.algharb_policy_rate
            commands = [fields.Command.clear()]
            for bill in rec._bills():
                s = situation(
                    bill.invoice_date, rec._due_date(bill), abs(bill.amount_total_signed), rec._settlements(bill),
                    rec.date_from, rec.date_to, Decimal(str(rate)) / 100,
                )
                if not s.in_scope:
                    continue
                previous = rec._previous_fines(bill)
                partner = bill.commercial_partner_id
                fine = 0.0 if bill.algharb_payment_disputed else max(float(s.fine_total) - previous, 0.0)
                commands.append(fields.Command.create({
                    "move_id": bill.id, "partner_id": partner.id, "partner_ice": partner.ma_ice or "",
                    "partner_if": partner.ma_if or "", "reference": bill.ref or bill.name,
                    "invoice_date": bill.invoice_date, "due_date": s.due_date,
                    "amount_total": float(s.amount_total), "paid_in_term": float(s.paid_in_term),
                    "paid_late": float(s.paid_late), "unpaid": float(s.unpaid), "months_late": s.months_late,
                    "fine_total": float(s.fine_total), "fine_previous": previous, "fine": fine,
                    "disputed": bill.algharb_payment_disputed,
                }))
            turnover = rec._turnover_previous()
            rec.write({
                "line_ids": commands, "policy_rate": rate, "turnover_previous": turnover,
                "declaration_required": float_compare(turnover, DECLARATION_THRESHOLD, precision_digits=2) > 0,
                "state": "computed",
            })
        return True

    def action_file(self, filed_date=None):
        for rec in self:
            if rec.state != "computed":
                raise UserError(self.env._("Compute the declaration before marking it as filed."))
            rec.write({"state": "filed", "filed_date": filed_date or fields.Date.context_today(self)})
        return True

    def action_reopen(self):
        for rec in self:
            later = self.search([("company_id", "=", rec.company_id.id), ("state", "=", "filed"), ("date_to", ">", rec.date_to)], limit=1)
            if later:
                raise UserError(self.env._("A later declaration is filed: its fines depend on this one. Reopen it first."))
        self.write({"state": "computed", "filed_date": False})
        return True


class AlgharbPaymentDelayLine(models.Model):
    _name = "algharb.payment.delay.line"
    _description = "Payment Delays Declaration Line"
    _order = "due_date, id"

    declaration_id = fields.Many2one("algharb.payment.delay", required=True, ondelete="cascade", index=True)
    currency_id = fields.Many2one(related="declaration_id.currency_id")
    move_id = fields.Many2one("account.move", string="Bill", required=True, ondelete="cascade", index=True)
    partner_id = fields.Many2one("res.partner", string="Supplier")
    partner_ice = fields.Char(string="Supplier ICE")
    partner_if = fields.Char(string="Supplier IF")
    reference = fields.Char(string="Bill Number")
    invoice_date = fields.Date(string="Bill Date")
    due_date = fields.Date(string="Legal Due Date")
    amount_total = fields.Monetary(string="Amount (incl. VAT)")
    paid_in_term = fields.Monetary(string="Paid on Time")
    paid_late = fields.Monetary(string="Paid Late This Quarter")
    unpaid = fields.Monetary(string="Unpaid at Quarter End")
    months_late = fields.Integer(string="Months Late")
    fine_total = fields.Monetary(string="Fine Accrued")
    fine_previous = fields.Monetary(string="Fine Already Declared")
    fine = fields.Monetary(string="Fine to Pay")
    disputed = fields.Boolean()
