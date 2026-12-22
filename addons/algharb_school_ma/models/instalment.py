from odoo import api, fields, models
from odoo.exceptions import UserError

from ..lib.instalments import periods
from ..lib.school import school_months

FREQUENCY_SELECTION = [("monthly", "Monthly"), ("quarterly", "Quarterly"), ("yearly", "Yearly")]
CHEQUE_STATES = [
    ("portfolio", "In the portfolio"), ("deposited", "Deposited"), ("bounced", "Bounced"),
    ("returned", "Given back"), ("cancelled", "Cancelled"),
]


class ResCompany(models.Model):
    _inherit = "res.company"

    algharb_school_plan_quarter_discount = fields.Float(
        string="Discount for Quarterly Payment (%)", default=0.0,
        help="Discount on the tuition of the families who pay each term in advance.")
    algharb_school_plan_year_discount = fields.Float(
        string="Discount for Yearly Payment (%)", default=0.0,
        help="Discount on the tuition of the families who pay the whole year in advance.")
    algharb_school_bounce_fee = fields.Monetary(
        string="Bounced Cheque Fee", currency_field="currency_id",
        help="Suggested when a family's cheque bounces: what the bank charged the school.")

    def _algharb_plan_discount(self, frequency):
        self.ensure_one()
        return {"quarterly": self.algharb_school_plan_quarter_discount,
                "yearly": self.algharb_school_plan_year_discount}.get(frequency, 0.0)


