import json
from collections import defaultdict

from odoo import api, fields, models
from odoo.exceptions import UserError

from ..lib.allocation import KIND_ORDER, allocate, cents, fit, spread
from .school_api import _date


class AlgharbSchoolAllocation(models.Model):
    """What a payment settles on one invoice line (one pupil and one fee), when the office split it by hand.
    The invoice keeps one balance in accounting; a payment not split settles its lines in the usual order."""
    _name = "algharb.school.allocation"
    _description = "Payment Split by Pupil and Fee"
    _order = "id"

    payment_id = fields.Many2one("account.payment", string="Payment", required=True, ondelete="cascade", index=True)
    move_id = fields.Many2one("account.move", string="Invoice", required=True, ondelete="cascade", index=True)
    move_line_id = fields.Many2one("account.move.line", string="Invoice Line", required=True, ondelete="cascade")
    company_id = fields.Many2one(related="move_id.company_id", store=True, index=True)
    currency_id = fields.Many2one(related="move_id.currency_id")
    amount = fields.Monetary(string="Amount", required=True)


class AccountMove(models.Model):
    _inherit = "account.move"

    def _algharb_is_late(self, today):
        """True once the invoice's due date is past."""
        self.ensure_one()
        return (self.invoice_date_due or self.invoice_date) < today

    def _algharb_credited_lines(self):
        """What these credit notes take off each invoice line: {line id: cents, taxes included}."""
        out = defaultdict(int)
        for line in self.invoice_line_ids:
            if line.algharb_credited_line_id:
                out[line.algharb_credited_line_id.id] += cents(line.price_total)
        return dict(out)

    def _algharb_split(self):
        """The invoice's lines (pupil, fee, total, left to pay) and what each payment settled on them.
        Returns {"lines": [...], "partials": [(partial, payment, {line id: amount})]}."""
        self.ensure_one()
        currency = self.currency_id
        lines = self.invoice_line_ids.filtered(lambda l: l.display_type == "product").sorted(lambda l: (l.sequence, l.id))
        charges = {c.move_line_id.id: c for c in self.env["algharb.school.charge"].sudo().search(
            [("move_line_id", "in", lines.ids)])}
        totals = fit([cents(l.price_total) for l in lines], cents(self.amount_total))
        rows = []
        for line, total in zip(lines, totals):
            charge = charges.get(line.id)
            kind = charge.kind if charge else "other"
            rows.append({"line": line, "key": line.id, "total": total, "kind": kind,
                         "student": charge.student_id if charge else self.env["algharb.student"],
                         "order": (KIND_ORDER.get(kind, 9), line.sequence, line.id)})
        receivable = self.line_ids.filtered(lambda l: l.account_id.account_type == "asset_receivable")
        partials = receivable.matched_credit_ids.sorted("id")
        explicit = defaultdict(dict)
        for alloc in self.env["algharb.school.allocation"].sudo().search([("move_id", "=", self.id)]):
            bucket = explicit[alloc.payment_id.id]
            bucket[alloc.move_line_id.id] = bucket.get(alloc.move_line_id.id, 0) + cents(alloc.amount)
        seen, plan = set(), []
        for partial in partials:
            payment = partial.credit_move_id.payment_id
            mine = {}
            if payment and payment.id not in seen:
                seen.add(payment.id)
                mine = explicit.get(payment.id, {})
            note = partial.credit_move_id.move_id
            if note.move_type == "out_refund" and note.reversed_entry_id == self:
                mine = note._algharb_credited_lines()  # a correction goes to the fee it corrects
            plan.append({"id": partial.id, "amount": cents(partial.amount), "explicit": mine})
        settled, left = allocate(rows, plan)
        for row in rows:
            row["residual"] = left[row["key"]] / 100.0
            row["total"] = row["total"] / 100.0
        return {"lines": rows, "currency": currency, "partials": [
            (partial, partial.credit_move_id.payment_id, {k: v / 100.0 for k, v in settled[partial.id].items()})
            for partial in partials]}


