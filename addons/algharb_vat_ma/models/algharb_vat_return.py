import base64
from collections import defaultdict
from decimal import Decimal

from odoo import api, fields, models
from odoo.exceptions import UserError, ValidationError

from ..lib.simpl_tva import Deduction, SimplTvaError, period_bounds, releve_xml, vat_balance, zip_file

SALE_TYPES = ("out_invoice", "out_refund")
PURCHASE_TYPES = ("in_invoice", "in_refund")
_MODE_KEYWORDS = (
    ("check", ("check", "chèque", "cheque")),
    ("bill", ("effet", "lcn", "traite", "lettre de change")),
    ("direct_debit", ("prélèvement", "prelevement", "direct debit", "sepa_dd")),
)


def _payment_mode(counterpart_move):
    """SIMPL-TVA payment mode of the entry that paid an invoice."""
    if counterpart_move.move_type in SALE_TYPES + PURCHASE_TYPES:
        return "compensation"
    if counterpart_move.journal_id.type == "cash":
        return "cash"
    method = counterpart_move.origin_payment_id.payment_method_line_id
    label = " ".join(filter(None, [method.name, method.code])).lower()
    for mode, words in _MODE_KEYWORDS:
        if any(w in label for w in words):
            return mode
    return "transfer" if counterpart_move.journal_id.type == "bank" else "other"


