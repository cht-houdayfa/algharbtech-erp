from odoo import api, models
from odoo.exceptions import UserError

from odoo.addons.algharb_school_ma.lib.allocation import cents


class AlgharbSchoolParent(models.AbstractModel):
    _inherit = "algharb.school.parent"

    @api.model
    def algharb_parent_account(self):
        """Adds what the family still owes by child and fee, to pay one of them by card."""
        result = super().algharb_parent_account()
        guardian, _children, company = self._algharb_parent()
        Student = self.env["algharb.student"].sudo().with_company(company)
        result["owed"] = Student._algharb_owed(guardian)
        payments = {p["id"]: p for p in result.get("payments", [])}
        for payment in self.env["account.payment"].sudo().browse(list(payments)):
            payments[payment.id]["split"] = payment.with_company(company)._algharb_split_rows()
        return result

    @api.model
    def algharb_parent_card_start_split(self, items, lang="fr", ok_url="", fail_url="", callback_url=""):
        """A signed order at CMI for what is left on the fees the family chose (a child, a service).
        items: [{student_id, kind}]."""
        guardian, _children, company = self._algharb_parent()
        Tx = self.env["algharb.school.card.payment"]
        if not Tx._cmi_ready(company):
            raise UserError(self.env._("Card payment is not available: the school has not set up its CMI account."))
        for url in (ok_url, fail_url, callback_url):
            if not str(url or "").startswith(("https://", "http://")):
                raise UserError(self.env._("Invalid return address."))
        chosen = {(int(i.get("student_id") or 0), str(i.get("kind") or "")) for i in items or []}
        Student = self.env["algharb.student"].sudo().with_company(company)
        split = {row["line"].id: cents(row["residual"]) for row in Student._algharb_open_lines(guardian)
                 if (row["student"].id or 0, row["kind"]) in chosen}
        if not chosen or not split:
            raise UserError(self.env._("Choose what to pay: nothing is left to pay on it."))
        first = Student._algharb_open_invoices(guardian).filtered(
            lambda m: m.id in {line.move_id.id for line in self.env["account.move.line"].sudo().browse(list(split))})[:1]
        # The return addresses may name the invoice the order is filed under: {invoice}.
        ok_url, fail_url = (str(u).replace("{invoice}", str(first.id)) for u in (ok_url, fail_url))
        form = Tx._start(first, lang if lang in ("ar", "fr", "en") else "fr", ok_url, fail_url, callback_url, split)
        form["invoice_id"] = first.id
        return form
