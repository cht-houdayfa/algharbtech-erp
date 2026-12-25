import logging
from collections import defaultdict

from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError
from odoo.tools.misc import format_date

from ..lib.collection import (BUCKETS, CollectionError, ageing, bucket, check_level_days, customer_level, days_overdue, net_overdue,
                              next_level, promise_is_valid)

_logger = logging.getLogger(__name__)
MAX_CUSTOMERS = 200
MAX_INVOICES = 200
AUTO_LIMIT = 200  # automatic reminders sent per company and run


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
    def _algharb_open_credits(self, partner=None):
        """Receivable lines in the customer's favour not yet matched with an invoice: open credit notes and payments."""
        domain = [
            ("company_id", "=", self.env.company.id), ("account_id.account_type", "=", "asset_receivable"),
            ("parent_state", "=", "posted"), ("reconciled", "=", False), ("amount_residual", "<", 0),
            ("partner_id", "!=", False),
        ]
        if partner:
            domain.append(("partner_id", "child_of", partner.id))
        return self.env["account.move.line"].search(domain, order="date, id")

    @staticmethod
    def _algharb_credit_row(line):
        move = line.move_id
        return {
            "id": move.id, "name": move.name, "ref": move.ref or (line.name if line.name != move.name else "") or "",
            "date": _iso(line.date), "kind": "refund" if move.move_type == "out_refund" else "payment",
            "amount": abs(line.amount_residual),
        }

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
    def _algharb_suggested(rows, overdue, credits):
        return customer_level([r["next_level"] for r in rows], overdue, credits)

    @api.model
    def _algharb_flags(self):
        company = self.env.company
        return {"auto": company.algharb_reminder_auto, "attach_pdf": company.algharb_reminder_attach_pdf}

    # ------------------------------------------------------------------ API
    @api.model
    def algharb_collection_overview(self):
        today = fields.Date.context_today(self)
        level_days = self.env.company._algharb_level_days()
        by_partner = defaultdict(list)
        for move in self._algharb_open_invoices():
            by_partner[move.commercial_partner_id].append(move)
        credits_by_partner = defaultdict(float)
        for line in self._algharb_open_credits():
            credits_by_partner[line.partner_id.commercial_partner_id] += abs(line.amount_residual)
        total = ageing([], today)
        total_credits = 0.0
        customers = []
        for partner, moves in by_partner.items():
            age = ageing([(m.invoice_date_due, abs(m.amount_residual_signed)) for m in moves], today)
            for b in BUCKETS:
                total.buckets[b] += age.buckets[b]
            total.total += age.total
            total.overdue += age.overdue
            total.oldest_days = max(total.oldest_days, age.oldest_days)
            credits = credits_by_partner.get(partner, 0.0)
            total_credits += credits
            rows = [self._algharb_invoice_row(m, today, level_days) for m in moves]
            promises = [m.algharb_promise_date for m in moves if m.algharb_promise_date and m.algharb_promise_date >= today]
            customers.append({
                "id": partner.id, "name": partner.display_name, "email": partner.email or "",
                "invoices": len(moves), **self._algharb_money(age),
                "credits": credits, "net_overdue": float(net_overdue(age.overdue, credits)),
                "level": max(m.algharb_reminder_level for m in moves),
                "last_reminder": _iso(max((m.algharb_reminder_date for m in moves if m.algharb_reminder_date), default=False)),
                "promise_date": _iso(min(promises)) if promises else False,
                "suggested_level": self._algharb_suggested(rows, age.overdue, credits),
            })
        customers.sort(key=lambda c: (c["suggested_level"] is None, -c["overdue"], -c["total"]))
        return {
            "totals": {**self._algharb_money(total), "credits": total_credits,
                       "net_overdue": float(net_overdue(total.overdue, total_credits))},
            "customers": customers[:MAX_CUSTOMERS], "count": len(customers),
            "to_remind": sum(1 for c in customers if c["suggested_level"]),
            "level_days": list(level_days), "can_send": self._algharb_can_send(),
            "can_configure": self.env.user.has_group("account.group_account_manager"), **self._algharb_flags(),
        }

    @api.model
    def algharb_collection_bucket(self, name):
        """The open invoices behind one ageing bracket of the overview, oldest due date first."""
        if name not in BUCKETS:
            raise UserError(self.env._("Unknown ageing bracket."))
        today = fields.Date.context_today(self)
        level_days = self.env.company._algharb_level_days()
        moves = self._algharb_open_invoices().filtered(lambda m: bucket(days_overdue(m.invoice_date_due, today)) == name)
        return {
            "bucket": name, "count": len(moves), "total": sum(abs(m.amount_residual_signed) for m in moves),
            "invoices": [{
                **self._algharb_invoice_row(m, today, level_days),
                "customer_id": m.commercial_partner_id.id, "customer": m.commercial_partner_id.display_name,
            } for m in moves[:MAX_INVOICES]],
        }

    def algharb_collection_detail(self):
        self.ensure_one()
        partner = self.commercial_partner_id
        today = fields.Date.context_today(self)
        level_days = self.env.company._algharb_level_days()
        moves = self._algharb_open_invoices(partner)
        rows = [self._algharb_invoice_row(m, today, level_days) for m in moves]
        age = ageing([(m.invoice_date_due, abs(m.amount_residual_signed)) for m in moves], today)
        credit_rows = [self._algharb_credit_row(line) for line in self._algharb_open_credits(partner)]
        credits = sum(c["amount"] for c in credit_rows)
        reminders = self.env["algharb.collection.reminder"].search(
            [("partner_id", "=", partner.id), ("company_id", "=", self.env.company.id)], limit=20)
        return {
            "id": partner.id, "name": partner.display_name, "email": partner.email or "", "phone": partner.phone or "",
            "ice": partner.ma_ice or "", "lang": partner.lang or "", **self._algharb_money(age), "invoices": rows,
            "credits": credits, "credit_lines": credit_rows, "net_overdue": float(net_overdue(age.overdue, credits)),
            "suggested_level": self._algharb_suggested(rows, age.overdue, credits),
            "reminders": [{
                "id": r.id, "date": fields.Datetime.to_string(r.create_date), "level": int(r.level), "amount": r.amount,
                "email": r.email or "", "user": r.create_uid.name, "invoices": r.move_ids.mapped("name"),
                "auto": r.auto, "credits": r.credits, "pdf": r.pdf_count,
                # Only mail administrators may read mail.mail: its delivery state alone is shown.
                "state": r.sudo().mail_id.state or "sent",
            } for r in reminders],
            "level_days": list(level_days), "can_send": self._algharb_can_send(), **self._algharb_flags(),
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
        return self._algharb_send_reminder(self.commercial_partner_id, level).id

    @api.model
    def _algharb_invoice_pdfs(self, moves, reminder):
        """PDF of each invoice, attached to the reminder: the PDF already sent to the customer when there is one,
        otherwise freshly printed. A printing failure (no PDF engine on the server) leaves the invoice out."""
        attachments = self.env["ir.attachment"]
        for move in moves:
            if move.invoice_pdf_report_id:
                attachments |= move.invoice_pdf_report_id
                continue
            try:
                with self.env.cr.savepoint():
                    content, _type = self.env["ir.actions.report"]._render_qweb_pdf("account.account_invoices", move.ids)
            except Exception:  # noqa: BLE001 - the reminder still goes out without this PDF
                _logger.warning("Payment reminder: could not print invoice %s", move.name, exc_info=True)
                continue
            # The reminder log is read-only to billing users: the PDF copy is stored as the system.
            attachments |= self.env["ir.attachment"].sudo().create({
                "name": move._get_invoice_report_filename(), "raw": content, "mimetype": "application/pdf",
                "res_model": reminder._name, "res_id": reminder.id,
            })
        return attachments

    @api.model
    def _algharb_send_reminder(self, partner, level, auto=False):
        if not partner.email:
            raise UserError(self.env._("Add an email address to this customer first."))
        company = self.env.company
        today = fields.Date.context_today(self)
        overdue = self._algharb_open_invoices(partner).filtered(lambda m: days_overdue(m.invoice_date_due, today) > 0)
        if not overdue:
            raise UserError(self.env._("This customer has no overdue invoice."))
        last = max((m.algharb_reminder_date for m in overdue if m.algharb_reminder_date), default=None)
        if last and last == today:
            raise UserError(self.env._("A reminder was already sent to this customer today."))
        credit_lines = self._algharb_open_credits(partner)
        amount = sum(abs(m.amount_residual_signed) for m in overdue)
        credits = sum(abs(line.amount_residual) for line in credit_lines)
        net = float(net_overdue(amount, credits))
        if net <= 0:
            raise UserError(self.env._(
                "Open credit notes and payments already cover the overdue amount: match them with the invoices first."))
        lang = partner.lang or self.env.lang
        currency = company.currency_id
        fmt = lambda d: format_date(self.env, d, lang_code=lang) if d else ""  # noqa: E731
        money = lambda n: currency.with_context(lang=lang).format(n)  # noqa: E731  (symbol included)
        lines = [{
            "name": m.name, "ref": m.ref or "", "date": fmt(m.invoice_date), "due": fmt(m.invoice_date_due),
            "days": days_overdue(m.invoice_date_due, today), "residual": money(abs(m.amount_residual_signed)),
        } for m in overdue]
        credit_rows = [{
            "name": line.move_id.name, "date": fmt(line.date), "refund": line.move_id.move_type == "out_refund",
            "amount": money(abs(line.amount_residual)),
        } for line in credit_lines]
        reminder = self.env["algharb.collection.reminder"].create({
            "partner_id": partner.id, "level": str(level), "move_ids": [fields.Command.set(overdue.ids)],
            "amount": net, "credits": credits, "email": partner.email, "auto": auto,
        })
        attachments = self._algharb_invoice_pdfs(overdue, reminder) if company.algharb_reminder_attach_pdf else None
        # Sent on behalf of the user, or of the company when the daily run sends it.
        sender = company if auto else self.env.user
        template = self.env.ref(f"algharb_collection_ma.mail_template_payment_reminder_{level}")
        mail_id = template.with_context(
            algharb_level=level, algharb_lines=lines, algharb_credits=credit_rows, algharb_attached=bool(attachments), algharb_total=money(amount),
            algharb_credit_total=money(credits), algharb_net=money(net), algharb_company=company.name,
            # The daily run signs as the department, in the customer's language; the company name follows.
            algharb_signature=self.with_context(lang=lang).env._("Accounts Receivable") if auto else self.env.user.name,
            algharb_email_from=sender.email_formatted or company.email_formatted,
        ).send_mail(partner.id, force_send=False, email_values={
            "attachment_ids": [fields.Command.link(a.id) for a in attachments or []],
        })
        # The log is read-only to billing users once created: completing the record just made is done as the system.
        reminder.sudo().write({"mail_id": mail_id, "pdf_count": len(attachments or [])})
        for move in overdue:
            move.write({"algharb_reminder_level": max(move.algharb_reminder_level, level), "algharb_reminder_date": today})
            body = (self.env._("Automatic payment reminder (level %(level)s) emailed to %(email)s.", level=level, email=partner.email)
                    if auto else
                    self.env._("Payment reminder (level %(level)s) emailed to %(email)s.", level=level, email=partner.email))
            move.message_post(body=body)
        return reminder

    @api.model
    def _algharb_auto_send(self, limit=AUTO_LIMIT):
        """Sends, for the current company, every reminder now due to a customer with an email address.
        Returns (sent, skipped without email)."""
        today = fields.Date.context_today(self)
        level_days = self.env.company._algharb_level_days()
        by_partner = defaultdict(lambda: self.env["account.move"])
        for move in self._algharb_open_invoices():
            by_partner[move.commercial_partner_id] |= move
        sent = no_email = 0
        for partner, moves in by_partner.items():
            if sent >= limit:
                break
            rows = [self._algharb_invoice_row(m, today, level_days) for m in moves]
            overdue = sum(r["residual"] for r in rows if r["days_overdue"] > 0)
            credits = sum(abs(line.amount_residual) for line in self._algharb_open_credits(partner))
            level = self._algharb_suggested(rows, overdue, credits)
            if not level:
                continue
            if not partner.email:
                no_email += 1
                continue
            try:
                with self.env.cr.savepoint():
                    self._algharb_send_reminder(partner, level, auto=True)
                sent += 1
            except UserError as e:
                _logger.info("Automatic payment reminder to %s skipped: %s", partner.display_name, e)
        return sent, no_email

    @api.model
    def _algharb_cron_send_reminders(self):
        """Daily run: automatic reminders for the companies that turned them on."""
        for company in self.env["res.company"].sudo().search([("algharb_reminder_auto", "=", True)]):
            partners = self.sudo().with_company(company).with_context(allowed_company_ids=company.ids)
            sent, no_email = partners._algharb_auto_send()
            _logger.info("Automatic payment reminders for %s: %s sent, %s customers without email",
                         company.name, sent, no_email)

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
    def algharb_collection_settings(self, days_1, days_2, days_3, auto=None, attach_pdf=None):
        if not self.env.user.has_group("account.group_account_manager"):
            raise AccessError(self.env._("Only accounting administrators can change the reminder calendar."))
        try:
            days = check_level_days((days_1, days_2, days_3))
        except (CollectionError, TypeError, ValueError):
            raise UserError(self.env._("Reminder days must be three increasing numbers, the first at least 1.")) from None
        # Accounting administrators may not write the company record itself: the group check above guards these fields.
        values = {"algharb_reminder_days_1": days[0], "algharb_reminder_days_2": days[1], "algharb_reminder_days_3": days[2]}
        if auto is not None:
            values["algharb_reminder_auto"] = bool(auto)
        if attach_pdf is not None:
            values["algharb_reminder_attach_pdf"] = bool(attach_pdf)
        self.env.company.sudo().write(values)
        return {"level_days": list(days), **self._algharb_flags()}