class AlgharbVatReturn(models.Model):
    _name = "algharb.vat.return"
    _description = "Moroccan VAT Return"
    _inherit = ["mail.thread"]
    _order = "date_from desc"

    name = fields.Char(compute="_compute_name", store=True)
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company)
    currency_id = fields.Many2one(related="company_id.currency_id")
    periodicity = fields.Selection(
        [("monthly", "Monthly"), ("quarterly", "Quarterly")], required=True,
        default=lambda self: self.env.company.ma_vat_periodicity,
    )
    regime = fields.Selection(
        [("cash", "Cash basis (encaissement)"), ("accrual", "Invoice basis (débit)")], required=True,
        default=lambda self: self.env.company.ma_vat_regime,
    )
    year = fields.Integer(required=True, default=lambda self: fields.Date.context_today(self).year)
    period = fields.Integer(
        required=True, help="Month (1-12) or quarter (1-4).",
        default=lambda self: fields.Date.context_today(self).month,
    )
    date_from = fields.Date(compute="_compute_dates", store=True)
    date_to = fields.Date(compute="_compute_dates", store=True)
    state = fields.Selection(
        [("draft", "Draft"), ("computed", "Computed"), ("done", "Filed")],
        default="draft", required=True, tracking=True,
    )
    prorata = fields.Integer(default=lambda self: self.env.company.ma_vat_prorata, required=True)

    collected_line_ids = fields.One2many("algharb.vat.return.collected", "return_id", string="VAT Collected")
    deduction_line_ids = fields.One2many("algharb.vat.return.deduction", "return_id", string="Deductions")

    collected_tax = fields.Monetary(string="VAT Collected", compute="_compute_totals", store=True)
    deductible_tax = fields.Monetary(string="Deductible VAT", compute="_compute_totals", store=True)
    previous_credit = fields.Monetary(string="Previous Credit", tracking=True)
    vat_due = fields.Monetary(string="VAT Payable", compute="_compute_totals", store=True)
    credit = fields.Monetary(string="Credit Carried Forward", compute="_compute_totals", store=True)

    edi_file = fields.Binary(string="Deductions Statement (EDI)", attachment=True, readonly=True)
    edi_filename = fields.Char(readonly=True)

    _period_uniq = models.Constraint(
        "UNIQUE(company_id, year, periodicity, period)",
        "A VAT return already exists for this period.",
    )

    @api.depends("year", "period", "periodicity")
    def _compute_dates(self):
        for ret in self:
            try:
                ret.date_from, ret.date_to = period_bounds(ret.year, ret.period, ret.periodicity == "quarterly")
            except SimplTvaError:
                ret.date_from = ret.date_to = False

    @api.depends("year", "period", "periodicity")
    def _compute_name(self):
        for ret in self:
            prefix = "T" if ret.periodicity == "quarterly" else ""
            ret.name = f"TVA {ret.year}-{prefix}{ret.period:02d}" if ret.year and ret.period else "TVA"

    @api.depends("collected_line_ids.tax", "deduction_line_ids.tax", "prorata", "previous_credit")
    def _compute_totals(self):
        for ret in self:
            ret.collected_tax = sum(ret.collected_line_ids.mapped("tax"))
            ret.deductible_tax = sum(ret.deduction_line_ids.mapped("tax"))
            due, credit = vat_balance(ret.collected_tax, ret.deductible_tax, ret.prorata, ret.previous_credit)
            ret.vat_due, ret.credit = float(due), float(credit)

    @api.constrains("period", "periodicity", "prorata")
    def _check_period(self):
        for ret in self:
            if not ret.date_from:
                raise ValidationError(self.env._("The period must be a month (1-12) or a quarter (1-4)."))
            if not 0 <= ret.prorata <= 100:
                raise ValidationError(self.env._("The prorata must be between 0 and 100."))

    @api.model_create_multi
    def create(self, vals_list):
        records = super().create(vals_list)
        for ret in records:
            if not ret.previous_credit:
                last = self.search([
                    ("company_id", "=", ret.company_id.id), ("state", "=", "done"),
                    ("date_to", "<", ret.date_from),
                ], order="date_to desc", limit=1)
                ret.previous_credit = last.credit
        return records

    # ------------------------------------------------------------------ data
    @api.model
    def _tax_split(self, move):
        """{tax: (base, tax_amount)} of a posted invoice, in company currency, signed."""
        sign = -1 if move.move_type in SALE_TYPES else 1
        result = defaultdict(lambda: [0.0, 0.0])
        for line in move.line_ids:
            if line.tax_line_id and line.tax_line_id.amount_type == "percent":
                result[line.tax_line_id][1] += sign * line.balance
            for tax in line.tax_ids.filtered(lambda t: t.amount_type == "percent"):
                result[tax][0] += sign * line.balance
        return result

    def _payments_in_period(self, moves):
        """Yield (move, share paid, payment date, paying entry) for partials in the period."""
        self.ensure_one()
        for move in moves:
            total = abs(move.amount_total_signed)
            if not total:
                continue
            lines = move.line_ids.filtered(
                lambda l: l.account_id.account_type in ("asset_receivable", "liability_payable")
            )
            for partial in lines.matched_debit_ids | lines.matched_credit_ids:
                counterpart = partial.credit_move_id if partial.debit_move_id in lines else partial.debit_move_id
                # The payment's own date: the bill's accounting date may be later (end of month).
                paid_on = max(counterpart.date, move.invoice_date or counterpart.date)
                if not self.date_from <= paid_on <= self.date_to:
                    continue
                yield move, partial.amount / total, paid_on, counterpart.move_id

    def _posted(self, move_types, extra_domain=()):
        return self.env["account.move"].search([
            ("company_id", "=", self.company_id.id), ("state", "=", "posted"),
            ("move_type", "in", move_types), *extra_domain,
        ])

    def action_compute(self):
        for ret in self:
            # VAT collected, by rate.
            by_rate = defaultdict(lambda: [0.0, 0.0])
            if ret.regime == "accrual":
                sales = ret._posted(SALE_TYPES, [("invoice_date", ">=", ret.date_from),
                                                 ("invoice_date", "<=", ret.date_to)])
                parts = ((m, 1.0) for m in sales)
            else:
                sales = ret._posted(SALE_TYPES, [("invoice_date", "<=", ret.date_to)])
                parts = ((m, share) for m, share, _date, _pay in ret._payments_in_period(sales))
            for move, share in parts:
                for tax, (base, amount) in self._tax_split(move).items():
                    by_rate[tax.amount][0] += base * share
                    by_rate[tax.amount][1] += amount * share

            # Deductible VAT: purchase invoices paid during the period (CGI art. 101).
            deductions = []
            bills = ret._posted(PURCHASE_TYPES, [("invoice_date", "<=", ret.date_to)])
            for move, share, pay_date, paying in ret._payments_in_period(bills):
                description = (move.invoice_line_ids[:1].name or move.ref or move.name or "")[:250]
                for tax, (base, amount) in self._tax_split(move).items():
                    deductions.append(fields.Command.create({
                        "move_id": move.id,
                        "partner_id": move.commercial_partner_id.id,
                        "number": move.ref or move.name,
                        "description": description,
                        "rate": tax.amount,
                        "base": round(base * share, 2),
                        "tax": round(amount * share, 2),
                        "payment_mode": _payment_mode(paying),
                        "payment_date": pay_date,
                        "invoice_date": move.invoice_date,
                    }))

            ret.write({
                "collected_line_ids": [fields.Command.clear()] + [
                    fields.Command.create({"rate": rate, "base": round(b, 2), "tax": round(t, 2)})
                    for rate, (b, t) in sorted(by_rate.items(), reverse=True)
                ],
                "deduction_line_ids": [fields.Command.clear()] + deductions,
                "state": "computed",
                "edi_file": False,
                "edi_filename": False,
            })

    def action_export_edi(self):
        for ret in self:
            missing = ret.deduction_line_ids.filtered(lambda l: not l.partner_id.ma_if and not l.partner_id.ma_ice)
            if missing:
                raise UserError(self.env._(
                    "Enter the IF or ICE of these suppliers: %(names)s",
                    names=", ".join(sorted(set(missing.partner_id.mapped("name")))),
                ))
            rows = [
                Deduction(
                    number=l.number or "", description=l.description or "", untaxed=Decimal(str(l.base)),
                    tax=Decimal(str(l.tax)), rate=Decimal(str(l.rate)), supplier_if=l.partner_id.ma_if or "",
                    supplier_name=l.partner_id.name, supplier_ice=l.partner_id.ma_ice or "",
                    payment_mode=l.payment_mode, payment_date=l.payment_date, invoice_date=l.invoice_date,
                    prorata=ret.prorata,
                )
                for l in ret.deduction_line_ids
            ]
            try:
                xml = releve_xml(ret.company_id.partner_id.ma_if or ret.company_id.vat or "",
                                 ret.year, ret.period, ret.regime, rows)
            except SimplTvaError as e:
                raise UserError(str(e)) from e
            stem = f"releve_deductions_{ret.year}_{ret.period:02d}"
            ret.write({
                "edi_file": base64.b64encode(zip_file(f"{stem}.xml", xml)),
                "edi_filename": f"{stem}.zip",
            })

    def action_done(self):
        self.write({"state": "done"})

    def action_draft(self):
        self.write({"state": "draft"})

    def write(self, vals):
        if set(vals) - {"state", "message_main_attachment_id"} and any(r.state == "done" for r in self):
            raise UserError(self.env._("A filed VAT return cannot be modified. Reset it to draft first."))
        return super().write(vals)

    def unlink(self):
        if any(r.state == "done" for r in self):
            raise UserError(self.env._("A filed VAT return cannot be deleted."))
        return super().unlink()


