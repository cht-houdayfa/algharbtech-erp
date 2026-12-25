from calendar import monthrange
from collections import defaultdict
from datetime import date, timedelta

from odoo import api, fields, models
from odoo.exceptions import UserError

from ..lib.instalments import months_to_bill
from ..lib.school import combined_discount, month_start, net_amount, school_months, sibling_discounts

KINDS = [("registration", "Registration"), ("insurance", "School Insurance"), ("tuition", "Tuition"),
         ("transport", "Transport"), ("canteen", "Canteen")]
YEARLY_KINDS = ("registration", "insurance")  # billed once per pupil and school year, never discounted
VAT_FIELD = {
    "registration": "algharb_school_vat_tuition", "insurance": "algharb_school_vat_insurance",
    "tuition": "algharb_school_vat_tuition",
    "transport": "algharb_school_vat_transport", "canteen": "algharb_school_vat_canteen",
}


def month_end(month):
    return month.replace(day=monthrange(month.year, month.month)[1])


class AlgharbSchoolCharge(models.Model):
    """A fee billed to a family: one per pupil, month and kind (registration and insurance once per school year)."""
    _name = "algharb.school.charge"
    _description = "School Fee"
    _order = "month desc, guardian_id, student_id, id"

    student_id = fields.Many2one("algharb.student", string="Pupil", required=True, ondelete="restrict", index=True)
    guardian_id = fields.Many2one("res.partner", string="Guardian", required=True, ondelete="restrict", index=True)
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    currency_id = fields.Many2one(related="company_id.currency_id")
    year_id = fields.Many2one("algharb.school.year", string="School Year", ondelete="restrict", index=True)
    month = fields.Date(string="Month", required=True, index=True)
    kind = fields.Selection(KINDS, string="Fee", required=True)
    amount = fields.Monetary(string="Amount")
    discount = fields.Float(string="Discount (%)")
    net = fields.Monetary(string="Net Amount", compute="_compute_net", store=True)
    move_id = fields.Many2one("account.move", string="Invoice", ondelete="set null", index=True)
    move_line_id = fields.Many2one("account.move.line", string="Invoice Line", ondelete="set null")
    released = fields.Boolean(string="To Bill Again", copy=False,
                              help="Corrected in full by a credit note: the fee is billed again with the next bills.")
    credited = fields.Monetary(string="Credited", compute="_compute_credited",
                               help="Corrected by credit notes, before taxes like the net amount.")
    active_charge = fields.Boolean(compute="_compute_active_charge", string="Billed",
                                   help="False once its invoice is cancelled: the fee can be billed again.")

    @api.depends("amount", "discount")
    def _compute_net(self):
        for charge in self:
            charge.net = float(net_amount(charge.amount, charge.discount))

    @api.depends("move_line_id")
    def _compute_credited(self):
        lines = self.env["account.move.line"].sudo()._read_group(
            [("algharb_credited_line_id", "in", self.move_line_id.ids), ("parent_state", "=", "posted")],
            ["algharb_credited_line_id"], ["price_subtotal:sum"])
        amounts = {line.id: amount for line, amount in lines}
        for charge in self:
            charge.credited = amounts.get(charge.move_line_id.id, 0.0)

    @api.depends("move_id.state")
    def _compute_active_charge(self):
        for charge in self:
            charge.active_charge = bool(charge.move_id) and charge.move_id.state != "cancel"

    # ------------------------------------------------------------------ billing

    @api.model
    def _algharb_month(self, value):
        try:
            month = fields.Date.to_date(value) if value else fields.Date.context_today(self)
        except (TypeError, ValueError):
            month = None
        if not isinstance(month, date):
            raise UserError(self.env._("Choose a valid month."))
        return month_start(month)

    @api.model
    def _algharb_billed_keys(self, students, months, year):
        """(student, month, kind) already billed on an invoice that is not cancelled; the yearly fees per year."""
        months = months if isinstance(months, (list, tuple)) else [months]
        charges = self.search([
            ("student_id", "in", students.ids), ("move_id", "!=", False), ("move_id.state", "!=", "cancel"),
            ("released", "=", False),
            "|", ("month", "in", list(months)), "&", ("kind", "in", YEARLY_KINDS), ("year_id", "=", year.id),
        ])
        keys = set()
        for charge in charges:
            keys.add((charge.student_id.id, "year" if charge.kind in YEARLY_KINDS else charge.month, charge.kind))
        return keys

    @api.model
    def _algharb_yearly_billed(self, year):
        """{(pupil id, kind)}: the yearly fees of `year` already billed on an invoice that is not cancelled."""
        charges = self.search([("year_id", "=", year.id), ("kind", "in", YEARLY_KINDS), ("move_id", "!=", False),
                               ("move_id.state", "!=", "cancel"), ("released", "=", False)])
        return {(c.student_id.id, c.kind) for c in charges}

    @api.model
    def _algharb_billing_lines(self, month):
        """Fees of a month not billed yet, grouped by guardian: {guardian: [line dict]}."""
        company = self.env.company
        month = self._algharb_month(month)
        year = self.env["algharb.school.year"].search([
            ("company_id", "=", company.id), ("date_start", "<=", month_end(month)), ("date_end", ">=", month),
        ], limit=1)
        if not year:
            raise UserError(self.env._("No school year covers this month."))
        students = self.env["algharb.student"].search([
            ("company_id", "=", company.id), ("class_id.year_id", "=", year.id),
            ("enrolment_date", "<=", month_end(month)),
            "|", ("state", "=", "enrolled"), ("leave_date", ">=", month),
        ])
        by_guardian = defaultdict(lambda: self.env["algharb.student"])
        for student in students:
            by_guardian[student.guardian_id] |= student
        # Families paying each term or the whole year are billed the rest of the period at its first bill.
        year_months = [m for m in school_months(year.date_start, year.date_end)]
        Plan = self.env["algharb.school.pay.plan"]
        plans = {p.guardian_id.id: p.frequency for p in Plan.search([
            ("guardian_id", "in", [g.id for g in by_guardian]), ("year_id", "=", year.id)])}
        all_months = sorted({m for g in by_guardian for m in months_to_bill(year_months, plans.get(g.id, "monthly"), month)}
                            | {month})
        billed = self._algharb_billed_keys(students, all_months, year)
        result = {}
        sibling_pct = company.algharb_school_sibling_discount
        previous = month_start(month - timedelta(days=1))
        meal_counts, billed_meals = {}, set()
        if company.algharb_school_meal_price:
            per_meal = students.filtered(lambda s: s.canteen_plan == "meal")
            groups = self.env["algharb.school.meal"]._read_group(
                [("student_id", "in", per_meal.ids), ("date", ">=", previous), ("date", "<", month)],
                ["student_id"], ["__count"])
            meal_counts = {student.id: count for student, count in groups}
            billed_meals = {(c.student_id.id, c.month, c.kind) for c in self.search([
                ("student_id", "in", list(meal_counts)), ("kind", "=", "canteen"), ("month", "=", previous),
                ("move_id", "!=", False), ("move_id.state", "!=", "cancel"), ("released", "=", False)])}
        for guardian, children in by_guardian.items():
            frequency = plans.get(guardian.id, "monthly")
            months = months_to_bill(year_months, frequency, month)
            plan_pct = company._algharb_plan_discount(frequency)
            siblings = sibling_discounts(
                [(c.id, (c.enrolment_date, c.id)) for c in children if c.level_id.tuition], sibling_pct)
            lines = []
            for child in children.sorted(lambda c: (c.enrolment_date, c.id)):
                level = child.level_id
                for kind, amount in child._algharb_yearly_fees(year):
                    if (child.id, "year", kind) not in billed:
                        lines.append({
                            "student": child, "kind": kind, "amount": amount, "discount": 0.0,
                            "net": float(net_amount(amount, 0)), "vat": company[VAT_FIELD[kind]], "month": month,
                        })
                tuition = level._algharb_fees(year)["tuition"]
                fees = []
                if tuition:
                    fees.append(("tuition", tuition,
                                 float(combined_discount(siblings.get(child.id, 0), child.scholarship, plan_pct))))
                if child.transport and child._algharb_transport_fee():
                    fees.append(("transport", child._algharb_transport_fee(), 0.0))
                if child.canteen and child.canteen_plan == "month" and company.algharb_school_canteen_fee:
                    fees.append(("canteen", company.algharb_school_canteen_fee, 0.0))
                for when in months:
                    if child.enrolment_date and child.enrolment_date > month_end(when):
                        continue
                    if child.state != "enrolled" and (not child.leave_date or child.leave_date < when):
                        continue
                    for kind, amount, discount in fees:
                        if (child.id, when, kind) in billed:
                            continue
                        lines.append({
                            "student": child, "kind": kind, "amount": amount, "discount": discount,
                            "net": float(net_amount(amount, discount)), "vat": company[VAT_FIELD[kind]], "month": when,
                        })
                # Pupils on the per-meal plan pay the meals they took the month before, once.
                meals = meal_counts.get(child.id, 0)
                if meals and (child.id, previous, "canteen") not in billed_meals:
                    amount = meals * company.algharb_school_meal_price
                    lines.append({
                        "student": child, "kind": "canteen", "amount": amount, "discount": 0.0, "net": float(net_amount(amount, 0)),
                        "vat": company[VAT_FIELD["canteen"]], "month": previous, "quantity": meals,
                        "price": company.algharb_school_meal_price,
                    })
            if lines:
                result[guardian] = lines
        return year, month, result

    def _algharb_label(self, kind, student, month, lang, meals=None):
        env = self.with_context(lang=lang).env
        kinds = dict(self.with_context(lang=lang)._fields["kind"]._description_selection(env))
        period = student.class_id.year_id.name if kind in YEARLY_KINDS else f"{month.month:02d}/{month.year}"
        label = f"{kinds[kind]} – {student.name} ({student.class_id.name}) – {period}"
        return f"{label} – {env._('%s meals', meals)}" if meals else label

    @api.model
    def _algharb_bill_month(self, month, invoice_date=None):
        """Posts one customer invoice per family for the fees of the month not billed yet. Returns the invoices."""
        if not self.env.user.has_group("algharb_school_ma.group_school_user"):
            raise UserError(self.env._("Only the school's staff can bill school fees."))
        year, month, plan = self._algharb_billing_lines(month)
        if not plan:
            raise UserError(self.env._("Every fee of this month is already billed."))
        company = self.env.company
        taxes = company.algharb_ma_sale_taxes()
        for lines in plan.values():
            for line in lines:
                if line["vat"] != "0" and not taxes.get(line["vat"]):
                    raise UserError(self.env._("No active sale VAT at %s%%.", line["vat"]))
        inv_date = fields.Date.to_date(invoice_date) if invoice_date else fields.Date.context_today(self)
        # School fees are due by the 10th of the month billed (or on the invoice date when billed later).
        due_date = max(inv_date, month.replace(day=10))
        moves = self.env["account.move"]
        for guardian, lines in plan.items():
            lang = guardian.lang or self.env.lang
            Move = self.env["account.move"].with_context(lang=lang)
            exempt = any(line["vat"] == "0" for line in lines)
            narration = Move.env._("Fees exempt from VAT (article 91 of the General Tax Code).") if exempt else False
            move = Move.create({
                "move_type": "out_invoice", "partner_id": guardian.id, "company_id": company.id,
                "invoice_date": inv_date, "invoice_date_due": due_date,
                "invoice_origin": Move.env._("School fees %(month)s", month=self._algharb_period_label(lines, month)),
                "narration": narration,
                "invoice_line_ids": [(0, 0, {
                    "name": self._algharb_label(line["kind"], line["student"], line.get("month", month), lang,
                                                line.get("quantity")),
                    "quantity": line.get("quantity", 1), "price_unit": line.get("price", line["amount"]),
                    "discount": line["discount"],
                    **company._algharb_income_vals(line["kind"]),
                    "tax_ids": [(6, 0, [taxes[line["vat"]]])] if line["vat"] != "0" else [(5, 0, 0)],
                }) for line in lines],
            })
            invoice_lines = move.invoice_line_ids.filtered(lambda l: l.display_type == "product").sorted("sequence")
            self.create([{
                "student_id": line["student"].id, "guardian_id": guardian.id, "company_id": company.id,
                "year_id": year.id, "month": line.get("month", month), "kind": line["kind"], "amount": line["amount"],
                "discount": line["discount"], "move_id": move.id, "move_line_id": aml.id,
            } for line, aml in zip(lines, invoice_lines)])
            move.action_post()
            move._algharb_apply_credits()
            moves |= move
        return moves

    @api.model
    def _algharb_period_label(self, lines, month):
        months = sorted({line.get("month", month) for line in lines if line["kind"] not in YEARLY_KINDS} | {month})
        first, last = months[0], months[-1]
        if first == last:
            return f"{first.month:02d}/{first.year}"
        return f"{first.month:02d}/{first.year} – {last.month:02d}/{last.year}"


