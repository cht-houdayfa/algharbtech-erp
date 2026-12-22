from odoo import api, fields, models
from odoo.exceptions import UserError

STATUSES = ("pending", "kept", "broken", "replaced", "cancelled")


class AlgharbSchoolPromise(models.Model):
    """What a family behind on its fees said it would pay, and by when."""
    _name = "algharb.school.promise"
    _description = "Promise to Pay"
    _order = "create_date desc, id desc"

    guardian_id = fields.Many2one("res.partner", string="Guardian", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    currency_id = fields.Many2one(related="company_id.currency_id")
    date = fields.Date(string="Promised By", required=True)
    amount = fields.Monetary(string="Promised Amount", required=True)
    note = fields.Char(string="Note")
    cancelled = fields.Boolean(string="Cancelled")

    def _algharb_received_since(self):
        """Money in from the family since the promise was taken: payments, and cheques still in the portfolio
        (a deposited cheque has its payment; a bounced one no longer counts)."""
        self.ensure_one()
        domain = [("company_id", "=", self.company_id.id), ("create_date", ">=", self.create_date)]
        payments = self.env["account.payment"].sudo().search(domain + [
            ("partner_id", "=", self.guardian_id.id), ("payment_type", "=", "inbound"),
            ("state", "in", ("in_process", "paid"))])
        cheques = self.env["algharb.school.cheque"].sudo().search(domain + [
            ("guardian_id", "=", self.guardian_id.id), ("state", "=", "portfolio")])
        return sum(payments.mapped("amount")) + sum(cheques.mapped("amount"))

    def _algharb_values(self, latest):
        """The promise as shown to the office. Only the family's latest one can still be awaited or broken."""
        self.ensure_one()
        received = self._algharb_received_since()
        if self.cancelled:
            status = "cancelled"
        elif self.currency_id.compare_amounts(received, self.amount) >= 0:
            status = "kept"
        elif self != latest:
            status = "replaced"
        elif self.guardian_id._algharb_school_overdue()[1] <= 0:
            status = "kept"  # nothing is late any more, e.g. after a credit note
        else:
            status = "broken" if self.date < fields.Date.context_today(self) else "pending"
        return {"id": self.id, "date": fields.Date.to_string(self.date), "amount": self.amount,
                "received": received, "note": self.note or "", "status": status, "by": self.create_uid.name}


class AlgharbStudent(models.Model):
    _inherit = "algharb.student"

    @api.model
    def _algharb_promises(self, guardian, limit=10):
        records = self.env["algharb.school.promise"].search(
            [("guardian_id", "=", guardian.id), ("company_id", "=", self.env.company.id)], limit=limit)
        latest = records.filtered(lambda p: not p.cancelled)[:1]
        return [p._algharb_values(latest) for p in records]

    @api.model
    def algharb_school_family(self, partner_id):
        result = super().algharb_school_family(partner_id)
        result["promises"] = self._algharb_promises(self._algharb_family(partner_id))
        return result

    @api.model
    def algharb_school_promise_save(self, partner_id, vals):
        """Records what a family promises to pay: {"date": "YYYY-MM-DD", "amount", "note"}. Without an amount,
        the whole overdue sum. A new promise replaces the one still awaited."""
        self._algharb_check()
        _ = self.env._
        guardian = self._algharb_family(partner_id)
        late = guardian._algharb_school_overdue()[1]
        if late <= 0:
            raise UserError(_("This family has nothing overdue."))
        try:
            date = fields.Date.to_date(str(vals.get("date") or ""))
        except ValueError:
            date = None
        if not date or date < fields.Date.context_today(self):
            raise UserError(_("Choose the promised date, today or later."))
        raw = str(vals.get("amount") or "").replace(",", ".").replace(" ", "")
        try:
            amount = float(raw) if raw else late
        except ValueError:
            raise UserError(_("Enter the amounts as numbers."))
        if not 0 < amount < 1e9:
            raise UserError(_("Enter the amounts as numbers."))
        self.env["algharb.school.promise"].create({
            "guardian_id": guardian.id, "date": date, "amount": amount,
            "note": str(vals.get("note") or "").strip()[:200] or False})
        return True

    @api.model
    def algharb_school_promise_cancel(self, promise_id):
        self._algharb_check()
        promise = self.env["algharb.school.promise"].browse(int(promise_id or 0)).exists()
        if not promise or promise.company_id != self.env.company:
            raise UserError(self.env._("This promise no longer exists."))
        promise.cancelled = True
        return True

    @api.model
    def algharb_school_dashboard(self):
        result = super().algharb_school_dashboard()
        if not result.get("year"):
            return result
        today = fields.Date.to_string(fields.Date.context_today(self))
        latest = {}
        for promise in self.env["algharb.school.promise"].search(
                [("company_id", "=", self.env.company.id), ("cancelled", "=", False)]):
            latest.setdefault(promise.guardian_id.id, promise)
        rows = [{**p._algharb_values(p), "family_id": p.guardian_id.id, "family": p.guardian_id.name}
                for p in latest.values()]
        by_date = lambda r: (r["date"], r["family"])
        result["promises"] = {
            "broken": sorted((r for r in rows if r["status"] == "broken"), key=by_date),
            "today": sorted((r for r in rows if r["status"] == "pending" and r["date"] == today), key=by_date),
            "upcoming": sum(1 for r in rows if r["status"] == "pending" and r["date"] > today),
        }
        return result
