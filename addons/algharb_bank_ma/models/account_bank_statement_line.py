import base64
import re

from odoo import Command, _, api, fields, models
from odoo.exceptions import UserError

from ..lib.ma_bank_csv import BankCsvError, import_keys, parse

# Write-off targets offered by the reconciliation screen, by account code prefix in the Moroccan chart.
WRITE_OFF_ACCOUNTS = {
    "bank_fees": "61473",  # Frais et commissions sur services bancaires
}


def _squash(text):
    return re.sub(r"[^0-9a-z]", "", (text or "").lower())


class AccountBankStatementLine(models.Model):
    _inherit = "account.bank.statement.line"

    algharb_import_key = fields.Char(
        string="Import Key", index=True, copy=False, readonly=True,
        help="Fingerprint of the bank file row this line was imported from; importing it again adds nothing.",
    )

    # ------------------------------------------------------------------ import
    def _algharb_csv_error(self, error):
        messages = {
            "encoding": _("The file encoding is not supported. Export it again as CSV (UTF-8 or Windows)."),
            "header": _("No header row with a date, a label and an amount (or debit and credit) was found."),
            "empty": _("The file has no bank operation."),
            "amount": _("An amount could not be read: %s", error),
        }
        return UserError(messages.get(error.code, str(error)))

    @api.model
    def algharb_import_csv(self, journal_id, content, filename=""):
        """Imports a bank CSV export (base64) into a bank journal.
        Rows already imported are skipped. Returns {"created": n, "skipped": n}."""
        journal = self.env["account.journal"].browse(journal_id).exists()
        if not journal or journal.type not in ("bank", "cash"):
            raise UserError(_("Choose a bank or cash journal."))
        try:
            rows = parse(base64.b64decode(content or b""))
        except BankCsvError as error:
            raise self._algharb_csv_error(error) from None
        keys = import_keys(journal.id, rows)
        existing = set(self.search([
            ("journal_id", "=", journal.id), ("algharb_import_key", "in", keys),
        ]).mapped("algharb_import_key"))
        vals = [{
            "journal_id": journal.id,
            "date": row.date,
            "payment_ref": row.label,
            "amount": float(row.amount),
            "algharb_import_key": key,
            **({"transaction_details": {"ref": row.ref}} if row.ref else {}),
        } for row, key in zip(rows, keys) if key not in existing]
        if vals:
            self.create(vals)
        return {"created": len(vals), "skipped": len(rows) - len(vals), "file": filename}

    # ------------------------------------------------------------------ matching
    def _algharb_check_open(self):
        self.ensure_one()
        company_currency = self.company_id.currency_id
        if (self.journal_id.currency_id and self.journal_id.currency_id != company_currency) or self.foreign_currency_id:
            raise UserError(_("Only operations in the company currency can be reconciled here."))
        if self.is_reconciled:
            raise UserError(_("This bank operation is already reconciled."))

    def _algharb_candidate_domain(self):
        incoming = self.amount > 0
        return self._get_default_amls_matching_domain() + [
            ("account_id.account_type", "in", ("asset_receivable", "liability_payable")),
            ("amount_residual", ">" if incoming else "<", 0),
        ]

    def _algharb_score(self, aml):
        label = _squash(self.payment_ref) + _squash((self.transaction_details or {}).get("ref") if isinstance(self.transaction_details, dict) else "")
        score = 0
        if self.company_id.currency_id.is_zero(abs(aml.amount_residual) - abs(self.amount_residual or self.amount)):
            score += 50
        move = aml.move_id
        for text in (move.name, move.ref, move.payment_reference):
            token = _squash(text)
            if len(token) >= 4 and token in label:
                score += 40
                break
        if self.partner_id and aml.partner_id.commercial_partner_id == self.partner_id.commercial_partner_id:
            score += 30
        elif aml.partner_id:
            words = [_squash(w) for w in aml.partner_id.commercial_partner_id.name.split() if len(_squash(w)) >= 4
                     and _squash(w) not in ("sarl", "sarlau", "societe", "group", "groupe", "maroc")]
            if words and any(w in label for w in words):
                score += 20 * sum(w in label for w in words) // len(words) + 5
        return score

    def _algharb_candidate_vals(self, aml, score):
        move = aml.move_id
        return {
            "id": aml.id,
            "move_id": move.id,
            "move_name": move.name,
            "move_type": move.move_type,
            "ref": move.ref or "",
            "partner": aml.partner_id.commercial_partner_id.display_name or "",
            "date": fields.Date.to_string(move.invoice_date or move.date),
            "due": fields.Date.to_string(aml.date_maturity) if aml.date_maturity else False,
            "residual": abs(aml.amount_residual),
            "score": score,
        }

    def algharb_candidates(self, query="", limit=5):
        """Open invoices, bills and refunds that this bank operation could settle, best first.
        Without a query only likely matches are returned; with one, everything matching the text."""
        self.ensure_one()
        domain = self._algharb_candidate_domain()
        query = (query or "").strip()[:100]
        if query:
            domain += ["|", "|", "|", ("move_id.name", "ilike", query), ("move_id.ref", "ilike", query),
                       ("partner_id.commercial_partner_id.name", "ilike", query), ("move_id.payment_reference", "ilike", query)]
        amls = self.env["account.move.line"].search(domain, order="date_maturity, id", limit=200)
        scored = [(self._algharb_score(aml), aml) for aml in amls]
        if not query:
            # A sure match (amount and number/partner) hides the weaker partner-only guesses.
            best = max((score for score, _aml in scored), default=0)
            scored = [s for s in scored if s[0] > 0 and (best < 90 or s[0] >= 50)]
        scored.sort(key=lambda s: (-s[0], s[1].date_maturity or s[1].date, s[1].id))
        return [self._algharb_candidate_vals(aml, score) for score, aml in scored[:limit]]

    def _algharb_replace_suspense(self, counterparts):
        """Swaps the suspense line for `counterparts` (list of (vals, aml_to_reconcile or None)).
        What is left of the amount stays on the suspense account."""
        self.ensure_one()
        _liquidity, suspense, _other = self._seek_for_lines()
        currency = self.company_id.currency_id
        open_balance = sum(suspense.mapped("balance"))
        if currency.is_zero(open_balance):
            raise UserError(_("Nothing is left to reconcile on this bank operation."))
        vals_list = []
        for vals, _aml in counterparts:
            balance = currency.round(vals.pop("balance"))
            vals_list.append({
                **vals, "move_id": self.move_id.id, "currency_id": currency.id, "amount_currency": balance,
                "debit": max(balance, 0.0), "credit": max(-balance, 0.0),
            })
        leftover = currency.round(open_balance - sum(v["amount_currency"] for v in vals_list))
        if not currency.is_zero(leftover):
            vals_list.append({
                "name": self.payment_ref, "move_id": self.move_id.id, "account_id": self.journal_id.suspense_account_id.id,
                "partner_id": self.partner_id.id, "currency_id": currency.id, "amount_currency": leftover,
                "debit": max(leftover, 0.0), "credit": max(-leftover, 0.0),
            })
        before = self.move_id.line_ids
        self.with_context(force_delete=True, skip_readonly_check=True).write({
            "checked": self.move_id._is_user_able_to_review(),
            "line_ids": [Command.delete(line.id) for line in suspense] + [Command.create(v) for v in vals_list],
        })
        created = (self.move_id.line_ids - before).sorted("id")
        for line, (_vals, aml) in zip(created, counterparts):
            if aml:
                (line + aml).reconcile()

    def algharb_reconcile(self, aml_ids):
        """Settles the open invoices/bills `aml_ids` (their receivable or payable lines) with this bank operation,
        in the given order, up to the operation's amount."""
        self.ensure_one()
        self._algharb_check_open()
        amls = self.env["account.move.line"].browse(aml_ids).exists()
        amls = amls.filtered_domain(self._algharb_candidate_domain())
        if not amls or len(amls) != len(set(aml_ids)):
            raise UserError(_("These entries cannot be matched with this bank operation."))
        _liquidity, suspense, _other = self._seek_for_lines()
        currency = self.company_id.currency_id
        remaining = sum(suspense.mapped("balance"))  # opposite sign of the open items it settles
        counterparts = []
        for aml in amls.sorted(lambda a: aml_ids.index(a.id)):
            if currency.is_zero(remaining):
                break
            take = -aml.amount_residual
            if abs(take) > abs(remaining):
                take = remaining
            counterparts.append(({
                "name": self.payment_ref or aml.move_id.name, "account_id": aml.account_id.id,
                "partner_id": aml.partner_id.id, "balance": take,
            }, aml))
            remaining -= take
        self._algharb_replace_suspense(counterparts)
        return True

    def algharb_write_off(self, kind="bank_fees"):
        """Books the whole open amount of the operation on a standard account (bank fees...)."""
        self.ensure_one()
        self._algharb_check_open()
        prefix = WRITE_OFF_ACCOUNTS.get(kind)
        account = prefix and self.env["account.account"].search([
            *self.env["account.account"]._check_company_domain(self.company_id),
            ("code", "=like", f"{prefix}%"), ("active", "=", True),
        ], order="code", limit=1)
        if not account:
            raise UserError(_("No account %s in the chart of accounts.", prefix or kind))
        _liquidity, suspense, _other = self._seek_for_lines()
        self._algharb_replace_suspense([({
            "name": self.payment_ref, "account_id": account.id, "partner_id": self.partner_id.id,
            "balance": sum(suspense.mapped("balance")),
        }, None)])
        return True

    def algharb_undo(self):
        self.action_undo_reconciliation()
        return True

    # ------------------------------------------------------------------ screen data
    @api.model
    def algharb_reconcile_overview(self, journal_id, limit=30):
        """Everything the frontend reconciliation screen shows for one journal, in one call."""
        journal = self.env["account.journal"].browse(journal_id).exists()
        if not journal:
            return {"open": [], "done": [], "open_count": 0}
        base = [("journal_id", "=", journal.id)]
        open_lines = self.search(base + [("is_reconciled", "=", False)], order="date, id", limit=limit)
        done_lines = self.search(base + [("is_reconciled", "=", True)], order="date desc, id desc", limit=10)

        def line_vals(line):
            return {
                "id": line.id, "date": fields.Date.to_string(line.date), "label": line.payment_ref or "",
                "amount": line.amount, "residual": abs(line.amount_residual) if not line.is_reconciled else 0.0,
                "partner": line.partner_id.display_name or "",
                "matched": [m.name for m in line.line_ids.matched_debit_ids.debit_move_id.move_id
                            | line.line_ids.matched_credit_ids.credit_move_id.move_id if m != line.move_id],
                "other": [a.code for a in line._seek_for_lines()[2].account_id
                          if a.account_type not in ("asset_receivable", "liability_payable")],
            }

        return {
            "open_count": self.search_count(base + [("is_reconciled", "=", False)]),
            "open": [{**line_vals(line), "candidates": line.algharb_candidates()} for line in open_lines],
            "done": [line_vals(line) for line in done_lines],
        }
