from collections import defaultdict
from datetime import timedelta

from odoo import api, fields, models
from odoo.exceptions import UserError

from ..lib.statements import ASSETS, INCOME_STATEMENT, LIABILITIES, build, unmapped

SECTIONS = (("assets", ASSETS), ("liabilities", LIABILITIES), ("income", INCOME_STATEMENT))
# The labels live in the selection so that Odoo translates them like any other field value.
LINE_KEYS = [(line.key, line.label) for _section, lines in SECTIONS for line in lines]
# Odoo's "Current Year Earnings" account holds opening results: it is retained earnings.
UNAFFECTED_CODE = "1161"


class AlgharbFinancialStatement(models.Model):
    _name = "algharb.financial.statement"
    _description = "Moroccan Financial Statements"
    _inherit = ["mail.thread"]
    _order = "date_to desc"

    name = fields.Char(compute="_compute_name")  # not stored: shown in the reader's language
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company)
    currency_id = fields.Many2one(related="company_id.currency_id")
    date_to = fields.Date(
        string="Closing Date", required=True, tracking=True,
        default=lambda self: self.env.company.compute_fiscalyear_dates(fields.Date.context_today(self))["date_to"],
    )
    date_from = fields.Date(string="Fiscal Year Start", compute="_compute_dates", store=True)
    previous_date_to = fields.Date(string="Previous Closing Date", compute="_compute_dates", store=True)
    state = fields.Selection(
        [("draft", "Draft"), ("computed", "Computed")], default="draft", required=True, tracking=True,
    )
    line_ids = fields.One2many("algharb.financial.statement.line", "statement_id")
    asset_line_ids = fields.One2many(
        "algharb.financial.statement.line", "statement_id", domain=[("section", "=", "assets")], string="Assets",
    )
    liability_line_ids = fields.One2many(
        "algharb.financial.statement.line", "statement_id", domain=[("section", "=", "liabilities")],
        string="Liabilities",
    )
    income_line_ids = fields.One2many(
        "algharb.financial.statement.line", "statement_id", domain=[("section", "=", "income")],
        string="Income Statement",
    )
    total_assets = fields.Monetary(readonly=True)
    total_liabilities = fields.Monetary(string="Total Liabilities and Equity", readonly=True)
    net_result = fields.Monetary(readonly=True)
    balanced = fields.Boolean(readonly=True)
    unmapped_accounts = fields.Text(
        readonly=True, help="Accounts with a balance that no line of the statements uses.",
    )

    @api.depends("date_to")
    def _compute_name(self):
        for st in self:
            st.name = self.env._("Financial Statements %s", st.date_to.year) if st.date_to else False

    @api.depends("date_to", "company_id")
    def _compute_dates(self):
        for st in self:
            if not st.date_to:
                st.date_from = st.previous_date_to = False
                continue
            st.date_from = st.company_id.compute_fiscalyear_dates(st.date_to)["date_from"]
            st.previous_date_to = st.date_from - timedelta(days=1)

    # ----------------------------------------------------------------- balances
    def _balances(self, date_to):
        """(cumulated balances up to date_to, P&L balances of its fiscal year), by account code."""
        self.ensure_one()
        company = self.company_id
        date_from = company.compute_fiscalyear_dates(date_to)["date_from"]
        cumulated, year = defaultdict(float), defaultdict(float)
        base = [
            ("company_id", "child_of", company.id),
            ("parent_state", "=", "posted"),
            ("date", "<=", date_to),
        ]
        Line = self.env["account.move.line"].with_company(company)
        for account, balance in Line._read_group(base, ["account_id"], ["balance:sum"]):
            code = UNAFFECTED_CODE if account.account_type == "equity_unaffected" else account.code
            cumulated[code] += balance
        year_domain = base + [("date", ">=", date_from), ("account_id.internal_group", "in", ("income", "expense"))]
        for account, balance in Line._read_group(year_domain, ["account_id"], ["balance:sum"]):
            year[account.code] += balance
        return cumulated, year

    def _build(self, date_to):
        cumulated, year = self._balances(date_to)
        return build(cumulated, year), unmapped(cumulated)

    def action_compute(self):
        for st in self:
            if st.company_id.account_fiscal_country_id.code != "MA":
                raise UserError(self.env._("The Moroccan financial statements need a company whose fiscal country is Morocco."))
            current, missing = st._build(st.date_to)
            previous, _missing = st._build(st.previous_date_to)
            values = []
            for section, lines in SECTIONS:
                for sequence, line in enumerate(lines):
                    vals = {"section": section, "sequence": sequence, "key": line.key, "level": str(line.level)}
                    if section == "assets":
                        gross, amort, net = current.assets[line.key]
                        vals.update(gross=gross or 0.0, amortization=amort or 0.0, amount=net,
                                    amount_previous=previous.assets[line.key][2])
                        vals["has_gross"] = gross is not None
                    else:
                        data = "liabilities" if section == "liabilities" else "income"
                        vals.update(amount=getattr(current, data)[line.key],
                                    amount_previous=getattr(previous, data)[line.key])
                    values.append(fields.Command.create(vals))
            st.write({
                "line_ids": [fields.Command.clear()] + values,
                "total_assets": current.assets["A_TOTAL"][2],
                "total_liabilities": current.liabilities["P_TOTAL"],
                "net_result": current.income["C_XIII"],
                "balanced": current.balanced,
                "unmapped_accounts": "\n".join(f"{code}: {amount}" for code, amount in sorted(missing.items())) or False,
                "state": "computed",
            })
        return True

    def action_draft(self):
        self.line_ids.unlink()
        self.state = "draft"


class AlgharbFinancialStatementLine(models.Model):
    _name = "algharb.financial.statement.line"
    _description = "Moroccan Financial Statements Line"
    _order = "statement_id, section, sequence"

    statement_id = fields.Many2one("algharb.financial.statement", required=True, ondelete="cascade", index=True)
    currency_id = fields.Many2one(related="statement_id.currency_id")
    section = fields.Selection(
        [("assets", "Assets"), ("liabilities", "Liabilities"), ("income", "Income Statement")], required=True,
    )
    sequence = fields.Integer()
    key = fields.Selection(LINE_KEYS, string="Item", required=True)
    level = fields.Selection([("0", "Title"), ("1", "Line"), ("2", "Total")], default="1", required=True)
    has_gross = fields.Boolean()
    gross = fields.Monetary()
    amortization = fields.Monetary(string="Amortization and Provisions")
    amount = fields.Monetary(string="Net")
    amount_previous = fields.Monetary(string="Previous Year")
