from odoo import api, fields, models
from odoo.exceptions import UserError

from .pos_config import _dt


class AlgharbPosDebtPayment(models.Model):
    """Money a customer brings to the till for what they owe. The accounting is Odoo's: a line in the
    drawer's cash statement (counted when the till is closed), or a customer payment for a card."""
    _name = "algharb.pos.debt.payment"
    _description = "Debt Paid at the Till"
    _order = "date desc, id desc"

    partner_id = fields.Many2one("res.partner", required=True, index=True, ondelete="restrict")
    session_id = fields.Many2one("pos.session", required=True, index=True, ondelete="restrict")
    company_id = fields.Many2one(related="session_id.company_id", store=True, index=True)
    currency_id = fields.Many2one(related="session_id.currency_id")
    method_id = fields.Many2one("pos.payment.method", required=True, ondelete="restrict")
    amount = fields.Monetary(required=True)
    date = fields.Datetime(required=True, default=fields.Datetime.now, index=True)
    user_id = fields.Many2one("res.users", required=True, default=lambda self: self.env.user)
    statement_line_id = fields.Many2one("account.bank.statement.line", ondelete="restrict")
    payment_id = fields.Many2one("account.payment", ondelete="restrict")

    def _algharb_row(self):
        self.ensure_one()
        return {"id": self.id, "customer_id": self.partner_id.id, "customer": self.partner_id.name,
                "amount": self.amount, "method": self.method_id.name, "type": self.method_id.type,
                "date": _dt(self.date), "user": self.user_id.sudo().name}


