import re

from odoo import api, fields, models
from odoo.exceptions import UserError
from odoo.tools import float_compare, float_is_zero

from .pos_config import _dt

HIDDEN_PRODUCTS = (
    "algharb_sale_ma.product_frontend_line",
    "point_of_sale.product_product_tip",
    "pos_sale.default_downpayment_product",
)


class PosSession(models.Model):
    _inherit = "pos.session"

    # Expected cash recorded at closing: Odoo's balance fields then also count the closing entries.
    algharb_cash_expected = fields.Float("Expected Cash at Closing", readonly=True, copy=False)

    algharb_debt_payment_ids = fields.One2many("algharb.pos.debt.payment", "session_id", "Debt Payments")

    def _algharb_orders(self):
        return self.order_ids.filtered(lambda o: o.state in ("paid", "done", "invoiced"))

    def _algharb_cash_expected(self):
        """Opening cash, plus cash takings (less change and refunds), plus cash put in or taken out.
        Once closed, the amount recorded at closing: the statement then also holds the closing entries."""
        self.ensure_one()
        if self.state == "closed" and self.algharb_cash_expected:
            return self.currency_id.round(self.algharb_cash_expected)
        cash = self.payment_method_ids.filtered(lambda m: m.type == "cash")
        taken = sum(self._algharb_orders().payment_ids.filtered(lambda p: p.payment_method_id in cash).mapped("amount"))
        moves = sum(self.sudo().statement_line_ids.mapped("amount")) if self.state != "closed" else 0.0
        return self.currency_id.round(self.cash_register_balance_start + taken + moves)

    def _algharb_summary(self):
        self.ensure_one()
        orders = self._algharb_orders()
        return {
            "id": self.id,
            "name": self.name,
            "register": self.config_id.name,
            "register_id": self.config_id.id,
            "state": "open" if self.state == "opened" else self.state,
            "user": self.user_id.name,
            "start": _dt(self.start_at),
            "stop": _dt(self.stop_at),
            "orders": len(orders),
            "total": self.currency_id.round(sum(orders.mapped("amount_total"))),
            "currency": self.currency_id.name,
        }

    def _algharb_open(self):
        self.ensure_one()
        self.config_id._algharb_check_user()
        if self.config_id.company_id != self.env.company:
            raise UserError(self.env._("This till is not one of the company's."))
        if self.state != "opened":
            raise UserError(self.env._("This session is not open: open the till first."))

    def _algharb_price(self, product):
        """Unit price before discount, VAT included, and the VAT rate, as the till shows them."""
        config = self.config_id
        price = config.pricelist_id._get_product_price(product, 1.0) if config.pricelist_id else product.lst_price
        taxes = product.taxes_id.filtered(lambda t: t.company_id == self.company_id)
        res = taxes.compute_all(price, self.currency_id, 1.0, product=product)
        rate = sum(t.amount for t in taxes if t.amount_type == "percent") / 100.0 if taxes else 0.0
        return price, res["total_included"], rate, taxes

    def algharb_pos_categories(self):
        """The till's product categories that hold something to sell, in their own order."""
        self.ensure_one()
        self._algharb_open()
        used = self.env["product.template"].sudo().search([
            ("sale_ok", "=", True), ("pos_categ_ids", "!=", False),
            ("company_id", "in", (False, self.company_id.id))]).pos_categ_ids
        return [{"id": c.id, "name": c.name} for c in used.sorted(lambda c: (c.sequence, c.name or ""))]

    def algharb_pos_catalog(self, query="", limit=24, category_id=False):
        """Products the till can sell, searched by name, internal reference or barcode, or by category."""
        self.ensure_one()
        self._algharb_open()
        query = (query or "").strip()[:100]
        domain = [("sale_ok", "=", True), ("company_id", "in", (False, self.company_id.id))]
        if query:
            domain += ["|", "|", ("name", "ilike", query), ("default_code", "ilike", query), ("barcode", "=", query)]
        if category_id:
            domain.append(("pos_categ_ids", "child_of", int(category_id)))
        # Technical products: the frontend's free-text line, Odoo's tips and down payments.
        hidden = [self.env["ir.model.data"]._xmlid_to_res_id(x, raise_if_not_found=False) for x in HIDDEN_PRODUCTS]
        hidden = [i for i in hidden if i]
        if hidden:
            domain.append(("id", "not in", hidden))
        limit = min(max(int(limit or 24), 1), 60)
        products = self.env["product.product"].search(domain, order="name", limit=limit)
        warehouse = self.config_id.picking_type_id.warehouse_id
        stock = products.with_context(warehouse_id=warehouse.id) if warehouse else products
        qty = {p.id: p.qty_available for p in stock}
        images = products._algharb_image_versions()
        rows = []
        for product in products:
            _price, incl, rate, _taxes = self._algharb_price(product)
            rows.append({
                "id": product.id, "name": product.name, "code": product.default_code or "",
                "barcode": product.barcode or "", "price": self.currency_id.round(incl), "vat": rate,
                "uom": product.uom_id.name, "qty": qty[product.id] if product.is_storable else None,
                "tracking": product.tracking, "image": images[product.id],
                # Sold by weight (or any divisible unit): the till then takes decimals.
                "weighed": product._algharb_weighed(),
            })
        return rows

    def _algharb_lot_split(self, product, qty):
        """Lots to sell from, first to expire first, in the till's warehouse: [(lot name, quantity)].
        Expired lots are never sold."""
        self.ensure_one()
        picking_type = self.config_id.picking_type_id
        location = picking_type.default_location_src_id or picking_type.warehouse_id.lot_stock_id
        quants = self.env["stock.quant"].sudo().search([
            ("product_id", "=", product.id), ("location_id", "child_of", location.id),
            ("lot_id", "!=", False), ("quantity", ">", 0)])
        now = fields.Datetime.now()
        available = {}
        for quant in quants:
            lot = quant.lot_id
            if lot.expiration_date and lot.expiration_date <= now:
                continue
            available[lot] = available.get(lot, 0.0) + quant.quantity - quant.reserved_quantity
        far = fields.Datetime.to_datetime("9999-12-31")
        lots = sorted((lot for lot, q in available.items() if q > 0),
                      key=lambda lot: (lot.removal_date or lot.expiration_date or far, lot.name))
        split, left = [], qty
        for lot in lots:
            if left <= 0:
                break
            take = min(left, available[lot])
            if product.tracking == "serial":
                take = min(take, 1.0)
            split.append((lot.name, take))
            left -= take
        if left > 1e-6:
            raise UserError(self.env._(
                "Not enough %(product)s in stock in lots that have not expired (%(qty)s missing).",
                product=product.display_name, qty=f"{left:g}"))
        return split

    @api.model
    def _algharb_customer_domain(self):
        company = self.env.company
        return [("company_id", "in", (False, company.id)), ("id", "!=", company.partner_id.id),
                ("user_ids", "=", False), ("type", "=", "contact")]

    def algharb_pos_customers(self, query="", limit=8):
        """Customers to put on a sale, searched by name, ICE or phone."""
        self.ensure_one()
        self.config_id._algharb_check_user()
        query = (query or "").strip()[:100]
        if len(query) < 2:
            return []
        domain = self._algharb_customer_domain() + [
            "|", "|", "|", ("name", "ilike", query), ("ma_ice", "=like", query + "%"),
            ("phone", "ilike", query), ("email", "ilike", query)]
        partners = self.env["res.partner"].search(domain, order="customer_rank desc, name", limit=min(int(limit or 8), 20))
        return [self._algharb_customer_hit(p) for p in partners]

    @api.model
    def _algharb_customer_hit(self, partner):
        return {"id": partner.id, "name": partner.name, "ice": partner.ma_ice or "", "city": partner.city or "",
                "phone": partner.phone or "", "is_company": partner.is_company,
                "balance": partner._algharb_debt_balance()}

    def algharb_pos_customer_create(self, name, phone=""):
        """A new customer from the till: a name and a phone number. A phone already known is refused, so the
        same person does not get two accounts."""
        self.ensure_one()
        self._algharb_open()
        name, phone = (name or "").strip()[:128], (phone or "").strip()[:32]
        if not name:
            raise UserError(self.env._("Enter the customer's name."))
        if phone:
            digits = re.sub(r"\D", "", phone)[-9:]
            if len(digits) < 9:
                raise UserError(self.env._("Enter a phone number of at least 9 digits."))
            # Numbers are typed with or without spaces and country code: compare the last nine digits.
            for other in self.env["res.partner"].search(self._algharb_customer_domain() + [("phone", "!=", False)]):
                if re.sub(r"\D", "", other.phone)[-9:] == digits:
                    raise UserError(self.env._("This phone number is already %s's.", other.name))
        partner = self.env["res.partner"].sudo().create({
            "name": name, "phone": phone or False, "customer_rank": 1, "is_company": False,
            "company_id": self.company_id.id, "lang": self.env.user.lang,
            "country_id": self.company_id.country_id.id})
        return self._algharb_customer_hit(partner.with_env(self.env))

    def algharb_pos_sell(self, lines, payments, partner_id=False, invoice=False):
        """Records a paid sale: Odoo's pos.order, its payments (change given back in cash) and its stock move;
        lots of tracked products are taken first to expire first. With invoice, Odoo also posts the
        customer invoice (the customer is then required).

        lines: [{"product_id", "qty", "discount" (percent)}]; payments: [{"method_id", "amount"}].
        Returns the receipt.
        """
        self.ensure_one()
        self._algharb_open()
        if not lines:
            raise UserError(self.env._("Add at least one product."))
        Product = self.env["product.product"]
        order_lines = []
        for line in lines[:200]:
            product = Product.browse(int(line.get("product_id") or 0)).exists()
            if not product or not product.sale_ok or product.company_id not in (self.company_id, self.env["res.company"]):
                raise UserError(self.env._("A product cannot be sold here. Reload the till."))
            try:
                qty = float(line.get("qty") or 0)
                discount = float(line.get("discount") or 0)
            except (TypeError, ValueError):
                qty, discount = 0, -1
            if qty <= 0:
                raise UserError(self.env._("Enter a positive quantity for %s.", product.display_name))
            if not 0 <= discount <= 100:
                raise UserError(self.env._("The discount is between 0 and 100%."))
            if product.tracking == "serial" and qty != int(qty):
                raise UserError(self.env._("%s is sold by whole units.", product.display_name))
            price, _incl, _rate, taxes = self._algharb_price(product)
            values = {"product_id": product.id, "discount": discount, "price_unit": price,
                      "price_subtotal_incl": 0, "tax_ids": [(6, 0, taxes.ids)]}
            if product.is_storable and product.tracking == "lot":
                for lot_name, lot_qty in self._algharb_lot_split(product, qty):
                    order_lines.append((0, 0, {**values, "qty": lot_qty, "price_subtotal": price * lot_qty,
                                               "pack_lot_ids": [(0, 0, {"lot_name": lot_name})]}))
            elif product.is_storable and product.tracking == "serial":
                order_lines.append((0, 0, {**values, "qty": qty, "price_subtotal": price * qty, "pack_lot_ids": [
                    (0, 0, {"lot_name": lot_name}) for lot_name, _q in self._algharb_lot_split(product, qty)]}))
            else:
                order_lines.append((0, 0, {**values, "qty": qty, "price_subtotal": price * qty}))
        partner = self.env["res.partner"]
        if partner_id:
            partner = partner.search(self._algharb_customer_domain() + [("id", "=", int(partner_id))], limit=1)
            if not partner:
                raise UserError(self.env._("Choose a customer of the company."))
        if invoice and not partner:
            raise UserError(self.env._("Choose the customer to invoice."))
        method_types = {m.id: m.type for m in self.config_id._algharb_methods()}
        if not partner and any(method_types.get(int(p.get("method_id") or 0)) == "pay_later"
                               and float(p.get("amount") or 0) > 0 for p in payments or []):
            raise UserError(self.env._("Choose the customer who buys on credit."))
        order = self.env["pos.order"].create({
            "session_id": self.id,
            "company_id": self.company_id.id,
            "partner_id": partner.id or False,
            "to_invoice": bool(invoice),
            "amount_total": 0, "amount_paid": 0, "amount_tax": 0, "amount_return": 0,
            "lines": order_lines,
        })
        order.lines._onchange_amount_line_all()
        order._compute_prices()
        total = order.amount_total
        methods = self.config_id._algharb_methods()
        currency = self.currency_id
        given, cash_given, on_credit = 0.0, 0.0, 0.0
        entries = []
        for pay in payments or []:
            method = methods.filtered(lambda m: m.id == int(pay.get("method_id") or 0))
            if not method:
                raise UserError(self.env._("Choose a payment method of this till."))
            try:
                amount = currency.round(float(pay.get("amount") or 0))
            except (TypeError, ValueError):
                amount = 0
            if amount <= 0:
                continue
            entries.append((method, amount))
            given += amount
            if method.type == "cash":
                cash_given += amount
            elif method.type == "pay_later":
                on_credit += amount
        change = currency.round(given - total)
        if float_compare(change, 0, precision_rounding=currency.rounding) < 0:
            raise UserError(self.env._("The payments do not cover the total."))
        if float_compare(change, cash_given, precision_rounding=currency.rounding) > 0:
            raise UserError(self.env._("Only cash can give change: card payments cannot exceed the total."))
        if on_credit and float_compare(change, 0, precision_rounding=currency.rounding) > 0:
            raise UserError(self.env._("The amount on credit is more than what is left to pay."))
        for method, amount in entries:
            order.add_payment({"pos_order_id": order.id, "amount": amount, "payment_method_id": method.id,
                               "payment_date": fields.Datetime.now()})
        if not float_is_zero(change, precision_rounding=currency.rounding):
            cash = methods.filtered(lambda m: m.type == "cash")[:1]
            order.add_payment({"pos_order_id": order.id, "amount": -change, "payment_method_id": cash.id,
                               "payment_date": fields.Datetime.now(), "is_change": True, "name": self.env._("return")})
            order.amount_return = change
        order._process_saved_order(False)
        return order.algharb_pos_ticket()

    def algharb_pos_session_detail(self):
        """The session as the Z report shows it: sales, payments per method, VAT per rate, cash to count."""
        self.ensure_one()
        self.config_id._algharb_check_user()
        if self.config_id.company_id != self.env.company:
            raise UserError(self.env._("This till is not one of the company's."))
        orders = self._algharb_orders()
        currency = self.currency_id
        methods = {}
        for payment in orders.payment_ids:
            key = payment.payment_method_id
            row = methods.setdefault(key.id, {"id": key.id, "name": key.name, "type": key.type, "amount": 0.0, "count": 0})
            row["amount"] += payment.amount
            row["count"] += 0 if payment.is_change else 1
        for row in methods.values():
            row["amount"] = currency.round(row["amount"])
        result = {
            **self._algharb_summary(),
            "taxes": orders._algharb_tax_rows(),
            "untaxed": currency.round(sum(orders.mapped("amount_total")) - sum(orders.mapped("amount_tax"))),
            "tax": currency.round(sum(orders.mapped("amount_tax"))),
            "methods": sorted(methods.values(), key=lambda r: (r["type"] != "cash", r["name"])),
            "opening_cash": currency.round(self.cash_register_balance_start),
            "cash_expected": self._algharb_cash_expected(),
            "cash_counted": currency.round(self.cash_register_balance_end_real) if self.state == "closed" else False,
            "cash_difference": currency.round(self.cash_register_balance_end_real - self._algharb_cash_expected())
            if self.state == "closed" else False,
            "company": self.company_id.name,
            "warehouse": self.config_id.picking_type_id.warehouse_id.name or "",
            "register_methods": [{"id": m.id, "name": m.name, "type": m.type} for m in self.config_id._algharb_methods()],
            "cash_moves": [{
                # Odoo writes "<session>-<cash in|out>-<reason>".
                "id": line.id, "amount": line.amount, "date": _dt(line.create_date),
                "reason": (line.payment_ref or "").removeprefix(f"{self.name}-").split("-", 1)[-1],
                "user": line.create_uid.name,
            # Before closing, the cash journal's statement lines are the cash moves only.
            } for line in (self.sudo().statement_line_ids - self.sudo().algharb_debt_payment_ids.statement_line_id
                           ).sorted("create_date") if self.state != "closed"],
            "debt_payments": [p._algharb_row() for p in self.algharb_debt_payment_ids],
            "list": [{
                "id": o.id, "name": o.pos_reference or o.name, "date": _dt(o.date_order), "total": o.amount_total,
                "refund": bool(o.refunded_order_id), "customer": o.partner_id.name or "", "invoice": o.account_move.name or "",
                "methods": ", ".join(o.payment_ids.filtered(lambda p: not p.is_change).payment_method_id.mapped("name")),
            } for o in orders.sorted("date_order", reverse=True)],
        }
        return result

    def algharb_pos_cash_move(self, kind, amount, reason):
        """Cash put in or taken out of the drawer during the session (Odoo's cash in/out)."""
        self.ensure_one()
        self._algharb_open()
        if kind not in ("in", "out"):
            raise UserError(self.env._("Choose cash in or cash out."))
        try:
            amount = self.currency_id.round(float(amount))
        except (TypeError, ValueError):
            amount = 0
        if amount <= 0:
            raise UserError(self.env._("Enter a positive amount."))
        reason = (reason or "").strip()[:100]
        if not reason:
            raise UserError(self.env._("Enter the reason of the cash move."))
        if kind == "out" and amount > self._algharb_cash_expected():
            raise UserError(self.env._("There is not that much cash in the drawer."))
        label = self.env._("Cash in") if kind == "in" else self.env._("Cash out")
        self.try_cash_in_out(kind, amount, reason, False, {"translatedType": label})
        return self.algharb_pos_session_detail()

    def algharb_pos_close(self, counted_cash, notes=""):
        """Closes the session with the cash counted in the drawer: Odoo posts the sales, payments and any
        cash difference, and the session's stock moves."""
        self.ensure_one()
        self._algharb_open()
        try:
            counted = float(counted_cash)
        except (TypeError, ValueError):
            counted = -1
        if counted < 0:
            raise UserError(self.env._("Enter the cash counted in the drawer."))
        self.algharb_cash_expected = self._algharb_cash_expected()
        result = self.post_closing_cash_details(counted)
        if result.get("successful"):
            self.update_closing_control_state_session((notes or "")[:500])
            result = self.close_session_from_ui()
        if not result.get("successful"):
            raise UserError(result.get("message") or self.env._("Odoo could not close the session."))
        # The session's sales on credit are in accounting now: settle them with what was already paid.
        (self.order_ids.partner_id | self.algharb_debt_payment_ids.partner_id)._algharb_match_debts()
        return self.algharb_pos_session_detail()

    @api.model
    def algharb_pos_sessions(self, offset=0, limit=20):
        """Sessions of the company's tills, latest first."""
        self.env["pos.config"]._algharb_check_user()
        domain = [("config_id.company_id", "=", self.env.company.id)]
        offset, limit = max(int(offset or 0), 0), min(max(int(limit or 20), 1), 100)
        sessions = self.search(domain, order="start_at desc, id desc", offset=offset, limit=limit)
        return {"rows": [s._algharb_summary() for s in sessions], "total": self.search_count(domain)}