class AccountMove(models.Model):
    _inherit = "account.move"

    def _algharb_credit_line_row(self, line, total, left):
        row = super()._algharb_credit_line_row(line, total, left)
        charge = self.env["algharb.school.charge"].sudo().search([("move_line_id", "=", line.id)], limit=1)
        if charge:
            row.update({"student": charge.student_id.name, "kind": charge.kind})
        return row

    def algharb_credit_info(self):
        info = super().algharb_credit_info()
        info["school"] = any(row.get("kind") for row in info["lines"])
        return info

    def _algharb_credited(self, note, wanted, rows, rebill=False, **kw):
        """rebill: the fees corrected in full are billed again with the next bills; else they are given up."""
        super()._algharb_credited(note, wanted, rows, **kw)
        if rebill:
            full = [line.id for line, amount in wanted.items()
                    if self.currency_id.compare_amounts(amount, rows[line][1]) == 0]
            self.env["algharb.school.charge"].sudo().search([("move_line_id", "in", full)]).released = True

    def _algharb_apply_credits(self):
        """Settles a new family invoice with what the family paid in advance (a cheque deposited before its
        period was billed, a yearly payment), oldest credit first."""
        for move in self.filtered(lambda m: m.state == "posted" and m.payment_state in ("not_paid", "partial")):
            widget = move.invoice_outstanding_credits_debits_widget or {}
            for credit in sorted(widget.get("content") or [], key=lambda c: (c.get("date") or "", c["id"])):
                if self.env["account.move.line"].browse(credit["id"]).move_id.algharb_credit_rest == "refund":
                    continue  # to give back to the family
                if move.currency_id.is_zero(move.amount_residual):
                    break
                move.js_assign_outstanding_line(credit["id"])
