from datetime import timedelta

from odoo import fields, models
from odoo.exceptions import UserError
from odoo.tools import formataddr

REMIND_EVERY_DAYS = 7


class ResPartner(models.Model):
    _inherit = "res.partner"

    algharb_school_reminded_on = fields.Date(string="Last School Fee Reminder", copy=False)

    def _algharb_school_statement(self, date_from=None, date_to=None):
        """A family's account: opening balance, then invoices, credit notes and payments with the running balance."""
        self.ensure_one()
        company = self.env.company
        date_to = date_to or fields.Date.context_today(self)
        base = [("company_id", "=", company.id), ("partner_id", "=", self.id), ("parent_state", "=", "posted"),
                ("account_id.account_type", "=", "asset_receivable")]
        Line = self.env["account.move.line"]
        opening = sum(Line.search(base + [("date", "<", date_from)]).mapped("balance")) if date_from else 0.0
        domain = base + [("date", "<=", date_to)] + ([("date", ">=", date_from)] if date_from else [])
        rows, balance = [], opening
        for line in Line.search(domain, order="date, move_id, id"):
            balance += line.balance
            move = line.move_id
            if move.move_type == "out_invoice":
                label = move.invoice_origin or move.name
            elif move.move_type == "out_refund" and move.reversed_entry_id:
                label = self.env._("Credit note on %s", move.reversed_entry_id.name)
            elif move.origin_payment_id:
                label = move.origin_payment_id.memo or move.name
            else:
                label = line.name or move.ref or move.name
            rows.append({"date": line.date, "ref": move.name, "label": label,
                         "debit": line.debit, "credit": line.credit, "balance": balance})
        return {"date_from": date_from, "date_to": date_to, "opening": opening, "rows": rows, "closing": balance,
                "currency": company.currency_id}

    def _algharb_school_overdue(self):
        self.ensure_one()
        today = fields.Date.context_today(self)
        lines = self.env["account.move.line"].search([
            ("company_id", "=", self.env.company.id), ("partner_id", "=", self.id), ("parent_state", "=", "posted"),
            ("account_id.account_type", "=", "asset_receivable"), ("reconciled", "=", False)])
        due = sum(lines.mapped("amount_residual"))
        late = sum(l.amount_residual for l in lines if l.amount_residual > 0 and (l.date_maturity or l.date) < today)
        return due, min(late, due), lines.filtered(lambda l: l.amount_residual > 0).move_id

    def _algharb_school_remind(self, force=False):
        """Emails each family a reminder of the fees overdue, in its language, with its statement attached.
        Skipped without email, without overdue fees, or when reminded in the last 7 days (unless forced).
        Returns {"sent": [...], "skipped": [(partner, reason)]}."""
        today = fields.Date.context_today(self)
        company = self.env.company
        if not company.email:
            raise UserError(self.env._("Set your school's email address in Settings first."))
        sent, skipped = self.browse(), []
        for partner in self:
            due, late, moves = partner._algharb_school_overdue()
            if late <= 0:
                skipped.append((partner, "nothing_overdue"))
                continue
            contact = partner._algharb_reminder_contact()
            if not contact["email"]:
                skipped.append((partner, "no_email"))
                continue
            if not force and partner.algharb_school_reminded_on and partner.algharb_school_reminded_on > today - timedelta(days=REMIND_EVERY_DAYS):
                skipped.append((partner, "recent"))
                continue
            lang = partner.lang or self.env.lang
            env = self.with_context(lang=lang).env
            children = env["algharb.student"].search([("guardian_id", "=", partner.id), ("state", "=", "enrolled")])
            body = env["ir.qweb"]._render("algharb_school_ma.mail_fee_reminder", {
                "partner": partner.with_context(lang=lang), "contact": contact, "company": company, "children": children,
                "rows": partner._algharb_school_late_rows(lang),
                "late": late, "due": due, "currency": company.currency_id,
                "rtl": lang.startswith("ar"), "lang": lang,
            })
            pdf, _t = env["ir.actions.report"]._render_qweb_pdf("algharb_school_ma.action_report_family_statement", partner.ids)
            attachment = env["ir.attachment"].sudo().create({
                "name": env._("Statement - %s.pdf", partner.name), "raw": pdf, "mimetype": "application/pdf",
                "res_model": "res.partner", "res_id": partner.id,
            })
            # Queued: Odoo's outgoing mail cron sends it.
            env["mail.mail"].sudo().create({
                "subject": env._("%(school)s: school fees to settle", school=company.name),
                "body_html": body, "email_from": company.email_formatted, "email_to": formataddr((contact["name"], contact["email"])),
                "attachment_ids": [(4, attachment.id)], "model": "res.partner", "res_id": partner.id,
                "auto_delete": False,
            })
            partner.message_post(body=env._("School fee reminder emailed (%s overdue).", company.currency_id.format(late)),
                                 attachment_ids=attachment.ids)
            partner.sudo().algharb_school_reminded_on = today
            self.env["algharb.school.reminder"].create({"guardian_id": partner.id, "channel": "email", "amount": late})
            sent |= partner
        return {"sent": sent, "skipped": skipped}
