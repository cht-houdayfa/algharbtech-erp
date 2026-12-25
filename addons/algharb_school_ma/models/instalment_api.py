from datetime import timedelta

from odoo import api, fields, models
from odoo.exceptions import UserError

from ..lib.instalments import FREQUENCIES, cheque_series
from .charge import YEARLY_KINDS, month_end
from .school_api import _date, _ds, _num

CHEQUE_FILTERS = ("portfolio", "due", "deposited", "bounced", "all")


class AlgharbStudent(models.Model):
    """Web frontend API: families' payment plans (monthly, each term, the whole year), the cheques they hand
    in (post-dated or not), bank deposit slips and bounced cheques."""
    _inherit = "algharb.student"

    # ------------------------------------------------------------------ plans
    @api.model
    def _algharb_plan_settings(self):
        c = self.env.company
        return {"quarter_discount": c.algharb_school_plan_quarter_discount,
                "year_discount": c.algharb_school_plan_year_discount, "bounce_fee": c.algharb_school_bounce_fee}

    @api.model
    def algharb_school_plan_settings_save(self, vals):
        self._algharb_check(manager=True)
        self.env.company.sudo().write({
            "algharb_school_plan_quarter_discount": _num(self.env, vals.get("quarter_discount"),
                                                         self.env._("The discount"), 100),
            "algharb_school_plan_year_discount": _num(self.env, vals.get("year_discount"), self.env._("The discount"), 100),
            "algharb_school_bounce_fee": _num(self.env, vals.get("bounce_fee"), self.env._("The fee")),
        })
        return self._algharb_plan_settings()

    @api.model
    def _algharb_plan_schedule(self, guardian, year, frequency):
        """The plan's periods with what was billed for each and what is left to pay."""
        Plan = self.env["algharb.school.pay.plan"]
        charges = self.env["algharb.school.charge"].search([
            ("guardian_id", "=", guardian.id), ("year_id", "=", year.id), ("move_id.state", "=", "posted"),
            ("released", "=", False)])
        rows = []
        for months in Plan._algharb_periods(year, frequency):
            first, last = months[0], months[-1]
            moves = charges.filtered(lambda c, f=first, l=last: f <= c.month <= l and c.kind not in YEARLY_KINDS).move_id
            due = max(first.replace(day=10), year.date_start)
            rows.append({
                "start": _ds(first), "end": _ds(month_end(last)), "due": _ds(due),
                "invoices": [{"id": m.id, "name": m.name, "total": m.amount_total, "residual": m.amount_residual,
                              "payment_state": m.payment_state} for m in moves.sorted("invoice_date")],
            })
        return rows

    @api.model
    def _algharb_plan_data(self, guardian, year):
        plan = self.env["algharb.school.pay.plan"].search([("guardian_id", "=", guardian.id), ("year_id", "=", year.id)],
                                                          limit=1)
        frequency = plan.frequency if plan else "monthly"
        return {"year": {"id": year.id, "name": year.name}, "frequency": frequency, "note": plan.note or "",
                "discount": self.env.company._algharb_plan_discount(frequency),
                "schedule": self._algharb_plan_schedule(guardian, year, frequency)}

    @api.model
    def algharb_school_family_plan(self, partner_id, year_id=None):
        self._algharb_check()
        guardian = self._algharb_family(partner_id)
        year = self._algharb_contract_year(year_id)
        return {**self._algharb_plan_data(guardian, year), "years": self._algharb_years_list(),
                "settings": self._algharb_plan_settings(), "currency": self.env.company.currency_id.name}

    @api.model
    def algharb_school_family_plan_save(self, partner_id, year_id, frequency, note=""):
        self._algharb_check()
        guardian = self._algharb_family(partner_id)
        year = self._algharb_get("algharb.school.year", year_id)
        if frequency not in FREQUENCIES:
            raise UserError(self.env._("Choose monthly, each term or the whole year."))
        Plan = self.env["algharb.school.pay.plan"]
        plan = Plan.search([("guardian_id", "=", guardian.id), ("year_id", "=", year.id)], limit=1)
        vals = {"frequency": frequency, "note": (note or "").strip()[:200]}
        if plan:
            plan.write(vals)
        else:
            Plan.create({**vals, "guardian_id": guardian.id, "year_id": year.id, "company_id": self.env.company.id})
        return self.algharb_school_family_plan(guardian.id, year.id)

    @api.model
    def algharb_school_plans(self, year_id=None):
        """The families who do not pay monthly, and the plan settings."""
        self._algharb_check()
        year = self._algharb_contract_year(year_id)
        plans = self.env["algharb.school.pay.plan"].search([("year_id", "=", year.id), ("frequency", "!=", "monthly")])
        return {"year": {"id": year.id, "name": year.name}, "years": self._algharb_years_list(),
                "settings": self._algharb_plan_settings(), "manager": self.env.user.has_group(
                    "algharb_school_ma.group_school_manager"),
                "plans": [{"guardian_id": p.guardian_id.id, "guardian": p.guardian_id.name, "frequency": p.frequency,
                           "note": p.note or ""} for p in plans.sorted(lambda p: p.guardian_id.name or "")]}

    # ------------------------------------------------------------------ cheques
    @api.model
    def _algharb_cheque_row(self, c):
        return {
            "id": c.id, "guardian_id": c.guardian_id.id, "guardian": c.guardian_id.name, "bank": c.bank,
            "number": c.number, "drawer": c.drawer or "", "amount": c.amount, "due_date": _ds(c.due_date),
            "received_on": _ds(c.received_on), "note": c.note or "", "state": c.state,
            "deposit": {"id": c.deposit_id.id, "name": c.deposit_id.name, "date": _ds(c.deposit_id.date)}
            if c.deposit_id else None,
            "bounced_on": _ds(c.bounced_on), "bounce_reason": c.bounce_reason or "",
            "open_bounce": bool(c._algharb_open_bounce()), "settled_on": _ds(c.settled_on),
            "settled_note": c.settled_note or "",
        }

    @api.model
    def _algharb_cheque_counts(self):
        Cheque = self.env["algharb.school.cheque"]
        today = fields.Date.context_today(self)
        company = [("company_id", "=", self.env.company.id)]
        portfolio = Cheque.search(company + [("state", "=", "portfolio")])
        due = portfolio.filtered(lambda c: c.due_date <= today)
        week = portfolio.filtered(lambda c: today < c.due_date <= today + timedelta(days=7))
        bounced = Cheque.search(company + [("state", "=", "bounced")])._algharb_open_bounce()
        return {"portfolio": len(portfolio), "portfolio_amount": round(sum(portfolio.mapped("amount")), 2),
                "due": len(due), "due_amount": round(sum(due.mapped("amount")), 2),
                "week": len(week), "week_amount": round(sum(week.mapped("amount")), 2),
                "bounced": len(bounced), "bounced_amount": round(sum(bounced.mapped("amount")), 2)}

    @api.model
    def _algharb_bank_journals(self):
        return self.env["account.journal"].search([("company_id", "=", self.env.company.id), ("type", "=", "bank")])

    @api.model
    def algharb_school_cheques(self, status="due", partner_id=None, search=None):
        self._algharb_check()
        status = status if status in CHEQUE_FILTERS else "due"
        today = fields.Date.context_today(self)
        domain = [("company_id", "=", self.env.company.id)]
        if status == "due":
            domain += [("state", "=", "portfolio"), ("due_date", "<=", today + timedelta(days=7))]
        elif status in ("portfolio", "deposited", "bounced"):
            domain.append(("state", "=", status))
        if partner_id:
            domain.append(("guardian_id", "=", self._algharb_family(partner_id).id))
        if search:
            domain += ["|", "|", "|", ("guardian_id.name", "ilike", search), ("number", "ilike", search),
                       ("bank", "ilike", search), ("drawer", "ilike", search)]
        order = "due_date desc, id desc" if status in ("deposited", "all") else "due_date, id"
        cheques = self.env["algharb.school.cheque"].search(domain, order=order, limit=300)
        return {"status": status, "today": _ds(today), "counts": self._algharb_cheque_counts(),
                "cheques": [self._algharb_cheque_row(c) for c in cheques],
                "journals": [{"id": j.id, "name": j.name} for j in self._algharb_bank_journals()],
                "currency": self.env.company.currency_id.name}

    @api.model
    def algharb_school_cheque_save(self, vals):
        """Records one cheque, or a book of post-dated cheques (same bank, numbers that follow, one each month or
        each term)."""
        self._algharb_check()
        guardian = self._algharb_family(vals.get("partner_id"))
        bank = str(vals.get("bank") or "").strip()[:60]
        number = str(vals.get("number") or "").strip()[:30]
        if not bank or not number:
            raise UserError(self.env._("Enter the bank and the cheque number."))
        amount = _num(self.env, vals.get("amount"), self.env._("The amount"))
        if amount <= 0:
            raise UserError(self.env._("Enter the cheque's amount."))
        first = _date(self.env, vals.get("due_date"), self.env._("The date on the cheque"), required=True)
        every = 3 if str(vals.get("every") or "1") == "3" else 1
        replaces = self.env["algharb.school.cheque"]
        if vals.get("replaces_id"):
            replaces = self._algharb_get("algharb.school.cheque", vals["replaces_id"])
            if replaces.state != "bounced" or replaces.guardian_id != guardian:
                raise UserError(self.env._("Only a bounced cheque of this family can be replaced."))
        common = {
            "guardian_id": guardian.id, "company_id": self.env.company.id, "bank": bank, "amount": amount,
            "drawer": str(vals.get("drawer") or "").strip()[:80] or False, "note": str(vals.get("note") or "").strip()[:200]
            or False, "received_on": _date(self.env, vals.get("received_on"), self.env._("The date"))
            or fields.Date.context_today(self),
        }
        series = cheque_series(number, first, 1 if replaces else vals.get("count") or 1, every)
        cheques = self.env["algharb.school.cheque"].create([
            {**common, "number": num, "due_date": when, "replaces_id": replaces.id or False} for num, when in series])
        return {"ids": cheques.ids, "count": len(cheques)}

    @api.model
    def algharb_school_cheque(self, cheque_id):
        self._algharb_check()
        c = self._algharb_get("algharb.school.cheque", cheque_id)
        payments = c.payment_ids
        return {
            **self._algharb_cheque_row(c), "recorded_by": c.recorded_by.name or "",
            "payments": [{"id": p.id, "name": p.name, "amount": p.amount, "state": p.state,
                          "invoices": (p.reconciled_invoice_ids or p.invoice_ids).mapped("name")} for p in payments],
            "fee_invoice": {"id": c.fee_move_id.id, "name": c.fee_move_id.name, "total": c.fee_move_id.amount_total,
                            "residual": c.fee_move_id.amount_residual} if c.fee_move_id else None,
            "replaces": self._algharb_cheque_row(c.replaces_id) if c.replaces_id else None,
            "replaced_by": [self._algharb_cheque_row(r) for r in c.replaced_by_ids],
            "bounce_fee": self.env.company.algharb_school_bounce_fee,
            "manager": self.env.user.has_group("algharb_school_ma.group_school_manager"),
            "currency": self.env.company.currency_id.name,
        }

    @api.model
    def algharb_school_cheque_action(self, cheque_id, action, vals=None):
        """give_back (still in the portfolio, back to the family), cancel (entered by mistake), bounce
        (deposited and returned unpaid by the bank: date, reason, fee) or settle (bounced, made up another way)."""
        self._algharb_check()
        vals = vals or {}
        c = self._algharb_get("algharb.school.cheque", cheque_id)
        today = fields.Date.context_today(self)
        if action in ("give_back", "cancel"):
            if c.state != "portfolio":
                raise UserError(self.env._("Only a cheque still in the portfolio can be given back or cancelled."))
            c.state = "returned" if action == "give_back" else "cancelled"
        elif action == "bounce":
            when = _date(self.env, vals.get("date"), self.env._("The date")) or today
            if when > today:
                raise UserError(self.env._("The date cannot be in the future."))
            c._algharb_bounce(when, vals.get("reason") or "", _num(self.env, vals.get("fee"), self.env._("The fee")))
        elif action == "settle":
            if c.state != "bounced":
                raise UserError(self.env._("Only a bounced cheque can be settled."))
            note = str(vals.get("note") or "").strip()[:200]
            if not note:
                raise UserError(self.env._("Say how the family made up for the cheque."))
            c.write({"settled_on": today, "settled_note": note})
        else:
            raise UserError(self.env._("Unknown action."))
        return self.algharb_school_cheque(c.id)

    # ------------------------------------------------------------------ deposits
    @api.model
    def algharb_school_cheque_deposit(self, cheque_ids, journal_id, date=None):
        self._algharb_check()
        journal = self._algharb_bank_journals().filtered(lambda j: j.id == int(journal_id or 0))
        if not journal:
            raise UserError(self.env._("Choose the bank account."))
        when = _date(self.env, date, self.env._("The date")) or fields.Date.context_today(self)
        cheques = self.env["algharb.school.cheque"].browse([int(i) for i in cheque_ids or []]).exists().filtered(
            lambda c: c.company_id == self.env.company)
        deposit = cheques._algharb_deposit(journal, when)
        return {"id": deposit.id, "name": deposit.name}

    @api.model
    def algharb_school_deposits(self):
        self._algharb_check()
        deposits = self.env["algharb.school.cheque.deposit"].search([("company_id", "=", self.env.company.id)], limit=60)
        return {"deposits": [{"id": d.id, "name": d.name, "date": _ds(d.date), "bank": d.journal_id.name,
                              "count": d.count, "total": d.total} for d in deposits],
                "currency": self.env.company.currency_id.name}

    @api.model
    def algharb_school_deposit(self, deposit_id):
        self._algharb_check()
        d = self._algharb_get("algharb.school.cheque.deposit", deposit_id)
        return {"id": d.id, "name": d.name, "date": _ds(d.date), "bank": d.journal_id.name,
                "account": d.journal_id.bank_acc_number or "", "count": d.count, "total": d.total,
                "deposited_by": d.deposited_by.name or "",
                "cheques": [self._algharb_cheque_row(c) for c in d.cheque_ids.sorted(lambda c: (c.bank.lower(), c.number))],
                "currency": self.env.company.currency_id.name}

    # ------------------------------------------------------------------ family page and dashboard
    @api.model
    def algharb_school_family(self, partner_id):
        result = super().algharb_school_family(partner_id)
        guardian = self._algharb_family(partner_id)
        year = self.env["algharb.school.year"]._current()
        if year:
            result["plan"] = self._algharb_plan_data(guardian, year)
            result["plan_settings"] = self._algharb_plan_settings()
        cheques = self.env["algharb.school.cheque"].search([("guardian_id", "=", guardian.id),
                                                            ("company_id", "=", self.env.company.id)],
                                                           order="due_date desc", limit=24)
        result["cheques"] = [self._algharb_cheque_row(c) for c in cheques]
        return result

    @api.model
    def algharb_school_dashboard(self):
        result = super().algharb_school_dashboard()
        result["cheques"] = self._algharb_cheque_counts()
        return result
