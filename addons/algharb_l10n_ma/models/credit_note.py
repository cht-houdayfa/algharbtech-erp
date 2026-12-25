from odoo import fields, models
from odoo.exceptions import AccessError, UserError
from odoo.tools import format_date

BILLING = "account.group_account_invoice"


class AccountMoveLine(models.Model):
    _inherit = "account.move.line"

    algharb_credited_line_id = fields.Many2one("account.move.line", string="Line Corrected", copy=False, index="btree_not_null",
                                               ondelete="set null", help="On a credit note: the invoice line it corrects.")


class AccountMove(models.Model):
    """Correcting a posted customer invoice: a numbered credit note that names it, for all or part of it. The
    invoice itself is never changed nor deleted."""
    _inherit = "account.move"

    algharb_credit_reason = fields.Char(string="Reason of the Correction", copy=False, readonly=True)
    algharb_credit_rest = fields.Selection(
        [("keep", "Deducted from the next invoices"), ("refund", "To give back")], string="Amount Already Paid",
        copy=False, readonly=True)

    # ------------------------------------------------------------------ what is left to correct

    def _algharb_credit_notes(self):
        """The posted credit notes of this invoice, those made in Odoo included."""
        self.ensure_one()
        return self.search([("reversed_entry_id", "=", self.id), ("move_type", "=", "out_refund"),
                            ("state", "=", "posted")], order="invoice_date, id")

    def _algharb_credit_left(self):
        """(amount of the invoice not credited yet, {line: (total, left)}), taxes included."""
        self.ensure_one()
        notes, currency = self._algharb_credit_notes(), self.currency_id
        left = currency.round(self.amount_total - sum(notes.mapped("amount_total")))
        credited = {}
        for line in notes.invoice_line_ids:
            if line.algharb_credited_line_id:
                key = line.algharb_credited_line_id.id
                credited[key] = credited.get(key, 0.0) + line.price_total
        rows = {}
        for line in self.invoice_line_ids.filtered(lambda l: l.display_type == "product").sorted(lambda l: (l.sequence, l.id)):
            mine = currency.round(line.price_total - credited.get(line.id, 0.0))
            rows[line] = (line.price_total, max(0.0, min(mine, left)) if line.price_total >= 0 else min(0.0, mine))
        return left, rows

    def _algharb_can_credit(self):
        self.ensure_one()
        return (self.move_type == "out_invoice" and self.state == "posted" and not self._algharb_from_pos()
                and self.currency_id.compare_amounts(self._algharb_credit_left()[0], 0) > 0)

    def _algharb_from_pos(self):
        """A till's invoice is corrected by a return at the till, which also moves the goods and the cash."""
        return "pos_order_ids" in self._fields and bool(self.sudo().pos_order_ids)

    def _algharb_credit_line_row(self, line, total, left):
        return {"id": line.id, "name": line.name or "", "total": total, "left": left}

    def algharb_credit_info(self):
        """For the invoice's page: what can still be corrected and what was; for a credit note, what it corrects."""
        self.ensure_one()
        self.check_access("read")
        sale = self.move_type == "out_invoice" and self.state == "posted"
        left, rows = self._algharb_credit_left() if sale else (0.0, {})
        original = self.reversed_entry_id if self.move_type == "out_refund" else self.browse()
        return {
            "can_credit": sale and self.env.user.has_group(BILLING) and self._algharb_can_credit(), "left": left,
            "paid": self.currency_id.round(self.amount_total - self.amount_residual) if sale else 0.0,
            "lines": [self._algharb_credit_line_row(line, *amounts) for line, amounts in rows.items()],
            "credits": [{"id": n.id, "name": n.name, "date": fields.Date.to_string(n.invoice_date), "total": n.amount_total,
                         "residual": n.amount_residual, "reason": n.algharb_credit_reason or "",
                         "by": n.sudo().create_uid.name or ""} for n in self._algharb_credit_notes()] if sale else [],
            "original": {"id": original.id, "name": original.name} if original else None,
            "reason": self.algharb_credit_reason or "", "rest": self.algharb_credit_rest or None,
            "by": self.sudo().create_uid.name if original else "",
        }

    # ------------------------------------------------------------------ correcting

    def _algharb_credit_wanted(self, lines, left, rows):
        """{line: amount, taxes included} asked, checked; None asks for all that is left."""
        currency = self.currency_id
        if lines is None:
            return {line: rest for line, (total, rest) in rows.items() if rest or not total}
        by_id = {line.id: line for line in rows}
        wanted = {}
        for item in lines:
            line = by_id.get(int(item.get("id") or 0))
            try:
                amount = currency.round(float(item.get("amount") or 0))
            except (TypeError, ValueError):
                amount = 0.0
            if not line or line in wanted:
                raise UserError(self.env._("Choose the lines to correct again."))
            if amount <= 0:
                raise UserError(self.env._("%s: enter the amount to correct.", line.name))
            if currency.compare_amounts(amount, rows[line][1]) > 0:
                raise UserError(self.env._("%(line)s: at most %(left)s can still be corrected.", line=line.name,
                                           left=currency.format(rows[line][1])))
            wanted[line] = amount
        if not wanted:
            raise UserError(self.env._("Choose at least one line to correct."))
        if currency.compare_amounts(sum(wanted.values()), left) > 0:
            raise UserError(self.env._("At most %s can still be corrected on this invoice.", currency.format(left)))
        return wanted

    def algharb_credit_create(self, reason, lines=None, date=None, rest="keep", **kw):
        """Posts the credit note of the invoice: everything left, or lines [{id, amount (taxes included)}].
        It first settles what is unpaid on the invoice; what was already paid beyond that is kept for the
        customer's other invoices (rest="keep") or waits to be given back (rest="refund")."""
        self.ensure_one()
        if not self.env.user.has_group(BILLING):
            raise AccessError(self.env._("Only people who bill customers can correct an invoice."))
        self.check_access("write")
        self.lock_for_update()  # two corrections at the same moment
        reason = " ".join(str(reason or "").split())[:200]
        if not reason:
            raise UserError(self.env._("Write the reason of the correction: it is printed on the credit note."))
        if self._algharb_from_pos():
            raise UserError(self.env._("This invoice comes from the point of sale: record a return there."))
        if self.move_type != "out_invoice" or self.state != "posted":
            raise UserError(self.env._("Only a validated customer invoice can be corrected."))
        if not self._algharb_can_credit():
            raise UserError(self.env._("This invoice is already corrected in full."))
        today = fields.Date.context_today(self)
        try:
            day = fields.Date.to_date(date) if date else today
        except ValueError:
            raise UserError(self.env._("The date of the credit note is not valid.")) from None
        if day < self.invoice_date or day > max(today, self.invoice_date):
            raise UserError(self.env._("The credit note is dated between the invoice (%s) and today.",
                                       format_date(self.env, self.invoice_date)))
        left, rows = self._algharb_credit_left()
        wanted = self._algharb_credit_wanted(lines, left, rows)
        note = self._reverse_moves([{
            "invoice_date": day, "date": day, "invoice_date_due": day, "ref": False, "ma_payment_mode": False,
            "algharb_credit_reason": reason, "algharb_credit_rest": "refund" if rest == "refund" else "keep",
        }])
        note._algharb_credit_trim(self, wanted, left, rows)
        note.action_post()  # Odoo settles the invoice's unpaid part with it
        if note.algharb_credit_rest == "keep":
            note._algharb_credit_use(self.search([
                ("company_id", "=", self.company_id.id), ("move_type", "=", "out_invoice"), ("state", "=", "posted"),
                ("commercial_partner_id", "=", self.commercial_partner_id.id), ("currency_id", "=", self.currency_id.id),
                ("payment_state", "in", ("not_paid", "partial")), ("amount_residual", ">", 0),
            ], order="invoice_date_due, invoice_date, id"))
        self.message_post(body=self.env._("Corrected by %(note)s: %(reason)s", note=note.name, reason=reason))
        self._algharb_credited(note, wanted, rows, **kw)
        return {"id": note.id, "name": note.name, "total": note.amount_total, "residual": note.amount_residual}

    def _algharb_credited(self, note, wanted, rows, **kw):
        """Hook: once the credit note is posted."""

    def _algharb_credit_trim(self, invoice, wanted, left, rows):
        """Keeps on the drafted copy only the lines and amounts to correct, each naming the line it corrects."""
        self.ensure_one()
        currency = invoice.currency_id
        copies = self.invoice_line_ids.sorted("id")
        pairs = dict(zip(copies, invoice.invoice_line_ids.sorted("id"), strict=True))
        whole = wanted.keys() == rows.keys() and all(
            currency.compare_amounts(amount, rows[line][0]) == 0 for line, amount in wanted.items())
        drop, changed = self.env["account.move.line"], self.env["account.move.line"]
        updates = []
        for copy, line in pairs.items():
            if line not in wanted:
                if not whole:
                    drop |= copy
                continue
            vals = {"algharb_credited_line_id": line.id}
            if currency.compare_amounts(wanted[line], line.price_total) != 0:
                # Part of a line corrects its price, not a quantity: orders stay fully invoiced.
                net = line.price_unit * line.quantity * (1 - line.discount / 100.0)
                vals.update(quantity=1, discount=0, price_unit=net * wanted[line] / line.price_total)
                if "sale_line_ids" in line._fields:
                    vals["sale_line_ids"] = [(5,)]
                changed |= copy
            updates.append((1, copy.id, vals))
        self.write({"invoice_line_ids": updates + [(2, line.id) for line in drop]})
        for _attempt in range(3):  # rounding the tax may add a centime
            over = currency.round(self.amount_total - left)
            if over <= 0 or not changed:
                break
            changed[-1:].price_unit -= over

    def _algharb_credit_use(self, invoices):
        """Pays these invoices with what is left of these credit notes."""
        for note in self:
            for invoice in invoices:
                if note.currency_id.is_zero(note.amount_residual):
                    break
                receivable = (note | invoice).line_ids.filtered(
                    lambda l: l.account_id.account_type == "asset_receivable" and not l.reconciled)
                if len(receivable.move_id) == 2 and len(receivable.account_id) == 1:
                    receivable.reconcile()

    def _post(self, soft=True):
        posted = super()._post(soft=soft)
        for invoice in posted.filtered(lambda m: m.move_type == "out_invoice" and not m._algharb_from_pos()):
            invoice.search([
                ("company_id", "=", invoice.company_id.id), ("move_type", "=", "out_refund"), ("state", "=", "posted"),
                ("commercial_partner_id", "=", invoice.commercial_partner_id.id), ("currency_id", "=", invoice.currency_id.id),
                ("algharb_credit_rest", "=", "keep"), ("amount_residual", ">", 0),
            ], order="invoice_date, id")._algharb_credit_use(invoice)
        return posted
