from collections import defaultdict

from odoo import fields, models
from odoo.exceptions import UserError
from odoo.tools import float_round

# PCGM accounts of the payroll entry: (prefix, debit side?)
ACCOUNTS = {
    "salaries": "61711",  # Appointements et salaires: base salary and overtime
    "bonuses": "61712",  # Primes et gratifications: seniority and other bonuses
    "allowances": "61713",  # Indemnités et avantages divers: exempt allowances
    "expenses": "6143",  # Déplacements, missions et réceptions: expenses reimbursed with the pay
    "social": "61741",  # Cotisations de sécurité sociale: employer CNSS, AMO, TFP
    "family": "61744",  # Prestations familiales: employer family allowances
    "pension": "61742",  # Cotisations aux caisses de retraite: employer CIMR
    "mutual": "61743",  # Cotisations aux mutuelles: employer health insurance
    "cnss": "4441",  # Caisse Nationale de Sécurité Sociale
    "pension_fund": "4443",  # Caisses de retraite (CIMR)
    "mutual_fund": "4445",  # Mutuelles
    "advances": "3431",  # Avances et acomptes au personnel
    "ir": "44525",  # État - IGR (IR withheld)
    "net": "4432",  # Rémunérations dues au personnel
}


class AlgharbPayslip(models.Model):
    _inherit = "algharb.payslip"

    move_id = fields.Many2one("account.move", string="Payroll Entry", readonly=True, copy=False, index=True)

    def _algharb_unlocked_fields(self):
        return super()._algharb_unlocked_fields() | {"move_id"}

    def write(self, vals):
        if vals.get("state") == "draft" and self.filtered("move_id"):
            raise UserError(self.env._("Delete the payroll entry before resetting its payslips to draft."))
        return super().write(vals)

    def _algharb_account(self, company, key):
        account = self.env["account.account"].with_company(company).search(
            [("code", "=like", ACCOUNTS[key] + "%"), ("company_ids", "parent_of", company.id)], order="code", limit=1,
        )
        if not account:
            raise UserError(self.env._("No account starting with %s in the chart of accounts.", ACCOUNTS[key]))
        return account

    def _algharb_entry_lines(self, company):
        """Debit and credit amounts by account key for payslips of one company."""
        amounts = defaultdict(float)
        for slip in self:
            taxable = slip.line_ids.filtered(lambda l: l.element_id.kind == "taxable")
            amounts["salaries"] += slip.base_salary - slip.absence_amount + slip.overtime_amount
            amounts["bonuses"] += slip.seniority_amount + slip.bonuses + sum(taxable.mapped("amount"))
            amounts["allowances"] += slip.allowances_exempt + sum((slip.line_ids - taxable).mapped("amount"))
            amounts["expenses"] += slip.expense_total
            amounts["social"] += slip.employer_cnss + slip.employer_amo + slip.employer_tfp
            amounts["family"] += slip.employer_family
            amounts["pension"] += slip.cimr_employer
            amounts["mutual"] += slip.mutual_employer
            amounts["cnss"] += slip.cnss_employee + slip.amo_employee + slip.employer_total
            amounts["pension_fund"] += slip.cimr_employee + slip.cimr_employer
            amounts["mutual_fund"] += slip.mutual_employee + slip.mutual_employer
            amounts["advances"] += slip.repayment_total
            amounts["ir"] += slip.ir
            amounts["net"] += slip.net_paid
        rounding = company.currency_id.rounding
        lines = []
        for key in ("salaries", "bonuses", "allowances", "expenses", "social", "family", "pension", "mutual"):
            if amounts[key]:
                lines.append((key, float_round(amounts[key], precision_rounding=rounding), 0.0))
        for key in ("cnss", "pension_fund", "mutual_fund", "advances", "ir", "net"):
            if amounts[key]:
                lines.append((key, 0.0, float_round(amounts[key], precision_rounding=rounding)))
        return lines

    def action_create_entry(self):
        """One entry per company and month for the validated payslips without one."""
        slips = self.filtered(lambda s: s.state == "done" and not s.move_id)
        if not slips:
            raise UserError(self.env._("Select validated payslips that are not booked yet."))
        groups = defaultdict(lambda: self.browse())
        for slip in slips:
            groups[(slip.company_id, slip.date_to)] |= slip
        moves = self.env["account.move"]
        for (company, date_to), group in groups.items():
            journal = self.env["account.journal"].search(
                [("type", "=", "general"), ("company_id", "parent_of", company.id)], limit=1,
            )
            if not journal:
                raise UserError(self.env._("Create a miscellaneous journal first."))
            label = self.env._("Payroll %s", date_to.strftime("%m/%Y"))
            move = self.env["account.move"].create({
                "move_type": "entry", "journal_id": journal.id, "date": date_to, "ref": label,
                "company_id": company.id,
                "line_ids": [
                    fields.Command.create({"account_id": group._algharb_account(company, key).id, "name": label,
                                           "debit": debit, "credit": credit})
                    for key, debit, credit in group._algharb_entry_lines(company)
                ],
            })
            move.action_post()
            group.write({"move_id": move.id})
            moves |= move
        action = self.env["ir.actions.act_window"]._for_xml_id("account.action_move_journal_line")
        action.update({"domain": [("id", "in", moves.ids)], "context": {}})
        if len(moves) == 1:
            action.update({"res_id": moves.id, "view_mode": "form", "views": [(False, "form")]})
        return action
