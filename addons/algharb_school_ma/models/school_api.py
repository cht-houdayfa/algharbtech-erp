from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError

from ..lib.allocation import KIND_ORDER

LANGS = {"ar": "ar_001", "fr": "fr_FR", "en": "en_US"}


def _num(env, value, label, maximum=None):
    try:
        amount = float(value or 0)
    except (TypeError, ValueError):
        raise UserError(env._("%s must be a number.", label)) from None
    if amount < 0 or (maximum is not None and amount > maximum):
        raise UserError(env._("%s is out of range.", label))
    return amount


def _date(env, value, label, required=False):
    if not value:
        if required:
            raise UserError(env._("%s is required.", label))
        return False
    try:
        return fields.Date.to_date(value)
    except (TypeError, ValueError):
        raise UserError(env._("%s is not a valid date.", label)) from None


def _ds(value):
    return fields.Date.to_string(value) if value else None


class AlgharbStudent(models.Model):
    """Web frontend API of the school: organisation, pupils, monthly billing and families' payments."""
    _inherit = "algharb.student"

    # ------------------------------------------------------------------ helpers

    @api.model
    def _algharb_check(self, manager=False):
        group = "algharb_school_ma.group_school_manager" if manager else "algharb_school_ma.group_school_user"
        if not self.env.user.has_group(group):
            raise AccessError(self.env._("Only the school's director can change this.") if manager
                              else self.env._("Only the school's staff can use this screen."))

    @api.model
    def _algharb_get(self, model, record_id):
        record = self.env[model].with_context(active_test=False).browse(int(record_id or 0)).exists()
        if not record or record.company_id != self.env.company:
            raise UserError(self.env._("This record no longer exists."))
        return record

    def _algharb_row(self):
        self.ensure_one()
        return {
            "id": self.id, "name": self.name, "name_latin": self.name_latin or "", "massar_code": self.massar_code or "",
            "birth_date": _ds(self.birth_date), "gender": self.gender or "",
            "class_id": self.class_id.id or None, "class_name": self.class_id.name or "",
            "level_name": self.level_id.name or "", "year_name": self.class_id.year_id.name or "",
            "guardian_id": self.guardian_id.id, "guardian_name": self.guardian_id.name,
            "guardian_phone": self.guardian_id.phone or "", "enrolment_date": _ds(self.enrolment_date),
            "state": self.state, "leave_date": _ds(self.leave_date), "transport": self.transport,
            "canteen": self.canteen, "scholarship": self.scholarship, "note": self.note or "",
            "route_id": self.route_id.id or None, "route_name": self.route_id.name or "", "stop_id": self.stop_id.id or None,
            "stop_name": self.stop_id.name or "", "return_route_id": self.return_route_id.id or None,
            "return_route_name": self.return_route_id.name or "", "return_stop_id": self.return_stop_id.id or None,
            "return_stop_name": self.return_stop_id.name or "", "canteen_plan": self.canteen_plan, "allergies": self.allergies or "",
        }

    @api.model
    def _algharb_year_row(self, year):
        return {"id": year.id, "name": year.name, "date_start": _ds(year.date_start), "date_end": _ds(year.date_end)}

    @api.model
    def _algharb_level_row(self, level):
        return {"id": level.id, "name": level.name, "cycle": level.cycle, "sequence": level.sequence,
                "tuition": level.tuition, "registration": level.registration, "insurance": level.insurance,
                "active": level.active}

    @api.model
    def _algharb_class_row(self, cls):
        return {"id": cls.id, "name": cls.name, "year_id": cls.year_id.id, "year_name": cls.year_id.name,
                "level_id": cls.level_id.id, "level_name": cls.level_id.name, "capacity": cls.capacity,
                "teacher": cls.teacher or "", "students": cls.student_count}

    @api.model
    def _algharb_settings(self):
        c = self.env.company
        return {
            "transport_fee": c.algharb_school_transport_fee, "canteen_fee": c.algharb_school_canteen_fee,
            "meal_price": c.algharb_school_meal_price,
            "sibling_discount": c.algharb_school_sibling_discount, "vat_tuition": c.algharb_school_vat_tuition,
            "vat_transport": c.algharb_school_vat_transport, "vat_canteen": c.algharb_school_vat_canteen,
            "vat_insurance": c.algharb_school_vat_insurance,
        }

    @api.model
    def _algharb_receivable_lines(self, partners):
        return self.env["account.move.line"].search([
            ("company_id", "=", self.env.company.id), ("partner_id", "in", partners.ids),
            ("account_id.account_type", "=", "asset_receivable"), ("parent_state", "=", "posted"),
            ("reconciled", "=", False),
        ])

    @api.model
    def _algharb_balances(self, partners):
        balances = dict.fromkeys(partners.ids, 0.0)
        overdue = dict.fromkeys(partners.ids, 0.0)
        today = fields.Date.context_today(self)
        for line in self._algharb_receivable_lines(partners):
            balances[line.partner_id.id] += line.amount_residual
            if line.amount_residual > 0 and (line.date_maturity or line.date) < today:
                overdue[line.partner_id.id] += line.amount_residual
        return balances, overdue

    # ------------------------------------------------------------------ overview and organisation

    @api.model
    def algharb_school_overview(self):
        self._algharb_check()
        company = self.env.company
        year = self.env["algharb.school.year"]._current()
        students = self.search([("company_id", "=", company.id), ("state", "=", "enrolled")])
        current = students.filtered(lambda s: year and s.class_id.year_id == year)
        guardians = current.guardian_id
        balances, overdue = self._algharb_balances(guardians)
        month = fields.Date.context_today(self).replace(day=1)
        charges = self.env["algharb.school.charge"].search([
            ("company_id", "=", company.id), ("month", "=", month), ("move_id.state", "=", "posted")])
        to_bill = 0
        if year:
            try:
                _y, _m, plan = self.env["algharb.school.charge"]._algharb_billing_lines(month)
                to_bill = len(plan)
            except UserError:
                to_bill = 0
        classes = year.class_ids if year else self.env["algharb.school.class"]
        return {
            "year": self._algharb_year_row(year) if year else None,
            "students": len(current), "unassigned": len(students - current), "families": len(guardians),
            "classes": [self._algharb_class_row(c) for c in classes],
            "boys": len(current.filtered(lambda s: s.gender == "male")),
            "girls": len(current.filtered(lambda s: s.gender == "female")),
            "transport": len(current.filtered("transport")), "canteen": len(current.filtered("canteen")),
            "receivable": sum(v for v in balances.values() if v > 0),
            "overdue": sum(overdue.values()),
            "month": _ds(month), "month_billed": sum(c.net - c.credited for c in charges),
            "month_invoices": len(charges.move_id), "families_to_bill": to_bill,
            "currency": company.currency_id.name,
            "manager": self.env.user.has_group("algharb_school_ma.group_school_manager"),
        }

    @api.model
    def algharb_school_setup(self, year_id=None):
        """Years, levels, classes of a year (the current one by default) and the fee settings."""
        self._algharb_check()
        Year = self.env["algharb.school.year"]
        years = Year.search([("company_id", "=", self.env.company.id)])
        year = self._algharb_get("algharb.school.year", year_id) if year_id else Year._current()
        levels = self.env["algharb.school.level"].with_context(active_test=False).search(
            [("company_id", "=", self.env.company.id)])
        return {
            "years": [self._algharb_year_row(y) for y in years],
            "year_id": year.id or None,
            "levels": [self._algharb_level_row(level) for level in levels],
            "classes": [self._algharb_class_row(c) for c in year.class_ids] if year else [],
            "settings": self._algharb_settings(),
            "manager": self.env.user.has_group("algharb_school_ma.group_school_manager"),
            "currency": self.env.company.currency_id.name,
        }

    @api.model
    def algharb_school_year_save(self, vals):
        self._algharb_check(manager=True)
        name = (vals.get("name") or "").strip()
        if not name:
            raise UserError(self.env._("Give the school year a name, e.g. 2026-2027."))
        data = {"name": name, "date_start": _date(self.env, vals.get("date_start"), self.env._("The start"), True),
                "date_end": _date(self.env, vals.get("date_end"), self.env._("The end"), True)}
        if vals.get("id"):
            year = self._algharb_get("algharb.school.year", vals["id"])
            year.write(data)
        else:
            year = self.env["algharb.school.year"].create({**data, "company_id": self.env.company.id})
        return self._algharb_year_row(year)

    @api.model
    def algharb_school_level_save(self, vals):
        self._algharb_check(manager=True)
        name = (vals.get("name") or "").strip()
        if not name:
            raise UserError(self.env._("Give the level a name, e.g. CE1."))
        if vals.get("cycle") not in ("preschool", "primary", "middle", "high"):
            raise UserError(self.env._("Choose the cycle of the level."))
        data = {"name": name, "cycle": vals["cycle"],
                "tuition": _num(self.env, vals.get("tuition"), self.env._("The monthly tuition")),
                "registration": _num(self.env, vals.get("registration"), self.env._("The registration fee")),
                "sequence": int(_num(self.env, vals.get("sequence") or 10, self.env._("The order")))}
        if "insurance" in vals:
            data["insurance"] = _num(self.env, vals.get("insurance"), self.env._("The insurance fee"))
        if vals.get("id"):
            level = self._algharb_get("algharb.school.level", vals["id"])
            level.write({**data, "active": bool(vals.get("active", True))})
        else:
            level = self.env["algharb.school.level"].create({**data, "company_id": self.env.company.id})
        return self._algharb_level_row(level)

    @api.model
    def algharb_school_class_save(self, vals):
        self._algharb_check(manager=True)
        name = (vals.get("name") or "").strip()
        if not name:
            raise UserError(self.env._("Give the class a name, e.g. CE1-A."))
        year = self._algharb_get("algharb.school.year", vals.get("year_id"))
        level = self._algharb_get("algharb.school.level", vals.get("level_id"))
        data = {"name": name, "year_id": year.id, "level_id": level.id,
                "capacity": int(_num(self.env, vals.get("capacity") or 0, self.env._("The capacity"))),
                "teacher": (vals.get("teacher") or "").strip() or False}
        if vals.get("id"):
            cls = self._algharb_get("algharb.school.class", vals["id"])
            cls.write(data)
        else:
            if self.env["algharb.school.class"].search_count([("year_id", "=", year.id), ("name", "=", name)]):
                raise UserError(self.env._("Class names are unique in a school year."))
            cls = self.env["algharb.school.class"].create(data)
        return self._algharb_class_row(cls)

    @api.model
    def algharb_school_settings_save(self, vals):
        self._algharb_check(manager=True)
        data = {
            "algharb_school_transport_fee": _num(self.env, vals.get("transport_fee"), self.env._("The transport fee")),
            "algharb_school_canteen_fee": _num(self.env, vals.get("canteen_fee"), self.env._("The canteen fee")),
            "algharb_school_sibling_discount": _num(self.env, vals.get("sibling_discount"),
                                                    self.env._("The sibling discount"), 100),
        }
        if "meal_price" in vals:
            data["algharb_school_meal_price"] = _num(self.env, vals.get("meal_price"), self.env._("The meal price"))
        for key in ("vat_tuition", "vat_transport", "vat_canteen", "vat_insurance"):
            if key == "vat_insurance" and key not in vals:
                continue
            value = str(vals.get(key) or "0")
            if value not in ("0", "10", "20"):
                raise UserError(self.env._("Choose exempt, 10% or 20%."))
            data[f"algharb_school_{key}"] = value
        # The director is not a settings administrator: only these fields of their own company are written.
        self.env.company.sudo().write(data)
        return self._algharb_settings()

    # ------------------------------------------------------------------ pupils

    @api.model
    def algharb_school_students(self, search=None, class_id=None, state="enrolled"):
        self._algharb_check()
        domain = [("company_id", "=", self.env.company.id)]
        if state in ("enrolled", "left"):
            domain.append(("state", "=", state))
        if class_id:
            domain.append(("class_id", "=", int(class_id)))
        if search:
            domain += ["|", "|", "|", ("name", "ilike", search), ("name_latin", "ilike", search),
                       ("massar_code", "ilike", search), ("guardian_id.name", "ilike", search)]
        return [s._algharb_row() for s in self.search(domain, limit=500)]

    @api.model
    def algharb_school_student_detail(self, student_id):
        self._algharb_check()
        student = self._algharb_get("algharb.student", student_id)
        charges = self.env["algharb.school.charge"].search([("student_id", "=", student.id)], limit=36)
        kinds = dict(charges._fields["kind"]._description_selection(self.env))
        return {
            **student._algharb_row(),
            "guardian": {"id": student.guardian_id.id, "name": student.guardian_id.name,
                         "phone": student.guardian_id.phone or "", "email": student.guardian_id.email or ""},
            "siblings": [{"id": s.id, "name": s.name, "class_name": s.class_id.name or ""}
                         for s in student.guardian_id.algharb_student_ids - student],
            "charges": [{"id": c.id, "month": _ds(c.month), "kind": c.kind, "kind_label": kinds[c.kind],
                         "amount": c.amount, "discount": c.discount, "net": c.net, "credited": c.credited,
                         "invoice": c.move_id.name or "", "invoice_id": c.move_id.id or None,
                         "invoice_state": c.move_id.state or "", "payment_state": c.move_id.payment_state or ""}
                        for c in charges],
        }

    @api.model
    def _algharb_student_vals(self, vals):
        name = (vals.get("name") or "").strip()
        if not name:
            raise UserError(self.env._("Enter the pupil's name."))
        data = {
            "name": name, "name_latin": (vals.get("name_latin") or "").strip() or False,
            "massar_code": (vals.get("massar_code") or "").strip() or False,
            "birth_date": _date(self.env, vals.get("birth_date"), self.env._("The date of birth")),
            "gender": vals.get("gender") if vals.get("gender") in ("female", "male") else False,
            "transport": bool(vals.get("transport")), "canteen": bool(vals.get("canteen")),
            "scholarship": _num(self.env, vals.get("scholarship"), self.env._("The scholarship"), 100),
            "note": (vals.get("note") or "").strip() or False,
            "class_id": self._algharb_get("algharb.school.class", vals["class_id"]).id if vals.get("class_id") else False,
        }
        if vals.get("enrolment_date"):
            data["enrolment_date"] = _date(self.env, vals["enrolment_date"], self.env._("The enrolment date"))
        if data["massar_code"]:
            from ..lib.school import normalize_massar
            code = normalize_massar(data["massar_code"])
            dup = self.with_context(active_test=False).search(
                [("company_id", "=", self.env.company.id), ("massar_code", "=", code), ("id", "!=", int(vals.get("id") or 0))], limit=1)
            if dup:
                raise UserError(self.env._("This Massar code is already used by %s.", dup.name))
        return data

    @api.model
    def _algharb_guardian(self, vals):
        if vals.get("guardian_id"):
            guardian = self.env["res.partner"].browse(int(vals["guardian_id"])).exists()
            if not guardian or (guardian.company_id and guardian.company_id != self.env.company):
                raise UserError(self.env._("Choose the guardian again."))
            return guardian
        g = vals.get("guardian") or {}
        name = (g.get("name") or "").strip()
        if not name:
            raise UserError(self.env._("Enter the guardian's name or choose an existing family."))
        return self.env["res.partner"].create({
            "name": name, "phone": (g.get("phone") or "").strip() or False,
            "email": (g.get("email") or "").strip() or False, "is_company": False,
            "lang": LANGS.get(g.get("lang"), self.env.lang) if g.get("lang") else self.env.lang,
            "country_id": self.env.company.country_id.id or False, "customer_rank": 1,
        })

    @api.model
    def algharb_school_student_create(self, vals):
        self._algharb_check()
        data = self._algharb_student_vals(vals)
        guardian = self._algharb_guardian(vals)
        student = self.create({**data, "guardian_id": guardian.id, "company_id": self.env.company.id})
        return student._algharb_row()

    @api.model
    def algharb_school_student_update(self, student_id, vals):
        self._algharb_check()
        student = self._algharb_get("algharb.student", student_id)
        data = self._algharb_student_vals({**vals, "id": student.id})
        if vals.get("guardian_id") or vals.get("guardian"):
            data["guardian_id"] = self._algharb_guardian(vals).id
        student.write(data)
        return student._algharb_row()

    @api.model
    def algharb_school_student_leave(self, student_id, leave_date=None, back=False):
        self._algharb_check()
        student = self._algharb_get("algharb.student", student_id)
        if back:
            student.action_reenrol()
        else:
            student.action_leave(_date(self.env, leave_date, self.env._("The leaving date")))
        return student._algharb_row()

    # ------------------------------------------------------------------ billing

    @api.model
    def algharb_school_billing(self, month=None):
        """Preview of the fees of a month not billed yet, by family, and the invoices of the month already posted."""
        self._algharb_check()
        Charge = self.env["algharb.school.charge"]
        month = Charge._algharb_month(month)
        kinds = dict(Charge._fields["kind"]._description_selection(self.env))
        families = []
        try:
            _year, month, plan = Charge._algharb_billing_lines(month)
        except UserError as e:
            plan, error = {}, str(e.args[0]) if e.args else str(e)
        else:
            error = None
        for guardian, lines in sorted(plan.items(), key=lambda kv: kv[0].name or ""):
            lines = sorted(lines, key=lambda l: (l["student"].enrolment_date, l["student"].id, l.get("month", month),
                                                 KIND_ORDER[l["kind"]]))
            families.append({
                "guardian_id": guardian.id, "guardian_name": guardian.name,
                "total": round(sum(l["net"] for l in lines), 2),
                "lines": [{"student": l["student"].name, "class_name": l["student"].class_id.name, "kind": l["kind"],
                           "kind_label": kinds[l["kind"]], "amount": l["amount"], "discount": l["discount"],
                           "net": l["net"], "vat": l["vat"], "meals": l.get("quantity") or 0,
                           "month": _ds(l.get("month", month))} for l in lines],
            })
        billed = Charge.search([("company_id", "=", self.env.company.id), ("month", "=", month),
                                ("move_id", "!=", False), ("move_id.state", "!=", "cancel")]).move_id
        return {
            "month": _ds(month), "error": error, "families": families,
            "total": round(sum(f["total"] for f in families), 2),
            "invoices": [{"id": m.id, "name": m.name, "partner_id": m.partner_id.id, "partner": m.partner_id.name,
                          "total": m.amount_total, "residual": m.amount_residual, "payment_state": m.payment_state,
                          "date": _ds(m.invoice_date)} for m in billed.sorted("name")],
            "currency": self.env.company.currency_id.name,
        }

    @api.model
    def algharb_school_bill(self, month, invoice_date=None):
        self._algharb_check()
        moves = self.env["algharb.school.charge"]._algharb_bill_month(month, invoice_date)
        return {"count": len(moves), "total": sum(moves.mapped("amount_total"))}

    # ------------------------------------------------------------------ families

    @api.model
    def algharb_school_families(self, search=None):
        self._algharb_check()
        students = self.search([("company_id", "=", self.env.company.id)])
        guardians = students.guardian_id
        if search:
            guardians = guardians.filtered_domain(["|", "|", "|", ("name", "ilike", search),
                                                   ("algharb_guardian2_name", "ilike", search), ("phone", "ilike", search),
                                                   ("algharb_student_ids.name", "ilike", search)])
        balances, overdue = self._algharb_balances(guardians)
        rows = []
        for guardian in guardians.sorted("name"):
            children = students.filtered(lambda s, g=guardian: s.guardian_id == g)
            rows.append({
                "id": guardian.id, "name": guardian.name, "phone": guardian.phone or "",
                "children": [{"id": c.id, "name": c.name, "class_name": c.class_id.name or "", "state": c.state}
                             for c in children],
                "balance": round(balances.get(guardian.id, 0.0), 2), "overdue": round(overdue.get(guardian.id, 0.0), 2),
            })
        return rows

    @api.model
    def _algharb_family(self, partner_id):
        guardian = self.env["res.partner"].browse(int(partner_id or 0)).exists()
        if not guardian or not self.search_count([("guardian_id", "=", guardian.id), ("company_id", "=", self.env.company.id)]):
            raise UserError(self.env._("This family no longer exists."))
        return guardian

    @api.model
    def algharb_school_family(self, partner_id):
        self._algharb_check()
        guardian = self._algharb_family(partner_id)
        balances, overdue = self._algharb_balances(guardian)
        company = self.env.company
        invoices = self.env["account.move"].search([
            ("company_id", "=", company.id), ("partner_id", "=", guardian.id),
            ("move_type", "in", ("out_invoice", "out_refund")), ("state", "=", "posted")], limit=36)
        payments = self.env["account.payment"].search([
            ("company_id", "=", company.id), ("partner_id", "=", guardian.id), ("payment_type", "=", "inbound"),
            ("state", "not in", ("draft", "canceled"))], limit=36)
        journals = self.env["account.journal"].search([("company_id", "=", company.id), ("type", "in", ("cash", "bank"))])
        return {
            "id": guardian.id, "name": guardian.name, "phone": guardian.phone or "", "email": guardian.email or "",
            "lang": guardian.lang or "",
            "children": [s._algharb_row() for s in self.search([("guardian_id", "=", guardian.id),
                                                                  ("company_id", "=", company.id)])],
            "balance": round(balances.get(guardian.id, 0.0), 2), "overdue": round(overdue.get(guardian.id, 0.0), 2),
            "invoices": [{"id": m.id, "name": m.name, "date": _ds(m.invoice_date), "due": _ds(m.invoice_date_due),
                          "origin": m.invoice_origin or "", "refund": m.move_type == "out_refund",
                          "original": (m.reversed_entry_id.name or "") if m.move_type == "out_refund" else "",
                          "reason": m.algharb_credit_reason or "",
                          "total": m.amount_total, "residual": m.amount_residual, "payment_state": m.payment_state}
                         for m in invoices],
            "payments": [{"id": p.id, "name": p.name, "date": _ds(p.date), "amount": p.amount,
                          "journal": p.journal_id.name, "memo": p.memo or ""} for p in payments],
            "journals": [{"id": j.id, "name": j.name, "type": j.type} for j in journals],
            "currency": company.currency_id.name,
        }

    @api.model
    def _algharb_receive(self, guardian, amount, journal, pay_date, label, invoices=None):
        """Records ``amount`` received from a family: its oldest open invoices are settled first (one payment per
        invoice, each with its receipt); what is left stays as the family's credit, applied to the next invoices."""
        company = self.env.company
        currency = company.currency_id
        if invoices is None:
            invoices = self.env["account.move"].search([
                ("company_id", "=", company.id), ("partner_id", "=", guardian.id), ("move_type", "=", "out_invoice"),
                ("state", "=", "posted"), ("payment_state", "in", ("not_paid", "partial")), ("amount_residual", ">", 0),
            ], order="invoice_date_due, invoice_date, id")
        left, payments = currency.round(amount), self.env["account.payment"]
        for invoice in invoices:
            if currency.is_zero(left) or left < 0:
                break
            part = min(left, invoice.amount_residual)
            wizard = self.env["account.payment.register"].with_context(
                active_model="account.move", active_ids=invoice.ids).create({
                    "amount": part, "payment_date": pay_date, "journal_id": journal.id,
                    "communication": f"{label} {invoice.name}".strip(), "payment_difference_handling": "open",
                })
            payments |= wizard._create_payments()
            left = currency.round(left - part)
        if currency.compare_amounts(left, 0) > 0:
            advance = self.env["account.payment"].create({
                "payment_type": "inbound", "partner_type": "customer", "partner_id": guardian.id,
                "amount": left, "date": pay_date, "journal_id": journal.id, "company_id": company.id,
                "memo": label,
            })
            advance.action_post()
            payments |= advance
        return payments

    @api.model
    def algharb_school_pay(self, partner_id, amount, method="cash", journal_id=None, date=None, reference=None):
        """Records what a family paid, settling its oldest open invoices first (one payment per invoice, each
        with its receipt). Returns the payments."""
        self._algharb_check()
        guardian = self._algharb_family(partner_id)
        amount = _num(self.env, amount, self.env._("The amount"))
        if amount <= 0:
            raise UserError(self.env._("Enter the amount received."))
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
        pay_date = _date(self.env, date, self.env._("The date")) or fields.Date.context_today(self)
        invoices = self.env["account.move"].search([
            ("company_id", "=", company.id), ("partner_id", "=", guardian.id), ("move_type", "=", "out_invoice"),
            ("state", "=", "posted"), ("payment_state", "in", ("not_paid", "partial")), ("amount_residual", ">", 0),
        ], order="invoice_date_due, invoice_date, id")
        open_total = sum(invoices.mapped("amount_residual"))
        currency = company.currency_id
        if not invoices:
            raise UserError(self.env._("This family has no open invoice."))
        if currency.compare_amounts(amount, open_total) > 0:
            raise UserError(self.env._("The amount is more than what the family owes (%s).", currency.format(open_total)))
        labels = {"cash": self.env._("Cash"), "cheque": self.env._("Cheque"), "transfer": self.env._("Transfer")}
        reference = (reference or "").strip()
        payments = self._algharb_receive(guardian, amount, journal, pay_date,
                                         " ".join(x for x in (labels[method], reference) if x), invoices)
        return {"payments": [{"id": p.id, "name": p.name, "amount": p.amount} for p in payments],
                "balance": round(self._algharb_balances(guardian)[0].get(guardian.id, 0.0), 2)}


class ResPartner(models.Model):
    _inherit = "res.partner"

    algharb_student_ids = fields.One2many("algharb.student", "guardian_id", string="Pupils")