class ResPartner(models.Model):
    _inherit = "res.partner"

    # ------------------------------------------------------------------ what is owed
    @api.model
    def _algharb_open_credit_domain(self):
        """Payments on the customer account that accounting does not hold yet: Odoo posts them when the
        session closes (an invoiced sale is posted at once, on its invoice)."""
        return [("payment_method_id.journal_id", "=", False), ("pos_order_id.account_move", "=", False),
                ("pos_order_id.state", "in", ("paid", "done")), ("session_id.state", "!=", "closed"),
                ("company_id", "=", self.env.company.id)]

    @api.model
    def _algharb_debts(self, partners=None):
        """{customer: balance} in the company: what accounting has them owing (invoices, sales on credit,
        less payments), plus the sales on credit of the tills still open."""
        company = self.env.company
        debts = {}
        domain = [("account_id.account_type", "=", "asset_receivable"), ("parent_state", "=", "posted"),
                  ("company_id", "=", company.id), ("reconciled", "=", False), ("partner_id", "!=", False)]
        credit_domain = self._algharb_open_credit_domain()
        if partners is not None:
            accounting = partners.commercial_partner_id
            domain.append(("partner_id", "in", accounting.ids))
            credit_domain.append(("pos_order_id.partner_id.commercial_partner_id", "in", accounting.ids))
        for partner, amount in self.env["account.move.line"].sudo()._read_group(
                domain, ["partner_id"], ["amount_residual:sum"]):
            debts[partner.id] = debts.get(partner.id, 0.0) + amount
        for payment in self.env["pos.payment"].sudo().search(credit_domain):
            partner = payment.pos_order_id.partner_id.commercial_partner_id
            debts[partner.id] = debts.get(partner.id, 0.0) + payment.amount
        return {self.browse(pid): company.currency_id.round(amount) for pid, amount in debts.items()}

    def _algharb_debt_balance(self):
        if not self:
            return 0.0
        self.ensure_one()
        return self._algharb_debts(self).get(self.commercial_partner_id, 0.0)

    def _algharb_match_debts(self):
        """Settles the oldest debts with the payments received, as far as accounting holds both."""
        for partner in self.commercial_partner_id:
            lines = self.env["account.move.line"].sudo().search([
                ("partner_id", "=", partner.id), ("company_id", "=", self.env.company.id),
                ("account_id.account_type", "=", "asset_receivable"), ("parent_state", "=", "posted"),
                ("reconciled", "=", False)], order="date, id")
            for account in lines.account_id:
                same = lines.filtered(lambda l, a=account: l.account_id == a)
                if any(l.amount_residual > 0 for l in same) and any(l.amount_residual < 0 for l in same):
                    same.reconcile()

    # ------------------------------------------------------------------ API for the frontend
    @api.model
    def algharb_debt_list(self, query="", offset=0, limit=20):
        """Customers who owe something, the largest debt first, with their last payment at the till."""
        self.env["pos.config"]._algharb_check_user()
        currency = self.env.company.currency_id
        owed = {p: b for p, b in self._algharb_debts().items() if currency.compare_amounts(b, 0) > 0}
        total = sum(owed.values())
        count = len(owed)
        query = (query or "").strip().lower()[:100]
        if query:
            owed = {p: b for p, b in owed.items()
                    if query in (p.name or "").lower() or query in (p.phone or "").replace(" ", "")}
        ranked = sorted(owed.items(), key=lambda i: (-i[1], i[0].name or ""))
        offset, limit = max(int(offset or 0), 0), min(max(int(limit or 20), 1), 100)
        Payment = self.env["algharb.pos.debt.payment"]
        rows = []
        for partner, balance in ranked[offset:offset + limit]:
            last = Payment.search([("partner_id", "=", partner.id), ("company_id", "=", self.env.company.id)], limit=1)
            rows.append({"id": partner.id, "name": partner.name, "phone": partner.phone or "", "balance": balance,
                         "last_payment": _dt(last.date) if last else False, "last_amount": last.amount})
        return {"rows": rows, "total": len(ranked), "count": count, "sum": currency.round(total),
                "currency": currency.name}

    def _algharb_debt_customer(self):
        """This customer, if the till's user may see them."""
        self.env["pos.config"]._algharb_check_user()
        partner = self.search(self.env["pos.session"]._algharb_customer_domain() + [("id", "in", self.ids)], limit=1)
        if not partner:
            raise UserError(self.env._("Choose a customer of the company."))
        return partner

    def algharb_debt_detail(self, limit=100):
        """The customer's notebook page: what they owe, and what made it (sales on credit, invoices) or
        reduced it (payments), latest first; and the open tills that can take a payment."""
        partner = self._algharb_debt_customer()
        company = self.env.company
        accounting = partner.commercial_partner_id
        entries = []
        for payment in self.env["pos.payment"].sudo().search([
                ("payment_method_id.journal_id", "=", False), ("company_id", "=", company.id),
                ("pos_order_id.partner_id.commercial_partner_id", "=", accounting.id),
                ("pos_order_id.state", "in", ("paid", "done", "invoiced"))]):
            order = payment.pos_order_id
            entries.append({"kind": "refund" if payment.amount < 0 else "sale", "ref": order.pos_reference or order.name,
                            "order_id": order.id, "invoice_id": False, "date": _dt(order.date_order),
                            "amount": payment.amount,
                            "products": ", ".join(order.lines.product_id.mapped("name")[:4])})
        payments = self.env["algharb.pos.debt.payment"].search([
            ("partner_id.commercial_partner_id", "=", accounting.id), ("company_id", "=", company.id)])
        for payment in payments:
            entries.append({"kind": "payment", "ref": payment.method_id.name, "order_id": False, "invoice_id": False,
                            "date": _dt(payment.date), "amount": -payment.amount, "products": ""})
        # Everything else in accounting: invoices not made at the till and their payments.
        ours = payments.sudo().statement_line_id.move_id | payments.sudo().payment_id.move_id
        for line in self.env["account.move.line"].sudo().search([
                ("partner_id", "=", accounting.id), ("company_id", "=", company.id), ("parent_state", "=", "posted"),
                ("account_id.account_type", "=", "asset_receivable"), ("move_id", "not in", ours.ids),
                ("move_id.pos_session_ids", "=", False), ("move_id.pos_order_ids", "=", False),
                ("move_id.pos_payment_ids", "=", False)]):
            move = line.move_id
            invoice = move.is_sale_document()
            entries.append({"kind": "invoice" if invoice and line.balance > 0 else "payment" if line.balance < 0 else "other",
                            "ref": move.name, "order_id": False, "invoice_id": move.id if invoice else False,
                            "date": f"{line.date} 12:00:00", "amount": line.balance, "products": ""})
        entries.sort(key=lambda e: e["date"], reverse=True)
        sessions = self.env["pos.session"].search([("company_id", "=", company.id), ("state", "=", "opened")])
        return {
            "id": partner.id, "name": partner.name, "phone": partner.phone or "",
            "balance": partner._algharb_debt_balance(), "currency": company.currency_id.name,
            "entries": entries[:min(max(int(limit or 100), 1), 500)],
            "tills": [{"id": s.id, "register": s.config_id.name, "methods": [
                {"id": m.id, "name": m.name, "type": m.type}
                for m in s.config_id._algharb_methods() if m.type != "pay_later"]} for s in sessions],
        }

    def algharb_debt_pay(self, session_id, method_id, amount):
        """The customer pays back all or part of what they owe, at an open till. Returns what is left."""
        partner = self._algharb_debt_customer()
        session = self.env["pos.session"].browse(int(session_id or 0)).exists()
        if not session:
            raise UserError(self.env._("Open a till to take a payment."))
        session._algharb_open()
        method = session.config_id._algharb_methods().filtered(
            lambda m: m.id == int(method_id or 0) and m.type != "pay_later")
        if not method:
            raise UserError(self.env._("Choose a payment method of this till."))
        currency = session.currency_id
        try:
            amount = currency.round(float(amount or 0))
        except (TypeError, ValueError):
            amount = 0
        if amount <= 0:
            raise UserError(self.env._("Enter a positive amount."))
        # One payment at a time per customer: two tills must not both take the last dirham.
        accounting = partner.commercial_partner_id
        self.env.cr.execute("SELECT id FROM res_partner WHERE id = %s FOR UPDATE", [accounting.id])
        balance = partner._algharb_debt_balance()
        if currency.compare_amounts(amount, balance) > 0:
            raise UserError(self.env._("%(customer)s owes %(balance)s only.", customer=partner.name,
                                       balance=currency.format(balance)))
        label = self.env._("Debt payment: %s", partner.name)
        values = {"partner_id": partner.id, "session_id": session.id, "method_id": method.id, "amount": amount}
        if method.type == "cash":
            line = self.env["account.bank.statement.line"].sudo().with_context(no_retrieve_partner=True).create({
                "journal_id": method.journal_id.id, "pos_session_id": session.id, "partner_id": accounting.id,
                "amount": amount, "date": fields.Date.context_today(self), "payment_ref": f"{session.name}-{label}",
                "counterpart_account_id": accounting.with_company(session.company_id).property_account_receivable_id.id})
            values["statement_line_id"] = line.id
        else:
            payment = self.env["account.payment"].sudo().create({
                "payment_type": "inbound", "partner_type": "customer", "partner_id": accounting.id, "amount": amount,
                "journal_id": method.journal_id.id, "currency_id": currency.id, "memo": f"{session.name}-{label}",
                "pos_session_id": session.id, "pos_payment_method_id": method.id})
            payment.action_post()
            values["payment_id"] = payment.id
        self.env["algharb.pos.debt.payment"].sudo().create(values)
        partner._algharb_match_debts()
        return {"balance": partner._algharb_debt_balance(), "amount": amount}
