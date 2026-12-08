import base64
import binascii
from collections import defaultdict
from datetime import timedelta

from odoo import _, api, fields, models
from odoo.exceptions import AccessError, UserError
from odoo.fields import Command

from ..lib import ma_import
from .algharb_import import FILE_ERRORS, MAX_BYTES

MANAGER_GROUP = "account.group_account_manager"


class AlgharbOpening(models.AbstractModel):
    """Opening balances when a company starts on the ERP: one balanced entry, dated the day before the start.

    The trial balance gives every account's balance. The unpaid invoices and bills, when given, replace the
    customer and supplier account lines by one line per document and partner, so later payments can be matched
    with them. Any difference goes to the unaffected earnings account, as in Odoo's own opening balance.
    """
    _name = "algharb.opening"
    _description = "Opening balances"

    # ------------------------------------------------------------------ reading
    def _parse(self, kind, file):
        if not file:
            return None
        try:
            data = base64.b64decode(file.get("data_b64") or "", validate=True)
        except (binascii.Error, ValueError):
            raise UserError("file_unreadable")
        if len(data) > MAX_BYTES:
            raise UserError("file_too_large")
        try:
            return ma_import.parse(kind, file.get("filename") or "", data)
        except ValueError as exc:
            raise UserError(str(exc) if str(exc) in FILE_ERRORS else "file_unreadable")

    def _accounts(self):
        Account = self.env["account.account"].with_company(self.env.company)
        accounts = Account.search(Account._check_company_domain(self.env.company))
        return {a.code: a for a in accounts}

    def _find_account(self, code, by_code):
        """Exact code; then the same code written longer or shorter ('5141', '51410000' -> 514100); then, for a
        4-digit account of the Moroccan plan ('3421'), its usual sub-account: the company's default customer or
        supplier account, else the first one. The preview shows which account was chosen."""
        if code in by_code:
            return by_code[code]
        short = code.rstrip("0")
        same = [a for c, a in by_code.items() if c.rstrip("0") == short]
        if len(same) == 1:
            return same[0]
        if len(code) > 6 and code[:6] in by_code and not code[6:].strip("0"):
            return by_code[code[:6]]
        under = sorted((a for c, a in by_code.items() if c.startswith(short)), key=lambda a: a.code)
        if not under or len(short) < 4:
            return None
        partner = self.env.company.partner_id.with_company(self.env.company)
        for default in (partner.property_account_receivable_id, partner.property_account_payable_id):
            if default in under:
                return default
        return under[0]

    def _receivable_payable(self, account):
        return account.account_type in ("asset_receivable", "liability_payable")

    def _partner(self, values, create=False):
        Import = self.env["algharb.import"]
        partner = Import._algharb_find_contact({"ice": values["ice"], "name": values["partner"]})
        if partner or not create:
            return partner
        return self.env["res.partner"].create({
            "name": values["partner"], "ma_ice": values["ice"] or False, "is_company": True,
            "country_id": self.env.ref("base.ma").id,
            "customer_rank" if values["role"] == "customer" else "supplier_rank": 1,
        })

    def _existing(self):
        move = self.env.company.account_opening_move_id
        if not move:
            return False, False
        locked = any(line.reconciled or line.matched_debit_ids or line.matched_credit_ids for line in move.line_ids)
        return move, locked

    # ------------------------------------------------------------------ preview
    def _analyse(self, start_date, balances_file, items_file):
        start = fields.Date.to_date(start_date)
        if not start:
            raise UserError("date")
        balances, items = self._parse("balances", balances_file), self._parse("items", items_file)
        if not balances and not items:
            raise UserError("no_file")
        company = self.env.company
        currency = company.currency_id
        by_code = self._accounts()
        lines = []  # (row, account, partner_values, debit, credit)
        totals = defaultdict(float)  # trial balance of receivable / payable accounts, to check against the items

        for row in (balances or {}).get("rows", []):
            values = row["values"]
            account = self._find_account(values["code"], by_code) if not row["errors"] else None
            if not row["errors"] and not account:
                row["errors"].append("account")
            if account:
                row["account"] = {"id": account.id, "code": account.code, "name": account.name}
                if getattr(account, "deprecated", False) or not account.active:
                    row["errors"].append("account_inactive")
            if row["errors"]:
                row["action"] = "error"
            elif not (values["debit"] or values["credit"]):
                row["action"] = "skip"
            elif items and self._receivable_payable(account):
                row["action"] = "detail"  # replaced by the unpaid documents
                totals[account.account_type] += values["debit"] - values["credit"]
            else:
                row["action"] = "line"
                lines.append((account, values["label"], values["debit"], values["credit"], None))

        detail = defaultdict(float)
        for row in (items or {}).get("rows", []):
            values = row["values"]
            if not row["errors"]:
                partner = self._partner(values)
                row["action"] = "line" if partner else "create"
                if partner:
                    row["partner"] = {"id": partner.id, "name": partner.display_name}
                elif not values["partner"]:
                    row["errors"].append("not_found")
            if row["errors"]:
                row["action"] = "error"
                continue
            kind = "asset_receivable" if values["role"] == "customer" else "liability_payable"
            amount = values["amount"] if values["role"] == "customer" else -values["amount"]
            detail[kind] += amount
            lines.append((None, values["ref"], max(amount, 0.0), max(-amount, 0.0), values))

        checks = []
        if balances and items:
            for kind in ("asset_receivable", "liability_payable"):
                if currency.compare_amounts(totals[kind], detail[kind]):
                    checks.append({"kind": kind, "balance": round(totals[kind], 2), "detail": round(detail[kind], 2)})

        debit = currency.round(sum(line[2] for line in lines))
        credit = currency.round(sum(line[3] for line in lines))
        errors = sum(1 for part in (balances, items) if part for r in part["rows"] if r["action"] == "error")
        existing, locked = self._existing()
        summary = {
            "date": fields.Date.to_string(start - timedelta(days=1)),
            "debit": debit, "credit": credit, "difference": currency.round(debit - credit),
            "balancing_account": company.get_unaffected_earnings_account().display_name,
            "checks": checks, "errors": errors, "lines": len(lines),
            "existing": existing.name if existing else False, "locked": bool(locked),
            "can_import": self.env.user.has_group(MANAGER_GROUP),
        }
        return {"balances": balances, "items": items, "summary": summary}, lines

    @api.model
    def algharb_opening_preview(self, start_date, balances_file=None, items_file=None):
        """What the opening entry would contain, without writing anything."""
        result, _lines = self._analyse(start_date, balances_file, items_file)
        return result

    # ------------------------------------------------------------------ writing
    @api.model
    def algharb_opening_apply(self, start_date, balances_file=None, items_file=None):
        if not self.env.user.has_group(MANAGER_GROUP):
            raise AccessError(_("Only accounting administrators can record the opening balances."))
        result, lines = self._analyse(start_date, balances_file, items_file)
        summary = result["summary"]
        if summary["errors"]:
            raise UserError(_("Fix the rows with errors first."))
        if summary["checks"]:
            raise UserError(_("The unpaid invoices and bills do not add up to the customer and supplier balances."))
        if not lines:
            raise UserError(_("There is nothing to record."))
        if summary["locked"]:
            raise UserError(_("The opening entry %s already has payments matched with it: it cannot be replaced.", summary["existing"]))

        company = self.env.company
        currency = company.currency_id
        existing = company.account_opening_move_id
        if existing:
            if existing.state == "posted":
                existing.button_draft()
            existing.line_ids.unlink()
        company.sudo().account_opening_date = fields.Date.to_date(start_date)
        moves_vals = company._get_default_opening_move_values()

        commands = []
        for account, label, debit, credit, item in lines:
            vals = {"name": label or _("Opening balance"), "debit": debit, "credit": credit}
            if item:
                partner = self._partner(item, create=True).with_company(company)
                account = partner.property_account_receivable_id if item["role"] == "customer" else partner.property_account_payable_id
                vals.update(partner_id=partner.id, date_maturity=item["due"] or moves_vals["date"])
                vals["name"] = " ".join(filter(None, [item["ref"], _("of %s", item["date"]) if item["date"] else ""])) or _("Opening balance")
            vals["account_id"] = account.id
            commands.append(Command.create(vals))
        difference = currency.round(summary["debit"] - summary["credit"])
        if not currency.is_zero(difference):
            commands.append(Command.create({
                "name": _("Automatic Balancing Line"), "account_id": company.get_unaffected_earnings_account().id,
                "debit": max(-difference, 0.0), "credit": max(difference, 0.0),
            }))
        if existing:
            existing.write({"date": moves_vals["date"], "journal_id": moves_vals["journal_id"], "line_ids": commands})
            move = existing
        else:
            move = self.env["account.move"].create({**moves_vals, "line_ids": commands})
            company.sudo().account_opening_move_id = move
        move.action_post()
        return {"id": move.id, "name": move.name, "date": fields.Date.to_string(move.date),
                "debit": summary["debit"], "credit": summary["credit"], "difference": difference,
                "lines": len(move.line_ids)}
