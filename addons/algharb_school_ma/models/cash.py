from datetime import timedelta

from odoo import api, fields, models
from odoo.exceptions import UserError
from odoo.tools import format_date

from ..lib.cash import DENOMINATIONS, clean_counts, count_total
from .school_api import _date, _ds, _num

# Moroccan chart: the account of each small expense; "other" waits on 3497 for the accountant to sort it.
EXPENSE_CODES = {"office": "61254", "cleaning": "61252", "repairs": "61332", "transport": "61428", "phone": "61451",
                 "reception": "61436", "other": "3497"}
CATEGORIES = [("office", "Office supplies"), ("cleaning", "Cleaning and upkeep"), ("repairs", "Small repairs"),
              ("transport", "Transport"), ("phone", "Post and telephone"), ("reception", "Hospitality"), ("other", "Other")]
TYPED = ("expense", "deposit", "topup")  # movements typed on the register's page


class AccountJournal(models.Model):
    _inherit = "account.journal"

    algharb_cash_closed_to = fields.Date(string="Cash Closed Up To", copy=False, readonly=True)
    algharb_cash_start = fields.Date(string="Cash Register Started On", copy=False, readonly=True)


class ResCompany(models.Model):
    _inherit = "res.company"

    algharb_school_cash_journal_id = fields.Many2one(
        "account.journal", string="School Cash Register", domain=[("type", "=", "cash")],
        help="Where every cash payment of a family is recorded, counted and closed each day.")

    def _algharb_cash_register(self):
        """The school's cash journal: the one set, else the first cash journal that is not a shop till's, else a new
        one. What it receives goes straight to its cash account, so that the books say what is in the drawer."""
        self.ensure_one()
        company = self.sudo()
        journal = company.algharb_school_cash_journal_id
        if journal:
            return journal
        Journal = self.env["account.journal"].sudo().with_company(company)
        found = Journal.search([("type", "=", "cash"), ("company_id", "=", company.id)])
        if "pos_payment_method_ids" in Journal._fields:
            found = found.filtered(lambda j: not j.pos_payment_method_ids)
        journal = found[:1]
        if not journal:
            used, code, n = set(Journal.search([("company_id", "=", company.id)]).mapped("code")), "CAIS", 1
            while code in used:
                n += 1
                code = f"CAI{n}"
            journal = Journal.with_context(lang="en_US").create(
                {"name": "School Cash Register", "type": "cash", "code": code, "company_id": company.id})
            langs = [lang for lang, _name in self.env["res.lang"].get_installed() if lang != "en_US"]
            journal.update_field_translations(
                "name", {lang: self.with_context(lang=lang).env._("School Cash Register") for lang in langs})
        lines = journal.inbound_payment_method_line_ids | journal.outbound_payment_method_line_ids
        lines.payment_account_id = journal.default_account_id
        company.algharb_school_cash_journal_id = journal
        return journal

    def _algharb_cash_expense_account(self, category):
        self.ensure_one()
        Account = self.env["account.account"].sudo().with_company(self)
        account = Account
        if self.sudo().chart_template == "ma":
            account = Account.search([("company_ids", "in", self.id), ("code", "=", EXPENSE_CODES[category])], limit=1)
        account = account or self.sudo().expense_account_id or Account.search(
            [("company_ids", "in", self.id), ("account_type", "=", "expense")], limit=1)
        if not account:
            raise UserError(self.env._("Set up the chart of accounts first."))
        return account


class AccountPayment(models.Model):
    _inherit = "account.payment"

    algharb_school_method = fields.Selection(
        [("cash", "Cash"), ("cheque", "Cheque"), ("transfer", "Transfer")], string="Received By", copy=False, readonly=True)


class AccountMove(models.Model):
    _inherit = "account.move"

    algharb_cash_kind = fields.Selection(
        [("expense", "Small Expense"), ("deposit", "Deposit at the Bank"), ("topup", "Cash Added from the Bank"),
         ("opening", "First Amount in the Drawer"), ("difference", "Difference Found when Counting")],
        string="Cash Movement", copy=False, readonly=True)
    algharb_cash_category = fields.Selection(CATEGORIES, string="Cash Expense", copy=False, readonly=True)

    def _algharb_check_cash_open(self):
        """The cash movements of a closed day can neither be added nor changed."""
        for move in self:
            if move.state != "posted":
                continue
            register = move.company_id.sudo().algharb_school_cash_journal_id
            if not register or register.default_account_id not in move.line_ids.account_id:
                continue
            # A closing at the same moment writes this row too: one of the two starts again with the other's result.
            self.env.cr.execute("UPDATE account_journal SET write_date = write_date WHERE id = %s", (register.id,))
            closed = register.algharb_cash_closed_to
            if closed and move.date <= closed:
                raise UserError(self.env._(
                    "The cash register is closed up to %s. Use a later date, or ask the director to reopen the day.",
                    format_date(self.env, closed)))

    def write(self, vals):
        watched = "state" in vals
        if watched and vals["state"] != "posted":
            self._algharb_check_cash_open()
        result = super().write(vals)
        if watched and vals["state"] == "posted":
            self._algharb_check_cash_open()
        return result


