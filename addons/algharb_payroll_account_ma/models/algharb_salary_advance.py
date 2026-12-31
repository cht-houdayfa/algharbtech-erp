from odoo import fields, models
from odoo.exceptions import UserError


class AlgharbSalaryAdvance(models.Model):
    _inherit = "algharb.salary.advance"

    move_id = fields.Many2one("account.move", string="Payment Entry", readonly=True, copy=False)

    def write(self, vals):
        if self.filtered("move_id") and {"amount", "employee_id", "company_id"} & set(vals):
            raise UserError(self.env._("Cancel the payment entry before changing a paid advance."))
        return super().write(vals)

    def unlink(self):
        if self.filtered("move_id"):
            raise UserError(self.env._("A paid advance cannot be deleted."))
        return super().unlink()

    def algharb_advance_pay(self, journal_id):
        """Pays later an advance recorded without payment, e.g. one an employee asked for and got approved."""
        self.ensure_one()
        self.action_pay(journal_id)
        return self.algharb_advance_detail()

    def action_pay(self, journal_id):
        """Books the money handed to the employee: debit staff advances (3431), credit the bank or cash journal."""
        self.ensure_one()
        if self.move_id:
            raise UserError(self.env._("This advance is already paid."))
        journal = self.env["account.journal"].browse(int(journal_id)).exists()
        if not journal or journal.type not in ("bank", "cash") or journal.company_id != self.company_id:
            raise UserError(self.env._("Choose a bank or cash journal of the company."))
        if not journal.default_account_id:
            raise UserError(self.env._("The journal has no default account."))
        account = self.env["algharb.payslip"]._algharb_account(self.company_id, "advances")
        partner = self.employee_id.sudo().work_contact_id
        label = self.name
        move = self.env["account.move"].create({
            "move_type": "entry", "journal_id": journal.id, "date": self.date, "ref": label,
            "company_id": self.company_id.id,
            "line_ids": [
                fields.Command.create({"account_id": account.id, "name": label, "partner_id": partner.id,
                                       "debit": self.amount, "credit": 0.0}),
                fields.Command.create({"account_id": journal.default_account_id.id, "name": label,
                                       "partner_id": partner.id, "debit": 0.0, "credit": self.amount}),
            ],
        })
        move.action_post()
        self.move_id = move
        return move.name
