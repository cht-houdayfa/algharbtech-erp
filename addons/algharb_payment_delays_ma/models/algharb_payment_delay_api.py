from datetime import timedelta

from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError

from ..lib.payment_delays import quarter_dates


def _iso(value):
    return fields.Date.to_string(value) if value else False


class AlgharbPaymentDelayApi(models.Model):
    """JSON API of the quarterly payment delays declaration for the Algharb frontend
    (accounting readers see, administrators prepare, mark disputes and file)."""

    _inherit = "algharb.payment.delay"

    def _algharb_can_edit(self):
        return self.env.user.has_group("account.group_account_manager")

    def _algharb_check_edit(self):
        if not self._algharb_can_edit():
            raise AccessError(self.env._("Only accounting administrators can prepare the payment delays declaration."))

    def _algharb_row(self):
        self.ensure_one()
        return {
            "id": self.id, "year": self.year, "quarter": int(self.quarter), "date_from": _iso(self.date_from),
            "date_to": _iso(self.date_to), "deadline": _iso(self.deadline), "state": self.state,
            "filed_date": _iso(self.filed_date), "line_count": self.line_count, "total_paid_late": self.total_paid_late,
            "total_unpaid": self.total_unpaid, "total_fine": self.total_fine,
            "declaration_required": self.declaration_required,
        }

    @api.model
    def _algharb_quarters(self):
        """The last four ended quarters, most recent first."""
        today = fields.Date.context_today(self)
        year, quarter = today.year, (today.month - 1) // 3 + 1
        quarters = []
        for _i in range(4):
            quarter -= 1
            if quarter == 0:
                year, quarter = year - 1, 4
            quarters.append({"year": year, "quarter": quarter, "date_to": _iso(quarter_dates(year, quarter)[1])})
        return quarters

    @api.model
    def algharb_pd_list(self):
        rows = self.search([("company_id", "=", self.env.company.id)], limit=20)
        return {
            "quarters": self._algharb_quarters(), "declarations": [r._algharb_row() for r in rows],
            "policy_rate": self.env.company.algharb_policy_rate, "can_edit": self._algharb_can_edit(),
        }

    @api.model
    def algharb_pd_prepare(self, year, quarter):
        """Opens the declaration of an ended quarter (created if missing) and computes it, unless it is filed."""
        self._algharb_check_edit()
        try:
            year, quarter = int(year), int(quarter)
        except (TypeError, ValueError):
            raise UserError(self.env._("Choose one of the last four quarters.")) from None
        if not any(q["year"] == year and q["quarter"] == quarter for q in self._algharb_quarters()):
            raise UserError(self.env._("Choose one of the last four quarters."))
        decl = self.search([("company_id", "=", self.env.company.id), ("year", "=", year), ("quarter", "=", str(quarter))], limit=1)
        if not decl:
            decl = self.create({"year": year, "quarter": str(quarter)})
        if decl.state != "filed":
            decl.action_compute()
        return decl.id

    @api.model
    def algharb_pd_set_rate(self, rate):
        self._algharb_check_edit()
        try:
            rate = round(float(rate), 2)
        except (TypeError, ValueError):
            rate = -1
        if not 0 < rate < 20:
            raise UserError(self.env._("Enter the policy rate as a percentage, for example 2.25."))
        # Accounting administrators may not write the company record itself: the group check above guards this field.
        self.env.company.sudo().algharb_policy_rate = rate
        return rate

    def algharb_pd_detail(self):
        self.ensure_one()
        return {
            **self._algharb_row(),
            "company": self.company_id.name, "policy_rate": self.policy_rate, "turnover_previous": self.turnover_previous,
            "declaration_required": self.declaration_required, "total_amount": self.total_amount,
            "lines": [{
                "id": l.id, "move_id": l.move_id.id, "partner": l.partner_id.display_name or "", "ice": l.partner_ice or "",
                "reference": l.reference or "", "invoice_date": _iso(l.invoice_date), "due_date": _iso(l.due_date),
                "amount_total": l.amount_total, "paid_in_term": l.paid_in_term, "paid_late": l.paid_late,
                "unpaid": l.unpaid, "months_late": l.months_late, "fine_total": l.fine_total,
                "fine_previous": l.fine_previous, "fine": l.fine, "disputed": l.disputed,
            } for l in self.line_ids],
            "can_edit": self._algharb_can_edit(),
        }

    def algharb_pd_set_disputed(self, line_id, disputed):
        """Marks the bill of a line as disputed in court (no fine until the judgment), then computes again."""
        self.ensure_one()
        self._algharb_check_edit()
        if self.state == "filed":
            raise UserError(self.env._("This declaration is filed. Reopen it before changing it."))
        line = self.line_ids.filtered(lambda l: l.id == line_id)
        if not line:
            raise UserError(self.env._("This bill is not in the declaration."))
        line.move_id.algharb_payment_disputed = bool(disputed)
        self.action_compute()
        return True

    def algharb_pd_recompute(self):
        self._algharb_check_edit()
        return self.action_compute()

    def algharb_pd_file(self, filed_date=None):
        self.ensure_one()
        self._algharb_check_edit()
        day = fields.Date.to_date(filed_date) if filed_date else fields.Date.context_today(self)
        if day < self.date_to + timedelta(days=1) or day > fields.Date.context_today(self):
            raise UserError(self.env._("The filing date must be after the quarter and not in the future."))
        return self.action_file(day)

    def algharb_pd_reopen(self):
        self._algharb_check_edit()
        return self.action_reopen()