class AlgharbSchoolCashClosing(models.Model):
    """One day of the school's cash register, counted and closed; a reopened closing is kept with its reason."""
    _name = "algharb.school.cash.closing"
    _description = "Daily Cash Closing"
    _order = "date desc, id desc"
    _rec_name = "date"

    company_id = fields.Many2one("res.company", required=True, index=True, default=lambda self: self.env.company)
    currency_id = fields.Many2one(related="company_id.currency_id")
    journal_id = fields.Many2one("account.journal", string="Cash Register", required=True, ondelete="restrict")
    date = fields.Date(string="Day", required=True, index=True)
    opening = fields.Monetary(string="Opening Balance")
    cash_in = fields.Monetary(string="Cash In")
    cash_out = fields.Monetary(string="Cash Out")
    expected = fields.Monetary(string="Expected")
    counted = fields.Monetary(string="Counted")
    difference = fields.Monetary(string="Difference")
    counts = fields.Json(string="Notes and Coins")
    reason = fields.Char(string="Explanation of the Difference")
    move_id = fields.Many2one("account.move", string="Difference Entry", ondelete="restrict")
    cheque_count = fields.Integer(string="Cheques")
    cheque_total = fields.Monetary(string="Cheques Received")
    transfer_count = fields.Integer(string="Transfers")
    transfer_total = fields.Monetary(string="Transfers Received")
    closed_by = fields.Many2one("res.users", string="Closed By", default=lambda self: self.env.user)
    closed_at = fields.Datetime(string="Closed At", default=fields.Datetime.now)
    state = fields.Selection([("closed", "Closed"), ("reopened", "Reopened")], string="Status", default="closed", required=True)
    reopened_by = fields.Many2one("res.users", string="Reopened By")
    reopened_at = fields.Datetime(string="Reopened At")
    reopen_reason = fields.Char(string="Reason for Reopening")

    _one_per_day = models.UniqueIndex("(journal_id, date) WHERE state = 'closed'", "This day is already closed.")

    def _algharb_row(self):
        self.ensure_one()
        at = lambda value: fields.Datetime.to_string(value) if value else None  # noqa: E731
        return {
            "id": self.id, "date": _ds(self.date), "opening": self.opening, "cash_in": self.cash_in, "cash_out": self.cash_out,
            "expected": self.expected, "counted": self.counted, "difference": self.difference, "counts": self.counts or {},
            "reason": self.reason or "", "by": self.closed_by.name or "", "at": at(self.closed_at), "state": self.state,
            "reopened_by": self.reopened_by.name or "", "reopened_at": at(self.reopened_at),
            "reopen_reason": self.reopen_reason or "",
        }

    def _algharb_movements(self):
        """For the printed report."""
        self.ensure_one()
        return self.env["algharb.student"]._algharb_cash_day(self.journal_id, self.date)["movements"]

    def _algharb_counts(self):
        return [(key, (self.counts or {})[key], count_total({key: self.counts[key]}))
                for key in DENOMINATIONS if key in (self.counts or {})]


