from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError

from ..lib.simpl_tva import filing_deadline, previous_period

MODES = ("transfer", "check", "cash", "bill", "direct_debit", "compensation", "other")


class AlgharbVatReturn(models.Model):
    """JSON API of the VAT returns for the Algharb frontend (accounting administrators edit, readers see)."""

    _inherit = "algharb.vat.return"

    def _algharb_can_edit(self):
        return self.env.user.has_group("account.group_account_manager")

    def _algharb_check_edit(self):
        if not self._algharb_can_edit():
            raise AccessError(self.env._("Only accounting administrators can prepare VAT returns."))

    def _algharb_row(self):
        self.ensure_one()
        return {
            "id": self.id, "name": self.name, "year": self.year, "period": self.period,
            "periodicity": self.periodicity, "regime": self.regime, "state": self.state,
            "date_from": fields.Date.to_string(self.date_from), "date_to": fields.Date.to_string(self.date_to),
            "deadline": fields.Date.to_string(filing_deadline(self.date_to)),
            "collected": self.collected_tax, "deductible": self.deductible_tax, "previous_credit": self.previous_credit,
            "due": self.vat_due, "credit": self.credit, "prorata": self.prorata,
        }

    @api.model
    def algharb_vat_overview(self):
        company = self.env.company
        quarterly = company.ma_vat_periodicity == "quarterly"
        year, period = previous_period(fields.Date.context_today(self), quarterly)
        returns = self.search([("company_id", "=", company.id)], limit=36)
        current = returns.filtered(lambda r: r.year == year and r.period == period
                                   and r.periodicity == company.ma_vat_periodicity)
        return {
            "regime": company.ma_vat_regime, "periodicity": company.ma_vat_periodicity,
            "suggested": {"year": year, "period": period, "id": current.id or False},
            "returns": [r._algharb_row() for r in returns],
            "can_edit": self._algharb_can_edit(),
        }

    @api.model
    def algharb_vat_prepare(self, year, period):
        """Opens the return of a period (created with the company's settings if missing) and computes it."""
        self._algharb_check_edit()
        company = self.env.company
        year, period = int(year), int(period)
        ret = self.search([("company_id", "=", company.id), ("year", "=", year), ("period", "=", period),
                           ("periodicity", "=", company.ma_vat_periodicity)], limit=1)
        if not ret:
            ret = self.create({"year": year, "period": period})
        if ret.state != "done":
            ret.action_compute()
        return ret.id

    def algharb_vat_detail(self):
        self.ensure_one()
        missing = self.deduction_line_ids.filtered(lambda l: not l.partner_id.ma_if and not l.partner_id.ma_ice)
        return {
            **self._algharb_row(),
            "collected_lines": [{"rate": l.rate, "base": l.base, "tax": l.tax} for l in self.collected_line_ids],
            "deductions": [{
                "id": l.id, "supplier": l.partner_id.name or "", "partner_id": l.partner_id.id,
                "if": l.partner_id.ma_if or "", "ice": l.partner_id.ma_ice or "", "number": l.number or "",
                "invoice_date": fields.Date.to_string(l.invoice_date), "payment_date": fields.Date.to_string(l.payment_date),
                "mode": l.payment_mode or "other", "rate": l.rate, "base": l.base, "tax": l.tax,
            } for l in self.deduction_line_ids],
            "missing_ids": sorted(set(missing.partner_id.mapped("name"))),
            "has_edi": bool(self.edi_file),
            "edi_filename": self.edi_filename or "",
            "can_edit": self._algharb_can_edit(),
        }

    def algharb_vat_recompute(self):
        self._algharb_check_edit()
        if self.filtered(lambda r: r.state == "done"):
            raise UserError(self.env._("A filed VAT return cannot be modified. Reset it to draft first."))
        self.action_compute()
        return True

    def algharb_vat_set(self, previous_credit=None, prorata=None):
        """The two figures an accountant may correct: credit carried from before, deduction prorata."""
        self._algharb_check_edit()
        vals = {}
        if previous_credit is not None:
            if float(previous_credit) < 0:
                raise UserError(self.env._("The previous credit cannot be negative."))
            vals["previous_credit"] = float(previous_credit)
        if prorata is not None:
            vals["prorata"] = int(prorata)
        if vals:
            self.write(vals)
        return True

    def algharb_vat_export(self):
        self._algharb_check_edit()
        self.action_export_edi()
        return self.edi_filename

    def algharb_vat_file(self):
        """Marks the return as filed on SIMPL-TVA (locks it)."""
        self._algharb_check_edit()
        if self.filtered(lambda r: r.state == "draft"):
            raise UserError(self.env._("Compute the VAT return first."))
        self.action_done()
        return True

    def algharb_vat_reopen(self):
        self._algharb_check_edit()
        self.action_draft()
        return True
