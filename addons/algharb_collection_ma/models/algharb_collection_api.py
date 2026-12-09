from collections import defaultdict

from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError
from odoo.tools.misc import format_date

from ..lib.collection import BUCKETS, CollectionError, ageing, check_level_days, days_overdue, next_level, promise_is_valid

MAX_CUSTOMERS = 200


def _iso(value):
    return fields.Date.to_string(value) if value else False


class ResPartner(models.Model):
    """JSON API of receivables collection for the Algharb frontend: billing users see and send reminders,
    accounting administrators set the reminder calendar."""

    _inherit = "res.partner"

    # ------------------------------------------------------------------ helpers
    @api.model
    def _algharb_can_send(self):
        return self.env.user.has_group("account.group_account_invoice")

    @api.model
    def _algharb_check_send(self):
        if not self._algharb_can_send():
            raise AccessError(self.env._("Only billing users can send payment reminders."))

    @api.model
    def _algharb_open_invoices(self, partner=None):
        domain = [
            ("company_id", "=", self.env.company.id), ("move_type", "=", "out_invoice"), ("state", "=", "posted"),
            ("payment_state", "in", ("not_paid", "partial")),
        ]
        if partner:
            domain.append(("commercial_partner_id", "=", partner.id))
        return self.env["account.move"].search(domain, order="invoice_date_due, id")

    @api.model
    def _algharb_invoice_row(self, move, today, level_days):
        days = days_overdue(move.invoice_date_due, today)
        return {
            "id": move.id, "name": move.name, "ref": move.ref or "", "invoice_date": _iso(move.invoice_date),
            "due_date": _iso(move.invoice_date_due), "amount_total": abs(move.amount_total_signed),
            "residual": abs(move.amount_residual_signed), "days_overdue": days, "level": move.algharb_reminder_level,
            "last_reminder": _iso(move.algharb_reminder_date), "promise_date": _iso(move.algharb_promise_date),
            "promise_note": move.algharb_promise_note or "",
            "next_level": next_level(days, move.algharb_reminder_level, move.algharb_reminder_date, today, level_days,
                                     move.algharb_promise_date),
        }

    @staticmethod
    def _algharb_money(age):
        return {"total": float(age.total), "overdue": float(age.overdue), "oldest_days": age.oldest_days,
                "buckets": {b: float(age.buckets[b]) for b in BUCKETS}}

    @staticmethod
    def _algharb_suggested(rows):
        levels = [r["next_level"] for r in rows if r["next_level"]]
        return max(levels) if levels else None

    # ------------------------------------------------------------------ API
    @api.model
    def algharb_collection_overview(self):
        today = fields.Date.context_today(self)
        level_days = self.env.company._algharb_level_days()
        by_partner = defaultdict(list)
        for move in self._algharb_open_invoices():
            by_partner[move.commercial_partner_id].append(move)
        total = ageing([], today)
        customers = []
        for partner, moves in by_partner.items():
            age = ageing([(m.invoice_date_due, abs(m.amount_residual_signed)) for m in moves], today)
            for b in BUCKETS:
                total.buckets[b] += age.buckets[b]
            total.total += age.total
            total.overdue += age.overdue
            total.oldest_days = max(total.oldest_days, age.oldest_days)
            rows = [self._algharb_invoice_row(m, today, level_days) for m in moves]
            promises = [m.algharb_promise_date for m in moves if m.algharb_promise_date and m.algharb_promise_date >= today]
            customers.append({
                "id": partner.id, "name": partner.display_name, "email": partner.email or "",
                "invoices": len(moves), **self._algharb_money(age),
                "level": max(m.algharb_reminder_level for m in moves),
                "last_reminder": _iso(max((m.algharb_reminder_date for m in moves if m.algharb_reminder_date), default=False)),
                "promise_date": _iso(min(promises)) if promises else False,
                "suggested_level": self._algharb_suggested(rows),
            })
        customers.sort(key=lambda c: (c["suggested_level"] is None, -c["overdue"], -c["total"]))
        return {
            "totals": self._algharb_money(total), "customers": customers[:MAX_CUSTOMERS], "count": len(customers),
            "to_remind": sum(1 for c in customers if c["suggested_level"]),
            "level_days": list(level_days), "can_send": self._algharb_can_send(),
            "can_configure": self.env.user.has_group("account.group_account_manager"),
        }

    def algharb_collection_detail(self):
        self.ensure_one()
        partner = self.commercial_partner_id
        today = fields.Date.context_today(self)
        level_days = self.env.company._algharb_level_days()
        moves = self._algharb_open_invoices(partner)
        rows = [self._algharb_invoice_row(m, today, level_days) for m in moves]
        age = ageing([(m.invoice_date_due, abs(m.amount_residual_signed)) for m in moves], today)
        reminders = self.env["algharb.collection.reminder"].search(
            [("partner_id", "=", partner.id), ("company_id", "=", self.env.company.id)], limit=20)
        return {
            "id": partner.id, "name": partner.display_name, "email": partner.email or "", "phone": partner.phone or "",
            "ice": partner.ma_ice or "", "lang": partner.lang or "", **self._algharb_money(age), "invoices": rows,
            "suggested_level": self._algharb_suggested(rows),
            "reminders": [{
                "id": r.id, "date": fields.Datetime.to_string(r.create_date), "level": int(r.level), "amount": r.amount,
                "email": r.email or "", "user": r.create_uid.name, "invoices": r.move_ids.mapped("name"),
                # Only mail administrators may read mail.mail: its delivery state alone is shown.
                "state": r.sudo().mail_id.state or "sent",
            } for r in reminders],
            "level_days": list(level_days), "can_send": self._algharb_can_send(),
        }

    def algharb_collection_send(self, level):
        """Emails the customer the reminder of this level, in the customer's language, listing every overdue invoice."""
        self.ensure_one()
        self._algharb_check_send()
        try:
            level = int(level)
        except (TypeError, ValueError):
            level = 0
        if level not in (1, 2, 3):
            raise UserError(self.env._("Unknown reminder level."))
        partner = self.commercial_partner_id
        if not partner.email:
            raise UserError(self.env._("Add an email address to this customer first."))
        today = fields.Date.context_today(self)
        overdue = self._algharb_open_invoices(partner).filtered(lambda m: days_overdue(m.invoice_date_due, today) > 0)
        if not overdue:
            raise UserError(self.env._("This customer has no overdue invoice."))
        last = max((m.algharb_reminder_date for m in overdue if m.algharb_reminder_date), default=None)
        if last and last == today:
            raise UserError(self.env._("A reminder was already sent to this customer today."))
        lang = partner.lang or self.env.lang
        fmt = lambda d: format_date(self.env, d, lang_code=lang) if d else ""  # noqa: E731
        currency = self.env.company.currency_id
        lines = [{
            "name": m.name, "ref": m.ref or "", "date": fmt(m.invoice_date), "due": fmt(m.invoice_date_due),
            "days": days_overdue(m.invoice_date_due, today),
            "residual": currency.with_context(lang=lang).format(abs(m.amount_residual_signed)) + " " + currency.symbol,
        } for m in overdue]
        amount = sum(abs(m.amount_residual_signed) for m in overdue)
        template = self.env.ref(f"algharb_collection_ma.mail_template_payment_reminder_{level}")
        mail_id = template.with_context(
            algharb_level=level, algharb_lines=lines,
            algharb_total=currency.with_context(lang=lang).format(amount) + " " + currency.symbol,
        ).send_mail(partner.id, force_send=False)
        reminder = self.env["algharb.collection.reminder"].create({
            "partner_id": partner.id, "level": str(level), "move_ids": [fields.Command.set(overdue.ids)],
            "amount": amount, "email": partner.email, "mail_id": mail_id,
        })
        for move in overdue:
            move.write({"algharb_reminder_level": max(move.algharb_reminder_level, level), "algharb_reminder_date": today})
            move.message_post(body=self.env._("Payment reminder (level %(level)s) emailed to %(email)s.",
                                              level=level, email=partner.email))
        return reminder.id

    @api.model
    def algharb_collection_promise(self, move_id, promise_date=None, note=None):
        """Records (or clears, without a date) the payment date a customer promised for an invoice."""
        self._algharb_check_send()
        move = self.env["account.move"].search([
            ("id", "=", int(move_id)), ("company_id", "=", self.env.company.id), ("move_type", "=", "out_invoice"),
        ], limit=1)
        if not move:
            raise UserError(self.env._("Invoice not found."))
        if not promise_date:
            move.write({"algharb_promise_date": False, "algharb_promise_note": False})
            return True
        today = fields.Date.context_today(self)
        day = fields.Date.to_date(promise_date)
        if not promise_is_valid(day, today):
            raise UserError(self.env._("The promised date must be between today and four months from now."))
        move.write({"algharb_promise_date": day, "algharb_promise_note": str(note or "").strip()[:200] or False})
        return True

    @api.model
    def algharb_collection_settings(self, days_1, days_2, days_3):
        if not self.env.user.has_group("account.group_account_manager"):
            raise AccessError(self.env._("Only accounting administrators can change the reminder calendar."))
        try:
            days = check_level_days((days_1, days_2, days_3))
        except (CollectionError, TypeError, ValueError):
            raise UserError(self.env._("Reminder days must be three increasing numbers, the first at least 1.")) from None
        # Accounting administrators may not write the company record itself: the group check above guards these fields.
        self.env.company.sudo().write({
            "algharb_reminder_days_1": days[0], "algharb_reminder_days_2": days[1], "algharb_reminder_days_3": days[2],
        })
        return list(days)
