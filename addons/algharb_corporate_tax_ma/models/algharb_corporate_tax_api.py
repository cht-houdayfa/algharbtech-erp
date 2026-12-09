from datetime import timedelta

from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError

MAX_ADJUSTMENTS = 50


def _iso(value):
    return fields.Date.to_string(value) if value else False


class AlgharbCorporateTaxApi(models.Model):
    """JSON API of the corporate income tax return for the Algharb frontend
    (accounting readers see, administrators prepare, adjust and book)."""

    _inherit = "algharb.corporate.tax"

    def _algharb_amount(self, value):
        try:
            amount = round(float(value or 0), 2)
        except (TypeError, ValueError):
            amount = -1
        if amount < 0:
            raise UserError(self.env._("Amounts must be positive numbers."))
        return amount

    def _algharb_can_edit(self):
        return self.env.user.has_group("account.group_account_manager")

    def _algharb_check_edit(self):
        if not self._algharb_can_edit():
            raise AccessError(self.env._("Only accounting administrators can prepare the corporate income tax."))

    def _algharb_row(self):
        self.ensure_one()
        return {
            "id": self.id, "year": self.date_to.year, "date_from": _iso(self.date_from), "date_to": _iso(self.date_to),
            "state": self.state, "accounting_result": self.accounting_result, "taxable_profit": self.taxable_profit,
            "tax_due": self.tax_due, "css_amount": self.css_amount, "total_to_pay": self.total_to_pay,
            "cm_applies": self.cm_applies,
            # The return and payment are due within three months after the closing.
            "deadline": _iso(self._algharb_deadline()),
        }

    def _algharb_deadline(self):
        end = self.date_to + timedelta(days=1)
        month = end.month + 3
        year = end.year + (month - 1) // 12
        month = (month - 1) % 12 + 1
        return fields.Date.to_date(f"{year:04d}-{month:02d}-01") - timedelta(days=1)

    @api.model
    def _algharb_closings(self):
        company = self.env.company
        date_to = company.compute_fiscalyear_dates(fields.Date.context_today(self))["date_to"]
        closings = []
        for _i in range(4):
            closings.append(date_to)
            date_to = company.compute_fiscalyear_dates(date_to)["date_from"] - timedelta(days=1)
        return closings

    @api.model
    def algharb_is_list(self):
        closings = self._algharb_closings()
        rows = self.search([("company_id", "=", self.env.company.id)], limit=20)
        return {
            "suggested": _iso(closings[1]), "closings": [_iso(d) for d in closings],
            "returns": [r._algharb_row() for r in rows], "can_edit": self._algharb_can_edit(),
        }

    @api.model
    def algharb_is_prepare(self, date_to):
        """Opens the return of a fiscal year (created if missing) and computes it, unless it is booked."""
        self._algharb_check_edit()
        date_to = fields.Date.to_date(date_to)
        if date_to not in self._algharb_closings():
            raise UserError(self.env._("Choose the closing date of one of the last fiscal years."))
        ret = self.search([("company_id", "=", self.env.company.id), ("date_to", "=", date_to)], limit=1)
        if not ret:
            ret = self.create({"date_to": date_to})
        if ret.state != "posted":
            ret.action_compute()
        return ret.id

    def algharb_is_detail(self):
        self.ensure_one()
        return {
            **self._algharb_row(),
            "company": self.company_id.name, "category": self.category, "cm_reduced": self.cm_reduced,
            "cm_exempt": self.cm_exempt, "reintegrations": self.reintegrations, "deductions": self.deductions,
            "losses_carried": self.losses_carried, "turnover_base": self.turnover_base,
            "instalments_paid": self.instalments_paid, "tax_loss": self.tax_loss, "is_rate": self.is_rate_display,
            "is_amount": self.is_amount, "cm_amount": self.cm_amount, "css_rate": self.css_rate_display,
            "balance": self.balance, "move": self.move_id.name or "",
            "adjustments": [{"id": a.id, "kind": a.kind, "name": a.name, "amount": a.amount} for a in self.adjustment_ids],
            "instalments": [{"sequence": i.sequence, "date_due": _iso(i.date_due), "amount": i.amount}
                            for i in self.instalment_ids],
            "can_edit": self._algharb_can_edit(),
        }

    def algharb_is_save(self, category=None, cm_reduced=None, cm_exempt=None, losses_carried=None,
                        instalments_paid=None, adjustments=None):
        """Options, tax adjustments (replaced as a whole) and amounts typed by the accountant, then computes again."""
        self.ensure_one()
        self._algharb_check_edit()
        if self.state == "posted":
            raise UserError(self.env._("Reset the return to draft before computing it again."))
        vals = {}
        if category is not None:
            if category not in dict(self._fields["category"].selection):
                raise UserError(self.env._("Unknown IS rate."))
            vals["category"] = category
        if cm_reduced is not None:
            vals["cm_reduced"] = bool(cm_reduced)
        if cm_exempt is not None:
            vals["cm_exempt"] = bool(cm_exempt)
        if losses_carried is not None:
            vals["losses_carried"] = self._algharb_amount(losses_carried)
        if instalments_paid is not None:
            vals["instalments_paid"] = self._algharb_amount(instalments_paid)
        if adjustments is not None:
            if len(adjustments) > MAX_ADJUSTMENTS:
                raise UserError(self.env._("Too many adjustments."))
            commands = [fields.Command.clear()]
            for adj in adjustments:
                name = str(adj.get("name") or "").strip()[:200]
                if not name or adj.get("kind") not in ("add", "deduct"):
                    raise UserError(self.env._("Each adjustment needs a description and a direction."))
                commands.append(fields.Command.create({"kind": adj["kind"], "name": name, "amount": self._algharb_amount(adj.get("amount"))}))
            vals["adjustment_ids"] = commands
        self.write(vals)
        self.action_compute()
        return True

    def algharb_is_post(self):
        self._algharb_check_edit()
        self.action_post()
        return self.move_id.name

    def algharb_is_reset(self):
        self._algharb_check_edit()
        self.action_draft()
        self.action_compute()
        return True