class AlgharbStudent(models.Model):
    _inherit = "algharb.student"

    @api.model
    def _algharb_pay_journal(self, method, journal_id=None):
        """Cash always goes to the school's register; cheques and transfers to a bank."""
        if method not in ("cash", "cheque", "transfer"):
            raise UserError(self.env._("Choose cash, cheque or transfer."))
        company = self.env.company
        if method == "cash":
            return company._algharb_cash_register().sudo(False)
        Journal = self.env["account.journal"]
        if journal_id:
            journal = Journal.browse(int(journal_id)).exists()
            if not journal or journal.company_id != company or journal.type != "bank":
                raise UserError(self.env._("Choose the bank again."))
            return journal
        journal = Journal.search([("company_id", "=", company.id), ("type", "=", "bank")], limit=1)
        if not journal:
            raise UserError(self.env._("Create a bank journal first."))
        return journal

    # ------------------------------------------------------------------ the day

    @api.model
    def _algharb_cash_balance(self, register, before):
        """What the books say is in the drawer at the start of a day."""
        return self.env["account.move.line"].sudo()._read_group(
            [("account_id", "=", register.default_account_id.id), ("company_id", "=", register.company_id.id),
             ("parent_state", "=", "posted"), ("date", "<", before)], [], ["balance:sum"])[0][0] or 0.0

    @api.model
    def _algharb_cash_day(self, register, day):
        currency = register.company_id.currency_id
        lines = self.env["account.move.line"].sudo().search([
            ("account_id", "=", register.default_account_id.id), ("company_id", "=", register.company_id.id),
            ("parent_state", "=", "posted"), ("date", "=", day)], order="id")
        opening = self._algharb_cash_balance(register, day)
        opening += sum(lines.filtered(lambda l: l.move_id.algharb_cash_kind == "opening").mapped("balance"))
        balance, rows, total_in, total_out = opening, [], 0.0, 0.0
        manager = self.env.user.has_group("algharb_school_ma.group_school_manager")
        closed = register.algharb_cash_closed_to
        categories = dict(self.env["account.move"]._fields["algharb_cash_category"]._description_selection(self.env))
        for line in lines:
            move = line.move_id
            kind = move.algharb_cash_kind
            if kind in ("opening", "difference"):
                continue
            payment = move.origin_payment_id
            balance += line.balance
            total_in += max(line.balance, 0.0)
            total_out += max(-line.balance, 0.0)
            rows.append({
                "id": move.id, "kind": kind or ("payment" if payment else "entry"),
                "label": (move.ref if kind else payment.partner_id.name if payment else move.ref or line.name) or "",
                "detail": categories.get(move.algharb_cash_category, "") if kind else payment.memo or "",
                "name": move.name or "", "in": max(line.balance, 0.0), "out": max(-line.balance, 0.0),
                "balance": currency.round(balance), "by": move.create_uid.name or "",
                "at": fields.Datetime.to_string(move.create_date),
                "can_cancel": kind in TYPED and not (closed and day <= closed) and (manager or move.create_uid == self.env.user),
            })
        return {"opening": currency.round(opening), "movements": rows, "cash_in": currency.round(total_in),
                "cash_out": currency.round(total_out), "expected": currency.round(balance)}

    @api.model
    def _algharb_cash_other(self, company, day):
        """What families paid that day without cash: cheques received (deposited or not) and transfers."""
        payments = self.env["account.payment"].sudo().search([
            ("company_id", "=", company.id), ("date", "=", day), ("payment_type", "=", "inbound"),
            ("algharb_school_method", "in", ("cheque", "transfer")), ("state", "in", ("in_process", "paid"))])
        cheques = payments.filtered(lambda p: p.algharb_school_method == "cheque")
        kept = self.env["algharb.school.cheque"].sudo().search([
            ("company_id", "=", company.id), ("received_on", "=", day), ("state", "!=", "cancelled")])
        transfers = payments - cheques
        return {"cheque": {"count": len(cheques) + len(kept), "total": sum(cheques.mapped("amount")) + sum(kept.mapped("amount"))},
                "transfer": {"count": len(transfers), "total": sum(transfers.mapped("amount"))}}

    @api.model
    def _algharb_cash_pending(self, register, day):
        """The first day before this one that has movements and is not closed yet."""
        domain = [("account_id", "=", register.default_account_id.id), ("company_id", "=", register.company_id.id),
                  ("parent_state", "=", "posted"), ("date", "<", day), ("move_id.algharb_cash_kind", "!=", "opening")]
        if register.algharb_cash_closed_to:
            domain.append(("date", ">", register.algharb_cash_closed_to))
        return self.env["account.move.line"].sudo().search(domain, order="date, id", limit=1).date

    @api.model
    def _algharb_cash_closed(self, register):
        return self.env["algharb.school.cash.closing"].sudo().search(
            [("journal_id", "=", register.id), ("state", "=", "closed")], limit=1)

    @api.model
    def algharb_school_cash(self, date=None):
        self._algharb_check()
        company, today = self.env.company, fields.Date.context_today(self)
        register = company._algharb_cash_register()
        day = _date(self.env, date, self.env._("The day")) or today
        closing = self.env["algharb.school.cash.closing"].sudo().search(
            [("journal_id", "=", register.id), ("date", "=", day), ("state", "=", "closed")], limit=1)
        last = self._algharb_cash_closed(register)
        closed_to, manager = register.algharb_cash_closed_to, self.env.user.has_group("algharb_school_ma.group_school_manager")
        locked = bool(closed_to and day <= closed_to)
        return {
            "date": _ds(day), "today": _ds(today), "register": register.name, "currency": company.currency_id.name,
            "manager": manager, **self._algharb_cash_day(register, day), "other": self._algharb_cash_other(company, day),
            "closed_to": _ds(closed_to), "locked": locked, "closing": closing._algharb_row() if closing else None,
            "can_reopen": bool(manager and closing and closing == last),
            "can_start": manager and not last, "started": bool(register.algharb_cash_start),
            "pending": None if locked else _ds(self._algharb_cash_pending(register, day)),
            "denominations": list(DENOMINATIONS),
        }

    # ------------------------------------------------------------------ movements

    @api.model
    def _algharb_cash_entry(self, register, kind, amount, day, ref, account, **vals):
        """Posts one movement: positive amounts enter the drawer."""
        debit = lambda value: {"debit": max(value, 0.0), "credit": max(-value, 0.0)}  # noqa: E731
        move = self.env["account.move"].sudo().create({
            "move_type": "entry", "journal_id": register.id, "company_id": register.company_id.id, "date": day, "ref": ref,
            "algharb_cash_kind": kind, **vals,
            "line_ids": [(0, 0, {"name": ref, "account_id": register.default_account_id.id, **debit(amount)}),
                         (0, 0, {"name": ref, "account_id": account.id, **debit(-amount)})],
        })
        move.action_post()
        return move

    @api.model
    def _algharb_cash_transfer_account(self, company):
        """5115: the money between the drawer and the bank, until the bank's statement shows it."""
        account = company.sudo().transfer_account_id
        if not account:
            raise UserError(self.env._("Set up the chart of accounts first."))
        return account

    @api.model
    def algharb_school_cash_move(self, kind, amount, reason, category=None, date=None):
        """A small expense or a deposit at the bank (cash out), or cash brought from the bank (cash in)."""
        self._algharb_check()
        company, today = self.env.company, fields.Date.context_today(self)
        if kind not in TYPED:
            raise UserError(self.env._("Choose the kind of movement."))
        amount = company.currency_id.round(_num(self.env, amount, self.env._("The amount")))
        if amount <= 0:
            raise UserError(self.env._("Enter a positive amount."))
        reason = " ".join(str(reason or "").split())[:120]
        if not reason:
            raise UserError(self.env._("Write what the movement is for."))
        if kind == "expense" and category not in EXPENSE_CODES:
            raise UserError(self.env._("Choose the kind of expense."))
        day = _date(self.env, date, self.env._("The day")) or today
        if day > today:
            raise UserError(self.env._("The day is still to come."))
        register = company._algharb_cash_register()
        if kind != "topup":
            # In the drawer that day, and still there today.
            left = min(self._algharb_cash_balance(register, d + timedelta(days=1)) for d in (day, today))
            if company.currency_id.compare_amounts(amount, left) > 0:
                raise UserError(self.env._("There is not that much cash in the register (%s).",
                                           company.currency_id.format(max(left, 0.0))))
        account = company._algharb_cash_expense_account(category) if kind == "expense" \
            else self._algharb_cash_transfer_account(company)
        move = self._algharb_cash_entry(register, kind, amount if kind == "topup" else -amount, day, reason, account,
                                        algharb_cash_category=category if kind == "expense" else False)
        return {"id": move.id, "name": move.name}

    @api.model
    def algharb_school_cash_cancel(self, move_id):
        """A movement typed by mistake, before the day is closed: by who typed it or the director."""
        self._algharb_check()
        register = self.env.company._algharb_cash_register()
        move = self.env["account.move"].sudo().browse(int(move_id or 0)).exists()
        if not move or move.journal_id != register or move.algharb_cash_kind not in TYPED or move.state != "posted":
            raise UserError(self.env._("This movement cannot be cancelled here."))
        if move.create_uid != self.env.user:
            self._algharb_check(manager=True)
        move.button_draft()
        move.button_cancel()
        return True

    # ------------------------------------------------------------------ closing

    @api.model
    def algharb_school_cash_start(self, amount, date=None):
        """The amount in the drawer when the school starts using the register; corrected until the first closing."""
        self._algharb_check(manager=True)
        company, today = self.env.company, fields.Date.context_today(self)
        register = company._algharb_cash_register()
        if self._algharb_cash_closed(register):
            raise UserError(self.env._("The register has already been closed once: its balance follows from the closings."))
        amount = company.currency_id.round(_num(self.env, amount, self.env._("The amount")))
        day = _date(self.env, date, self.env._("The day")) or today
        if amount < 0 or day > today:
            raise UserError(self.env._("Enter the amount counted in the drawer, today or on a past day."))
        register.write({"algharb_cash_closed_to": False, "algharb_cash_start": False})
        old = self.env["account.move"].sudo().search([
            ("journal_id", "=", register.id), ("algharb_cash_kind", "=", "opening"), ("state", "=", "posted")])
        if old:
            old.button_draft()
            old.button_cancel()
        gap = company.currency_id.round(amount - self._algharb_cash_balance(register, day))
        if not company.currency_id.is_zero(gap):
            self._algharb_cash_entry(register, "opening", gap, day, self.env._("First amount in the drawer"),
                                     self._algharb_cash_transfer_account(company))
        register.write({"algharb_cash_start": day, "algharb_cash_closed_to": day - timedelta(days=1)})
        return True

    @api.model
    def algharb_school_cash_close(self, date, counts, reason="", expected=None):
        """Closes a day with the notes and coins counted. `expected` is the balance the user saw while counting."""
        self._algharb_check()
        company, today = self.env.company, fields.Date.context_today(self)
        currency = company.currency_id
        register = company._algharb_cash_register()
        day = _date(self.env, date, self.env._("The day"), True)
        if day > today:
            raise UserError(self.env._("The day is still to come."))
        if register.algharb_cash_closed_to and day <= register.algharb_cash_closed_to:
            raise UserError(self.env._("This day is already closed."))
        pending = self._algharb_cash_pending(register, day)
        if pending:
            raise UserError(self.env._("Close %s first.", format_date(self.env, pending)))
        try:
            counts = clean_counts(counts or {})
        except (ValueError, TypeError):
            raise UserError(self.env._("Check the numbers of notes and coins.")) from None
        state = self._algharb_cash_day(register, day)
        if expected is None or currency.compare_amounts(_num(self.env, expected, self.env._("The amount")), state["expected"]) != 0:
            raise UserError(self.env._("A movement was recorded while you were counting: check the balance again."))
        counted = count_total(counts)
        difference = currency.round(counted - state["expected"])
        reason = " ".join(str(reason or "").split())[:200]
        move = self.env["account.move"]
        if not currency.is_zero(difference):
            if not reason:
                raise UserError(self.env._("Explain the difference of %s.", currency.format(difference)))
            account = company.sudo().default_cash_difference_income_account_id if difference > 0 \
                else company.sudo().default_cash_difference_expense_account_id
            move = self._algharb_cash_entry(register, "difference", difference, day, reason,
                                            account or company._algharb_cash_expense_account("other"))
        else:
            reason = ""
        other = self._algharb_cash_other(company, day)
        closing = self.env["algharb.school.cash.closing"].sudo().create({
            "company_id": company.id, "journal_id": register.id, "date": day, "opening": state["opening"],
            "cash_in": state["cash_in"], "cash_out": state["cash_out"], "expected": state["expected"], "counted": counted,
            "difference": difference, "counts": counts, "reason": reason, "move_id": move.id, "closed_by": self.env.uid,
            "cheque_count": other["cheque"]["count"], "cheque_total": other["cheque"]["total"],
            "transfer_count": other["transfer"]["count"], "transfer_total": other["transfer"]["total"],
        })
        register.algharb_cash_closed_to = day
        return {"closing": closing._algharb_row()}

    @api.model
    def algharb_school_cash_reopen(self, closing_id, reason):
        """The director reopens the last closed day; its closing is kept with the reason."""
        self._algharb_check(manager=True)
        register = self.env.company._algharb_cash_register()
        closing = self.env["algharb.school.cash.closing"].sudo().browse(int(closing_id or 0)).exists()
        if not closing or closing != self._algharb_cash_closed(register):
            raise UserError(self.env._("Only the last closed day can be reopened."))
        reason = " ".join(str(reason or "").split())[:200]
        if not reason:
            raise UserError(self.env._("Write why the day is reopened."))
        closing.write({"state": "reopened", "reopened_by": self.env.uid, "reopened_at": fields.Datetime.now(),
                       "reopen_reason": reason})
        previous = self._algharb_cash_closed(register).date
        if not previous and register.algharb_cash_start:
            previous = register.algharb_cash_start - timedelta(days=1)
        register.algharb_cash_closed_to = previous
        if closing.move_id:
            closing.move_id.button_draft()
            closing.move_id.button_cancel()
        return True

    @api.model
    def algharb_school_cash_closings(self):
        self._algharb_check()
        register = self.env.company._algharb_cash_register()
        closings = self.env["algharb.school.cash.closing"].sudo().search([("journal_id", "=", register.id)], limit=90)
        return {"closings": [c._algharb_row() for c in closings], "currency": self.env.company.currency_id.name}
