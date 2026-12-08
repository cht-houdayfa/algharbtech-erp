from datetime import timedelta

from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError


def _iso(value):
    return fields.Date.to_string(value) if value else False


class AlgharbFinancialStatementApi(models.Model):
    """JSON API of the Bilan and CPC for the Algharb frontend (accounting readers see, administrators compute)."""

    _inherit = "algharb.financial.statement"

    def _algharb_can_edit(self):
        return self.env.user.has_group("account.group_account_manager")

    def _algharb_row(self):
        self.ensure_one()
        return {
            "id": self.id, "year": self.date_to.year, "date_from": _iso(self.date_from), "date_to": _iso(self.date_to),
            "state": self.state, "total_assets": self.total_assets, "total_liabilities": self.total_liabilities,
            "net_result": self.net_result, "balanced": self.balanced, "computed_at": _iso(self.write_date.date()),
        }

    @api.model
    def _algharb_closings(self):
        """Closing dates offered: the current fiscal year, then the three before it."""
        company = self.env.company
        date_to = company.compute_fiscalyear_dates(fields.Date.context_today(self))["date_to"]
        closings = []
        for _i in range(4):
            closings.append(date_to)
            date_to = company.compute_fiscalyear_dates(date_to)["date_from"] - timedelta(days=1)
        return closings

    @api.model
    def algharb_fs_list(self):
        closings = self._algharb_closings()
        rows = self.search([("company_id", "=", self.env.company.id)], limit=20)
        return {
            # Last closed year first: that is the one filed with the tax return.
            "suggested": _iso(closings[1]), "closings": [_iso(d) for d in closings],
            "statements": [st._algharb_row() for st in rows], "can_edit": self._algharb_can_edit(),
        }

    @api.model
    def algharb_fs_prepare(self, date_to):
        """Opens the statements closing on date_to (created if missing) and computes them again."""
        if not self._algharb_can_edit():
            raise AccessError(self.env._("Only accounting administrators can compute the financial statements."))
        date_to = fields.Date.to_date(date_to)
        if date_to not in self._algharb_closings():
            raise UserError(self.env._("Choose the closing date of one of the last fiscal years."))
        st = self.search([("company_id", "=", self.env.company.id), ("date_to", "=", date_to)], limit=1)
        if not st:
            st = self.create({"date_to": date_to})
        st.action_compute()
        return st.id

    def algharb_fs_detail(self):
        self.ensure_one()
        labels = dict(self.env["algharb.financial.statement.line"]._fields["key"]._description_selection(self.env))
        sections = {"assets": [], "liabilities": [], "income": []}
        for line in self.line_ids:
            sections[line.section].append({
                "key": line.key, "label": labels.get(line.key, line.key), "level": int(line.level),
                "has_gross": line.has_gross, "gross": line.gross, "amortization": line.amortization,
                "amount": line.amount, "amount_previous": line.amount_previous,
            })
        unmapped = []
        for row in (self.unmapped_accounts or "").splitlines():
            code, _sep, amount = row.partition(": ")
            unmapped.append({"code": code, "amount": float(amount or 0)})
        return {
            **self._algharb_row(), "previous_date_to": _iso(self.previous_date_to),
            "company": self.company_id.name, "sections": sections, "unmapped": unmapped,
            "can_edit": self._algharb_can_edit(),
        }