class AccountPayment(models.Model):
    _inherit = "account.payment"

    def _algharb_split_rows(self):
        """What this payment settled, by pupil and fee: [{"student", "kind", "label", "amount"}]."""
        self.ensure_one()
        labels = self.env["algharb.student"]._algharb_kind_labels()
        out = defaultdict(float)
        invoices = self.reconciled_invoice_ids.filtered(lambda m: m.move_type == "out_invoice")
        for move in invoices:
            split = move._algharb_split()
            by_line = {row["key"]: row for row in split["lines"]}
            for partial, payment, amounts in split["partials"]:
                if payment != self:
                    continue
                for key, amount in amounts.items():
                    row = by_line[key]
                    out[(row["student"].name or "", row["kind"])] += amount
        return [{"student": student, "kind": kind, "label": labels.get(kind, kind), "amount": round(amount, 2)}
                for (student, kind), amount in sorted(out.items(), key=lambda x: (x[0][0], KIND_ORDER.get(x[0][1], 9)))
                if amount]

    def _algharb_school_receipt(self):
        result = super()._algharb_school_receipt()
        result["split"] = self._algharb_split_rows()
        return result


class AlgharbSchoolCheque(models.Model):
    _inherit = "algharb.school.cheque"

    split = fields.Text(string="Split by Pupil and Fee", help="What the cheque pays, as agreed with the family.")

    def _algharb_split_items(self):
        try:
            items = json.loads(self.split or "[]")
        except ValueError:
            return []
        return items if isinstance(items, list) else []

    def _algharb_collect(self, journal, date, label):
        """A cheque given for some pupils or fees settles those, while they are still owed; otherwise (paid
        meanwhile) it settles the family's oldest invoices like any other cheque."""
        self.ensure_one()
        items = self._algharb_split_items()
        Student = self.env["algharb.student"]
        if items:
            wanted = Student._algharb_split_wanted(self.guardian_id, items)
            if sum(wanted.values()) == cents(self.amount):
                try:
                    with self.env.cr.savepoint():
                        return Student._algharb_receive_split(self.guardian_id, wanted, journal, date, label)
                except UserError:
                    pass
        return super()._algharb_collect(journal, date, label)


class ResPartner(models.Model):
    _inherit = "res.partner"

    def _algharb_school_owed(self):
        """What the family still owes, by pupil and fee (oldest invoice first in each)."""
        self.ensure_one()
        return self.env["algharb.student"]._algharb_owed(self)


