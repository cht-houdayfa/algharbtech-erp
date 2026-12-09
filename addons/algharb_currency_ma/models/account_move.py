from odoo import fields, models
from odoo.exceptions import UserError


class AccountMove(models.Model):
    _inherit = "account.move"

    def algharb_register_payment(self, amount, currency=None, date=None, journal_id=None, settle=True):
        """Records a payment of an invoice or bill, possibly in another currency than the document.

        The usual case: an export invoice in euros, paid by a transfer that the Moroccan bank credits
        in dirhams at its own rate. With ``settle``, the document is marked as fully paid and the gap
        between what was expected at the day's rate and what was received goes to the company's
        exchange gain or loss account (7331/6331), as Odoo's own wizard does by hand.

        Returns the document's payment state.
        """
        self.ensure_one()
        try:
            amount = float(amount)
        except (TypeError, ValueError):
            amount = 0.0
        if amount <= 0:
            raise UserError(self.env._("Enter the amount received."))
        vals = {"amount": amount}
        if currency:
            paid_in = self.env["res.currency"].search([("name", "=", str(currency).upper())], limit=1)
            if not paid_in:
                raise UserError(self.env._("The currency %(code)s is not active.", code=currency))
            vals["currency_id"] = paid_in.id
        if date:
            vals["payment_date"] = fields.Date.to_date(date)
        if journal_id:
            vals["journal_id"] = int(journal_id)
        Wizard = self.env["account.payment.register"].with_context(active_model="account.move", active_ids=self.ids)
        wizard = Wizard.create(vals)
        if settle and wizard.currency_id != self.currency_id and not wizard.currency_id.is_zero(wizard.payment_difference):
            company = self.company_id
            # Inbound: less received than expected is a loss. Outbound: more paid than expected is a loss.
            loss = (wizard.payment_difference > 0) == (wizard.payment_type == "inbound")
            account = company.expense_currency_exchange_account_id if loss else company.income_currency_exchange_account_id
            if not account:
                raise UserError(self.env._("Set the exchange gain and loss accounts of the company first."))
            wizard.write({
                "payment_difference_handling": "reconcile",
                "writeoff_account_id": account.id,
                "writeoff_label": self.env._("Exchange difference"),
            })
        wizard.action_create_payments()
        return self.payment_state