class AlgharbVatReturnCollected(models.Model):
    _name = "algharb.vat.return.collected"
    _description = "VAT Collected by Rate"
    _order = "rate desc"

    return_id = fields.Many2one("algharb.vat.return", required=True, ondelete="cascade", index=True)
    currency_id = fields.Many2one(related="return_id.currency_id")
    rate = fields.Float(string="Rate (%)")
    base = fields.Monetary(string="Taxable Base")
    tax = fields.Monetary(string="VAT")


class AlgharbVatReturnDeduction(models.Model):
    _name = "algharb.vat.return.deduction"
    _description = "VAT Deduction (paid purchase invoice)"
    _order = "payment_date, id"

    return_id = fields.Many2one("algharb.vat.return", required=True, ondelete="cascade", index=True)
    currency_id = fields.Many2one(related="return_id.currency_id")
    move_id = fields.Many2one("account.move", string="Bill")
    partner_id = fields.Many2one("res.partner", string="Supplier")
    supplier_if = fields.Char(related="partner_id.ma_if", string="Supplier IF")
    supplier_ice = fields.Char(related="partner_id.ma_ice", string="Supplier ICE")
    number = fields.Char(string="Invoice Number")
    description = fields.Char()
    rate = fields.Float(string="Rate (%)")
    base = fields.Monetary(string="Untaxed Amount")
    tax = fields.Monetary(string="VAT")
    payment_mode = fields.Selection([
        ("cash", "Cash"), ("check", "Check"), ("direct_debit", "Direct Debit"), ("transfer", "Transfer"),
        ("bill", "Bill of Exchange"), ("compensation", "Compensation"), ("other", "Other"),
    ], required=True, default="transfer")
    payment_date = fields.Date()
    invoice_date = fields.Date()
