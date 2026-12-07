from collections import defaultdict
from datetime import timedelta

from odoo import api, fields, models
from odoo.exceptions import UserError

from odoo.addons.algharb_financial_ma.lib.statements import income_statement

from ..lib.corporate_tax import cm_base, css_rate, instalments, is_rate, liquidate

# PCGM accounts of the closing entry.
ACCOUNT_IS = "6701"  # Impôts sur les bénéfices (IS and solidarity contribution)
ACCOUNT_CM = "6705"  # Imposition minimale annuelle des sociétés
ACCOUNT_STATE = "4453"  # État - impôts sur les résultats
ACCOUNT_INSTALMENTS = "3453"  # Acomptes sur impôts sur les résultats


class AlgharbCorporateTax(models.Model):
    _name = "algharb.corporate.tax"
    _description = "Moroccan Corporate Income Tax Return"
    _inherit = ["mail.thread"]
    _order = "date_to desc"

    name = fields.Char(compute="_compute_name")  # not stored: shown in the reader's language
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company)
    currency_id = fields.Many2one(related="company_id.currency_id")
    date_to = fields.Date(
        string="Closing Date", required=True, tracking=True,
        default=lambda self: self.env.company.compute_fiscalyear_dates(fields.Date.context_today(self))["date_to"],
    )
    date_from = fields.Date(string="Fiscal Year Start", compute="_compute_date_from", store=True)
    state = fields.Selection(
        [("draft", "Draft"), ("computed", "Computed"), ("posted", "Posted")],
        default="draft", required=True, tracking=True,
    )
    category = fields.Selection(
        [("standard", "Standard rates (20% / 35%)"),
         ("financial", "Credit institutions and insurance (40%)")],
        string="IS Rate", default="standard", required=True,
    )
    cm_reduced = fields.Boolean(
        string="Reduced Minimum Contribution (0.15%)",
        help="Sales of petroleum products, gas, butter, oil, sugar, flour, water, electricity and medicines.",
    )
    cm_exempt = fields.Boolean(
        string="Minimum Contribution Exempt",
        help="No minimum contribution during the first 36 months of activity.",
    )

    accounting_result = fields.Monetary(string="Accounting Result Before Tax", readonly=True)
    adjustment_ids = fields.One2many("algharb.corporate.tax.adjustment", "tax_id", string="Tax Adjustments")
    reintegrations = fields.Monetary(compute="_compute_adjustments", store=True)
    deductions = fields.Monetary(compute="_compute_adjustments", store=True)
    losses_carried = fields.Monetary(
        string="Tax Losses Carried Forward Used",
        help="Earlier tax losses deducted from this year's profit.",
    )
    turnover_base = fields.Monetary(
        string="Minimum Contribution Base", readonly=True,
        help="Sales, operating subsidies, other operating income and financial income of the year.",
    )
    instalments_paid = fields.Monetary(
        string="Instalments Paid",
        help="Defaults to the payments booked on account 3453 during the fiscal year.",
    )

    taxable_profit = fields.Monetary(readonly=True)
    tax_loss = fields.Monetary(string="Tax Loss of the Year", readonly=True)
    is_rate_display = fields.Float(string="IS Rate (%)", readonly=True)
    is_amount = fields.Monetary(string="Corporate Income Tax", readonly=True)
    cm_amount = fields.Monetary(string="Minimum Contribution", readonly=True)
    cm_applies = fields.Boolean(string="Minimum Contribution Applies", readonly=True)
    tax_due = fields.Monetary(readonly=True)
    css_rate_display = fields.Float(string="Solidarity Contribution Rate (%)", readonly=True)
    css_amount = fields.Monetary(string="Solidarity Contribution", readonly=True)
    balance = fields.Monetary(string="Balance (tax due - instalments)", readonly=True)
    total_to_pay = fields.Monetary(readonly=True)
    instalment_ids = fields.One2many("algharb.corporate.tax.instalment", "tax_id", string="Next Year's Instalments")
    move_id = fields.Many2one("account.move", string="Tax Entry", readonly=True, copy=False)

    _year_uniq = models.Constraint(
        "UNIQUE(company_id, date_to)", "A corporate tax return already exists for this fiscal year.",
    )

    @api.depends("date_to")
    def _compute_name(self):
        for rec in self:
            rec.name = self.env._("Corporate Income Tax %s", rec.date_to.year) if rec.date_to else False

    @api.depends("date_to", "company_id")
    def _compute_date_from(self):
        for rec in self:
            rec.date_from = rec.company_id.compute_fiscalyear_dates(rec.date_to)["date_from"] if rec.date_to else False

    @api.depends("adjustment_ids.kind", "adjustment_ids.amount")
    def _compute_adjustments(self):
        for rec in self:
            rec.reintegrations = sum(rec.adjustment_ids.filtered(lambda a: a.kind == "add").mapped("amount"))
            rec.deductions = sum(rec.adjustment_ids.filtered(lambda a: a.kind == "deduct").mapped("amount"))

    # ------------------------------------------------------------------ helpers
    def _domain(self):
        return [
            ("company_id", "child_of", self.company_id.id),
            ("parent_state", "=", "posted"),
            ("date", ">=", self.date_from),
            ("date", "<=", self.date_to),
        ]

    def _income_balances(self):
        """Class 6 and 7 balances of the fiscal year, by account code."""
        balances = defaultdict(float)
        Line = self.env["account.move.line"].with_company(self.company_id)
        domain = self._domain() + [("account_id.internal_group", "in", ("income", "expense"))]
        for account, balance in Line._read_group(domain, ["account_id"], ["balance:sum"]):
            balances[account.code] += balance
        return balances

    def _instalments_booked(self):
        Line = self.env["account.move.line"].with_company(self.company_id)
        domain = self._domain() + [("account_id.code", "=like", ACCOUNT_INSTALMENTS + "%"), ("move_id", "!=", self.move_id.id)]
        return sum(Line.search(domain).mapped("debit"))

    def _account(self, prefix):
        account = self.env["account.account"].with_company(self.company_id).search(
            [("code", "=like", prefix + "%"), ("company_ids", "parent_of", self.company_id.id)], order="code", limit=1,
        )
        if not account:
            raise UserError(self.env._("No account starting with %s in the chart of accounts.", prefix))
        return account

    # ------------------------------------------------------------------ actions
    def action_compute(self):
        for rec in self:
            if rec.company_id.account_fiscal_country_id.code != "MA":
                raise UserError(self.env._("The Moroccan corporate income tax needs a company whose fiscal country is Morocco."))
            if rec.state == "posted":
                raise UserError(self.env._("Reset the return to draft before computing it again."))
            balances = rec._income_balances()
            result = income_statement(balances)["C_XI"]
            base = cm_base(balances)
            if rec.state == "draft":
                rec.instalments_paid = rec._instalments_booked()
            liq = liquidate(result, rec.reintegrations, rec.deductions, base, losses_carried=rec.losses_carried,
                            category=rec.category, cm_reduced=rec.cm_reduced, cm_exempt=rec.cm_exempt,
                            instalments_paid=rec.instalments_paid)
            next_start = rec.date_to + timedelta(days=1)
            rec.write({
                "accounting_result": result,
                "turnover_base": base,
                "taxable_profit": liq.taxable_profit,
                "tax_loss": liq.tax_loss,
                "is_rate_display": float(is_rate(liq.taxable_profit, rec.category) * 100),
                "is_amount": liq.is_amount,
                "cm_amount": liq.cm_amount,
                "cm_applies": liq.cm_applies,
                "tax_due": liq.tax_due,
                "css_rate_display": float(css_rate(liq.taxable_profit) * 100),
                "css_amount": liq.css_amount,
                "balance": liq.balance,
                "total_to_pay": liq.total_to_pay,
                "instalment_ids": [fields.Command.clear()] + [
                    fields.Command.create({"sequence": i + 1, "date_due": due, "amount": amount})
                    for i, (due, amount) in enumerate(instalments(liq.tax_due, next_start))
                ],
                "state": "computed",
            })
        return True

    def action_post(self):
        """Book the year's tax: expense against the State, then clear the instalments paid."""
        for rec in self:
            if rec.state != "computed":
                raise UserError(self.env._("Compute the return before booking it."))
            label = rec.name
            state = rec._account(ACCOUNT_STATE)
            lines = []
            if rec.tax_due:
                expense = rec._account(ACCOUNT_CM if rec.cm_applies else ACCOUNT_IS)
                lines.append((expense, rec.tax_due, 0.0))
            if rec.css_amount:
                lines.append((rec._account(ACCOUNT_IS), rec.css_amount, 0.0))
            if rec.tax_due + rec.css_amount:
                lines.append((state, 0.0, rec.tax_due + rec.css_amount))
            if rec.instalments_paid:
                lines += [(state, rec.instalments_paid, 0.0),
                          (rec._account(ACCOUNT_INSTALMENTS), 0.0, rec.instalments_paid)]
            if not lines:
                raise UserError(self.env._("There is no tax to book."))
            journal = self.env["account.journal"].search(
                [("type", "=", "general"), ("company_id", "parent_of", rec.company_id.id)], limit=1,
            )
            if not journal:
                raise UserError(self.env._("Create a miscellaneous journal first."))
            move = self.env["account.move"].create({
                "move_type": "entry", "journal_id": journal.id, "date": rec.date_to, "ref": label,
                "company_id": rec.company_id.id,
                "line_ids": [fields.Command.create({"account_id": acc.id, "name": label, "debit": d, "credit": c})
                             for acc, d, c in lines],
            })
            move.action_post()
            rec.write({"move_id": move.id, "state": "posted"})
        return True

    def action_draft(self):
        for rec in self:
            if rec.move_id:
                rec.move_id.button_draft()
                rec.move_id.unlink()
            rec.state = "draft"

    def action_view_move(self):
        self.ensure_one()
        return {"type": "ir.actions.act_window", "res_model": "account.move", "res_id": self.move_id.id,
                "view_mode": "form"}


class AlgharbCorporateTaxAdjustment(models.Model):
    _name = "algharb.corporate.tax.adjustment"
    _description = "Corporate Income Tax Adjustment"
    _order = "kind, id"

    tax_id = fields.Many2one("algharb.corporate.tax", required=True, ondelete="cascade", index=True)
    currency_id = fields.Many2one(related="tax_id.currency_id")
    kind = fields.Selection(
        [("add", "Add-back (réintégration)"), ("deduct", "Deduction")], required=True, default="add",
    )
    name = fields.Char(string="Description", required=True)
    amount = fields.Monetary(required=True)


class AlgharbCorporateTaxInstalment(models.Model):
    _name = "algharb.corporate.tax.instalment"
    _description = "Corporate Income Tax Instalment"
    _order = "sequence"

    tax_id = fields.Many2one("algharb.corporate.tax", required=True, ondelete="cascade", index=True)
    currency_id = fields.Many2one(related="tax_id.currency_id")
    sequence = fields.Integer(string="Instalment")
    date_due = fields.Date(string="Due Date")
    amount = fields.Monetary()