class AlgharbStudent(models.Model):
    _inherit = "algharb.student"

    @api.model
    def _algharb_kind_labels(self):
        labels = dict(self.env["algharb.school.charge"]._fields["kind"]._description_selection(self.env))
        labels["other"] = self.env._("Other fees")
        return labels

    @api.model
    def _algharb_open_invoices(self, guardian):
        return self.env["account.move"].sudo().search([
            ("company_id", "=", self.env.company.id), ("partner_id", "=", guardian.id), ("move_type", "=", "out_invoice"),
            ("state", "=", "posted"), ("payment_state", "in", ("not_paid", "partial")), ("amount_residual", ">", 0),
        ], order="invoice_date_due, invoice_date, id")

    @api.model
    def _algharb_open_lines(self, guardian):
        """Every invoice line the family still owes something on, oldest invoice first."""
        out = []
        for move in self._algharb_open_invoices(guardian):
            for row in move._algharb_split()["lines"]:
                if row["residual"] > 0:
                    out.append({"line": row["line"], "move": move, "student": row["student"], "kind": row["kind"],
                                "residual": row["residual"]})
        return out

    @api.model
    def _algharb_owed(self, guardian):
        labels = self._algharb_kind_labels()
        today = fields.Date.context_today(self)
        groups = {}
        for row in self._algharb_open_lines(guardian):
            key = (row["student"].id or 0, row["kind"])
            group = groups.setdefault(key, {
                "student_id": row["student"].id or 0, "student": row["student"].name or "", "kind": row["kind"],
                "label": labels.get(row["kind"], row["kind"]), "residual": 0.0, "overdue": 0.0, "lines": []})
            group["residual"] += row["residual"]
            if row["move"]._algharb_is_late(today):
                group["overdue"] += row["residual"]
            group["lines"].append({"invoice": row["move"].name, "label": row["line"].name or "",
                                   "due": fields.Date.to_string(row["move"].invoice_date_due), "residual": row["residual"]})
        rows = sorted(groups.values(), key=lambda g: (g["student"] == "", g["student"], KIND_ORDER.get(g["kind"], 9)))
        for row in rows:
            row["residual"] = round(row["residual"], 2)
            row["overdue"] = round(row["overdue"], 2)
        return rows

    @api.model
    def _algharb_split_wanted(self, guardian, split):
        """[{student_id, kind, amount}] as {(student id, kind): cents}, checked against what the family owes."""
        wanted = defaultdict(int)
        for item in split or []:
            amount = cents(_float(self.env, item.get("amount")))
            if amount < 0:
                raise UserError(self.env._("An amount cannot be negative."))
            if amount:
                wanted[(int(item.get("student_id") or 0), str(item.get("kind") or ""))] += amount
        if not wanted:
            raise UserError(self.env._("Enter what is paid for at least one pupil or fee."))
        return dict(wanted)

    @api.model
    def _algharb_receive_split(self, guardian, wanted, journal, pay_date, label):
        """Records a payment split by pupil and fee: one payment per invoice, each line settled as asked."""
        lines = self._algharb_open_lines(guardian)
        by_id = {row["line"].id: row for row in lines}
        try:
            plan = spread([{"id": row["line"].id, "group": (row["student"].id or 0, row["kind"]),
                            "residual": cents(row["residual"])} for row in lines], wanted)
        except ValueError as error:
            student_id, kind = error.args[0]
            student = self.browse(student_id).name if student_id else ""
            raise UserError(self.env._("%(what)s: the amount is more than what is owed.",
                                       what=" · ".join(x for x in (student, self._algharb_kind_labels().get(kind, kind)) if x)))
        per_move = defaultdict(dict)
        for line_id, amount in plan.items():
            per_move[by_id[line_id]["move"]][line_id] = amount
        payments = self.env["account.payment"]
        Allocation = self.env["algharb.school.allocation"].sudo()
        for move in sorted(per_move, key=lambda m: (m.invoice_date_due or m.invoice_date, m.id)):
            amounts = per_move[move]
            total = sum(amounts.values()) / 100.0
            wizard = self.env["account.payment.register"].with_context(
                active_model="account.move", active_ids=move.ids).create({
                    "amount": total, "payment_date": pay_date, "journal_id": journal.id,
                    "communication": f"{label} {move.name}".strip(), "payment_difference_handling": "open",
                })
            payment = wizard._create_payments()
            Allocation.create([{"payment_id": payment.id, "move_id": move.id, "move_line_id": line_id,
                                "amount": amount / 100.0} for line_id, amount in amounts.items()])
            payments |= payment
        return payments

    # ------------------------------------------------------------------ API

    @api.model
    def algharb_school_pay(self, partner_id, amount, method="cash", journal_id=None, date=None, reference=None,
                           split=None):
        """split: [{student_id, kind, amount}] settles those pupils' fees only (the amount is their total)."""
        if not split:
            return super().algharb_school_pay(partner_id, amount, method, journal_id, date, reference)
        self._algharb_check()
        guardian = self._algharb_family(partner_id)
        wanted = self._algharb_split_wanted(guardian, split)
        total = sum(wanted.values()) / 100.0
        # The checks of a plain payment (method, journal, date), on the split's total.
        if method not in ("cash", "cheque", "transfer"):
            raise UserError(self.env._("Choose cash, cheque or transfer."))
        company = self.env.company
        if journal_id:
            journal = self.env["account.journal"].browse(int(journal_id)).exists()
            if not journal or journal.company_id != company or journal.type not in ("cash", "bank"):
                raise UserError(self.env._("Choose the cash or bank journal again."))
        else:
            journals = self.env["account.journal"].search([("company_id", "=", company.id), ("type", "in", ("cash", "bank"))])
            journal = journals.filtered(lambda j: j.type == ("cash" if method == "cash" else "bank"))[:1] or journals[:1]
            if not journal:
                raise UserError(self.env._("Create a cash or bank journal first."))
        if amount not in (None, "", False) and cents(_float(self.env, amount)) not in (0, cents(total)):
            raise UserError(self.env._("The amount received differs from the split (%s).",
                                       company.currency_id.format(total)))
        pay_date = _date(self.env, date, self.env._("The date")) or fields.Date.context_today(self)
        labels = {"cash": self.env._("Cash"), "cheque": self.env._("Cheque"), "transfer": self.env._("Transfer")}
        reference = (reference or "").strip()
        payments = self._algharb_receive_split(guardian, wanted, journal, pay_date,
                                               " ".join(x for x in (labels[method], reference) if x))
        return {"payments": [{"id": p.id, "name": p.name, "amount": p.amount} for p in payments],
                "balance": round(self._algharb_balances(guardian)[0].get(guardian.id, 0.0), 2)}

    @api.model
    def algharb_school_family(self, partner_id):
        result = super().algharb_school_family(partner_id)
        guardian = self._algharb_family(partner_id)
        result["owed"] = self._algharb_owed(guardian)
        payments = {p["id"]: p for p in result.get("payments", [])}
        for payment in self.env["account.payment"].browse(list(payments)):
            payments[payment.id]["split"] = payment._algharb_split_rows()
        return result

    @api.model
    def algharb_school_cheque_save(self, vals):
        split = (vals or {}).get("split") or []
        result = super().algharb_school_cheque_save(vals)
        if split:
            cheques = self.env["algharb.school.cheque"].browse(result["ids"])
            if len(cheques) != 1:
                raise UserError(self.env._("A book of cheques cannot be split: record the split cheque on its own."))
            wanted = self._algharb_split_wanted(cheques.guardian_id, split)
            if sum(wanted.values()) != cents(cheques.amount):
                raise UserError(self.env._("The split must add up to the cheque's amount."))
            labels = self._algharb_kind_labels()
            owed = {(g["student_id"], g["kind"]): cents(g["residual"]) for g in self._algharb_owed(cheques.guardian_id)}
            for (student_id, kind), amount in wanted.items():
                if amount > owed.get((student_id, kind), 0):
                    student = self.browse(student_id).name if student_id else ""
                    raise UserError(self.env._("%(what)s: the amount is more than what is owed.",
                                               what=" · ".join(x for x in (student, labels.get(kind, kind)) if x)))
            cheques.split = json.dumps([{"student_id": s, "kind": k, "amount": a / 100.0}
                                        for (s, k), a in wanted.items()])
        return result

    @api.model
    def _algharb_cheque_row(self, c):
        row = super()._algharb_cheque_row(c)
        labels = self._algharb_kind_labels()
        names = {s.id: s.name for s in self.browse([i.get("student_id") for i in c._algharb_split_items()
                                                     if i.get("student_id")]).exists()}
        row["split"] = [{"student": names.get(i.get("student_id"), ""), "kind": i.get("kind"),
                         "label": labels.get(i.get("kind"), i.get("kind")), "amount": i.get("amount")}
                        for i in c._algharb_split_items()]
        return row

    @api.model
    def _algharb_collected_by_kind(self, date_from, date_to):
        """What families paid between two dates, by fee (from the invoices' settlements)."""
        Partial = self.env["account.partial.reconcile"].sudo()
        partials = Partial.search([
            ("company_id", "=", self.env.company.id), ("credit_move_id.date", ">=", date_from),
            ("credit_move_id.date", "<=", date_to),
            ("debit_move_id.move_id.move_type", "=", "out_invoice"),
            ("credit_move_id.move_id.move_type", "!=", "out_refund")])  # a credit note is not money received
        moves = self.env["algharb.school.charge"].sudo().search(
            [("move_id", "in", partials.debit_move_id.move_id.ids)]).move_id
        out = defaultdict(float)
        for move in moves:
            split = move._algharb_split()
            kinds = {row["key"]: row["kind"] for row in split["lines"]}
            for partial, _payment, amounts in split["partials"]:
                if partial in partials:
                    for key, amount in amounts.items():
                        out[kinds[key]] += amount
        return {kind: round(amount, 2) for kind, amount in out.items() if amount}

    @api.model
    def _algharb_year_by_kind(self, year):
        """Per fee over a school year: billed (less credit notes), collected, still due and, of that, overdue
        (past the invoice's due date), taxes included; with the families behind each overdue amount."""
        charges = self.env["algharb.school.charge"].sudo().search([
            ("company_id", "=", self.env.company.id), ("year_id", "=", year.id), ("move_id.state", "=", "posted"),
            ("move_id.move_type", "=", "out_invoice")])
        kind_of = {c.move_line_id.id: c.kind for c in charges}
        billed, due = defaultdict(float), defaultdict(float)
        late = defaultdict(lambda: defaultdict(float))  # fee -> family -> overdue
        today = fields.Date.context_today(self)
        for move in charges.move_id:
            credits = move.line_ids.filtered(
                lambda l: l.account_id.account_type == "asset_receivable").matched_credit_ids
            notes = move._algharb_credit_notes()
            # Credit notes made in Odoo do not name the lines: their fees come from what they settled.
            refunds = credits.filtered(lambda p: p.credit_move_id.move_id in notes
                                       and not p.credit_move_id.move_id._algharb_credited_lines())
            # Only part-settled or credited invoices need their lines settled one by one.
            if refunds or (credits and not move.currency_id.is_zero(move.amount_residual)):
                split = move._algharb_split()
                rows = [(row["key"], row["total"], row["residual"]) for row in split["lines"]]
                refunded = defaultdict(float)
                for partial, _payment, amounts in split["partials"]:
                    if partial in refunds:
                        for key, amount in amounts.items():
                            refunded[key] += amount
            else:
                rows = [(l.id, l.price_total, 0.0 if credits else l.price_total) for l in move.invoice_line_ids]
                refunded = defaultdict(float)
            for key, amount in notes._algharb_credited_lines().items():
                refunded[key] += amount / 100.0
            for key, total, residual in rows:
                if key in kind_of:
                    billed[kind_of[key]] += total - refunded.get(key, 0.0)
                    due[kind_of[key]] += residual
                    if residual and move._algharb_is_late(today):
                        late[kind_of[key]][move.partner_id] += residual
        return [{"kind": kind, "billed": round(billed[kind], 2), "collected": round(billed[kind] - due[kind], 2),
                 "due": round(due[kind], 2), "overdue": round(sum(late[kind].values()), 2),
                 "late": [{"family_id": family.id, "family": family.name, "amount": round(amount, 2)}
                          for family, amount in sorted(late[kind].items(), key=lambda x: (-x[1], x[0].name or ""))
                          if round(amount, 2) > 0]} for kind in sorted(billed, key=lambda k: KIND_ORDER.get(k, 9))]

    @api.model
    def algharb_school_dashboard(self):
        result = super().algharb_school_dashboard()
        if result.get("year"):
            today = fields.Date.context_today(self)
            result["collected_by_kind"] = {
                "month": fields.Date.to_string(today.replace(day=1)),
                "kinds": [{"kind": kind, "amount": amount} for kind, amount in sorted(
                    self._algharb_collected_by_kind(today.replace(day=1), today).items(),
                    key=lambda x: KIND_ORDER.get(x[0], 9))]}
            year = self.env["algharb.school.year"]._current()
            result["by_kind_year"] = self._algharb_year_by_kind(year)
        return result


def _float(env, value):
    try:
        return float(str(value).replace(",", ".").replace(" ", "")) if value not in (None, "", False) else 0.0
    except ValueError:
        raise UserError(env._("Enter the amounts as numbers."))