class AlgharbSchoolPayPlan(models.Model):
    """How a family pays the fees of a school year: each month (the default), each term or the whole year in
    advance, with the school's discount on the tuition."""
    _name = "algharb.school.pay.plan"
    _description = "Family Payment Plan"
    _order = "year_id desc, guardian_id"

    guardian_id = fields.Many2one("res.partner", string="Family", required=True, ondelete="cascade", index=True)
    year_id = fields.Many2one("algharb.school.year", string="School Year", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    frequency = fields.Selection(FREQUENCY_SELECTION, string="Payment", required=True, default="monthly")
    note = fields.Char(string="Agreement")

    _family_year_unique = models.Constraint("unique (guardian_id, year_id)", "One payment plan per family and year.")

    @api.model
    def _algharb_frequency(self, guardian, year):
        plan = self.search([("guardian_id", "=", guardian.id), ("year_id", "=", year.id)], limit=1)
        return plan.frequency if plan else "monthly"

    @api.model
    def _algharb_periods(self, year, frequency):
        return periods(school_months(year.date_start, year.date_end), frequency)


class AlgharbSchoolCheque(models.Model):
    """A cheque received from a family, post-dated or not: kept in the portfolio until the date written on it,
    then deposited at the bank (which records the payment) or given back; a bounced cheque cancels its payment."""
    _name = "algharb.school.cheque"
    _description = "Family Cheque"
    _order = "due_date, id"
    _rec_name = "number"

    guardian_id = fields.Many2one("res.partner", string="Family", required=True, ondelete="restrict", index=True)
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    currency_id = fields.Many2one(related="company_id.currency_id")
    bank = fields.Char(string="Bank", required=True)
    number = fields.Char(string="Cheque Number", required=True)
    drawer = fields.Char(string="Drawer", help="Holder of the account, when it is not the family.")
    amount = fields.Monetary(string="Amount", required=True)
    due_date = fields.Date(string="Date on the Cheque", required=True, index=True,
                           help="Deposited at the bank from this date on, as agreed with the family.")
    received_on = fields.Date(string="Received On", default=fields.Date.context_today)
    note = fields.Char(string="Note")
    state = fields.Selection(CHEQUE_STATES, string="Status", default="portfolio", required=True, index=True)
    deposit_id = fields.Many2one("algharb.school.cheque.deposit", string="Deposit Slip", ondelete="restrict", index=True)
    payment_ids = fields.Many2many("account.payment", string="Payments", copy=False)
    recorded_by = fields.Many2one("res.users", string="Recorded By", default=lambda self: self.env.user)
    bounced_on = fields.Date(string="Bounced On")
    bounce_reason = fields.Char(string="Reason Given by the Bank")
    fee_move_id = fields.Many2one("account.move", string="Fee Invoice", ondelete="set null")
    replaces_id = fields.Many2one("algharb.school.cheque", string="Replaces", ondelete="set null", index=True)
    replaced_by_ids = fields.One2many("algharb.school.cheque", "replaces_id", string="Replaced By")
    settled_on = fields.Date(string="Settled On", help="When the family made up for the bounced cheque.")
    settled_note = fields.Char(string="How It Was Settled")

    @api.constrains("amount")
    def _check_amount(self):
        for cheque in self:
            if cheque.amount <= 0:
                raise UserError(self.env._("A cheque's amount must be positive."))

    @api.constrains("bank", "number", "company_id", "state")
    def _check_unique(self):
        for cheque in self.filtered(lambda c: c.state != "cancelled"):
            if self.search_count([("id", "!=", cheque.id), ("company_id", "=", cheque.company_id.id),
                                  ("bank", "=ilike", cheque.bank), ("number", "=", cheque.number),
                                  ("state", "!=", "cancelled")]):
                raise UserError(self.env._("Cheque %(number)s of %(bank)s is already recorded.",
                                           number=cheque.number, bank=cheque.bank))

    def _algharb_open_bounce(self):
        """Bounced and not made up for yet."""
        return self.filtered(lambda c: c.state == "bounced" and not c.settled_on
                             and not c.replaced_by_ids.filtered(lambda r: r.state in ("portfolio", "deposited")))

    # ------------------------------------------------------------------ actions

    def _algharb_deposit(self, journal, date):
        """Hands the cheques to the bank on one deposit slip; each one records the family's payment."""
        if not self:
            raise UserError(self.env._("Choose the cheques to deposit."))
        if self.filtered(lambda c: c.state != "portfolio"):
            raise UserError(self.env._("Only cheques still in the portfolio can be deposited."))
        early = self.filtered(lambda c: c.due_date > date)
        if early:
            raise UserError(self.env._("Cheque %(number)s is dated %(date)s: it is deposited from that day on.",
                                       number=early[0].number, date=early[0].due_date))
        deposit = self.env["algharb.school.cheque.deposit"].create({
            "company_id": self.env.company.id, "date": date, "journal_id": journal.id})
        Student = self.env["algharb.student"]
        for cheque in self.sorted(lambda c: (c.due_date, c.id)):
            lang = cheque.guardian_id.lang or self.env.lang
            label = self.with_context(lang=lang).env._("Cheque %(bank)s no. %(number)s", bank=cheque.bank,
                                                       number=cheque.number)
            payments = cheque._algharb_collect(journal, date, label)
            cheque.write({"state": "deposited", "deposit_id": deposit.id, "payment_ids": [(6, 0, payments.ids)]})
        return deposit

    def _algharb_collect(self, journal, date, label):
        """The family's payment recorded when the cheque is deposited (oldest invoices first)."""
        self.ensure_one()
        return self.env["algharb.student"]._algharb_receive(self.guardian_id, self.amount, journal, date, label)

    def _algharb_bounce(self, date, reason="", fee=0.0):
        """The bank returned the cheque unpaid: its payments are cancelled (the invoices are due again) and the
        bank's fee, if any, is billed to the family."""
        self.ensure_one()
        if self.state != "deposited":
            raise UserError(self.env._("Only a deposited cheque can bounce."))
        payments = self.payment_ids.filtered(lambda p: p.state not in ("draft", "canceled"))
        payments.action_draft()
        payments.action_cancel()
        vals = {"state": "bounced", "bounced_on": date, "bounce_reason": (reason or "").strip()[:200]}
        if fee and fee > 0:
            guardian = self.guardian_id
            Move = self.env["account.move"].with_context(lang=guardian.lang or self.env.lang)
            move = Move.create({
                "move_type": "out_invoice", "partner_id": guardian.id, "company_id": self.company_id.id,
                "invoice_date": date, "invoice_date_due": date,
                "invoice_origin": Move.env._("Bounced cheque %s", self.number),
                "invoice_line_ids": [(0, 0, {
                    "name": Move.env._("Bank fee for the bounced cheque %(bank)s no. %(number)s",
                                       bank=self.bank, number=self.number),
                    "quantity": 1, "price_unit": fee, "tax_ids": [(5, 0, 0)],
                    **self.company_id._algharb_income_vals("other")})],
            })
            move.action_post()
            vals["fee_move_id"] = move.id
        self.write(vals)
        self._algharb_notify_bounce()
        return True

    def _algharb_notify_bounce(self):
        """Hook: the parents' portal tells the family."""
        return True


class AlgharbSchoolChequeDeposit(models.Model):
    """A bank deposit slip (bordereau de remise de chèques)."""
    _name = "algharb.school.cheque.deposit"
    _description = "Cheque Deposit Slip"
    _order = "date desc, id desc"

    name = fields.Char(string="Reference", required=True, copy=False, readonly=True,
                       default=lambda self: self.env["ir.sequence"].next_by_code("algharb.school.cheque.deposit") or "/")
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    currency_id = fields.Many2one(related="company_id.currency_id")
    date = fields.Date(string="Date", required=True, default=fields.Date.context_today)
    journal_id = fields.Many2one("account.journal", string="Bank", required=True, ondelete="restrict")
    cheque_ids = fields.One2many("algharb.school.cheque", "deposit_id", string="Cheques")
    total = fields.Monetary(string="Total", compute="_compute_total", store=True)
    count = fields.Integer(string="Cheques", compute="_compute_total", store=True)
    deposited_by = fields.Many2one("res.users", string="Deposited By", default=lambda self: self.env.user)

    @api.depends("cheque_ids.amount")
    def _compute_total(self):
        for deposit in self:
            deposit.total = sum(deposit.cheque_ids.mapped("amount"))
            deposit.count = len(deposit.cheque_ids)

