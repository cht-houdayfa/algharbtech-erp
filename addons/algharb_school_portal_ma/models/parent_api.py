from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError

from odoo.addons.algharb_school_ma.lib.assessment import to_scale
from odoo.addons.algharb_school_ma.lib.school import mention


def _ds(value):
    return value.isoformat() if value else None


def _f(value):
    return round(float(value), 2) if value is not None else None


class AlgharbSchoolParent(models.AbstractModel):
    """The parents' area of the web frontend. Called by the guardian's portal user: every read goes
    through sudo, limited to the children whose guardian is the user's own contact."""
    _name = "algharb.school.parent"
    _description = "School Parents' Area"

    @api.model
    def _algharb_parent(self):
        user = self.env.user
        if not user._is_portal():
            raise AccessError(self.env._("The parents' area is for families."))
        # The second guardian's account acts for the family's contact.
        guardian = user.partner_id.sudo().algharb_family_id or user.partner_id
        Student = self.env["algharb.student"].sudo().with_company(user.company_id)
        children = Student.search([("guardian_id", "=", guardian.id), ("company_id", "=", user.company_id.id)],
                                  order="state, name")
        if not children:
            raise AccessError(self.env._("No pupil is linked to your account."))
        return guardian.sudo(), children, user.company_id.sudo()

    @api.model
    def _algharb_child(self, student_id):
        _guardian, children, _company = self._algharb_parent()
        child = children.filtered(lambda s: s.id == int(student_id or 0))
        if not child:
            raise UserError(self.env._("This pupil is not one of your children."))
        return child

    @api.model
    def _algharb_terms(self, child):
        if not child.class_id:
            return []
        Student = self.env["algharb.student"].sudo()
        rows = []
        for term in ("1", "2"):
            if not Student._algharb_published(child.class_id, term):
                rows.append({"term": term, "published": False})
                continue
            card = child._algharb_report_card(term)
            rows.append({"term": term, "published": True, "average": _f(to_scale(card["average"], card["scale"])),
                         "scale": card["scale"], "rank": card["rank"], "size": card["size"], "mention": card["mention"],
                         "distinction": card["distinction"]})
        return rows

    @api.model
    def _algharb_attendance(self, child):
        year = child.class_id.year_id
        absences = child.absence_ids.filtered(lambda a: not year or a.roll_id.class_id.year_id == year)
        return absences, {
            "absent": len(absences.filtered(lambda a: a.kind == "absent")),
            "unjustified": len(absences.filtered(lambda a: a.kind == "absent" and not a.justified)),
            "late": len(absences.filtered(lambda a: a.kind == "late")),
        }

    @api.model
    def _algharb_open_invoices(self, guardian, company):
        return self.env["account.move"].sudo().search([
            ("company_id", "=", company.id), ("partner_id", "=", guardian.id), ("move_type", "=", "out_invoice"),
            ("state", "=", "posted"), ("payment_state", "in", ("not_paid", "partial")), ("amount_residual", ">", 0),
        ], order="invoice_date_due, invoice_date, id")

    # ------------------------------------------------------------------ API
    @api.model
    def algharb_parent_home(self):
        guardian, children, company = self._algharb_parent()
        Student = self.env["algharb.student"].sudo().with_company(company)
        balances, overdue = Student._algharb_balances(guardian)
        rows = []
        for child in children:
            _absences, counts = self._algharb_attendance(child)
            rows.append({
                "id": child.id, "name": child.name, "class_name": child.class_id.name or "",
                "level_name": child.level_id.name or "", "year_name": child.class_id.year_id.name or "",
                "state": child.state, "terms": self._algharb_terms(child), **counts,
                # The family is asked to check the health record once every school year.
                "health_todo": child.state == "enrolled" and not child._algharb_health_row()["confirmed"],
            })
        next_due = self._algharb_open_invoices(guardian, company)[:1]
        return {
            "name": self.env.user.partner_id.name, "school": company.name, "school_email": company.email or "",
            "school_phone": company.phone or "", "children": rows,
            "balance": round(balances.get(guardian.id, 0.0), 2), "overdue": round(overdue.get(guardian.id, 0.0), 2),
            "next_due": _ds(next_due.invoice_date_due) if next_due else None,
            "currency": company.currency_id.name,
            "card": self.env["algharb.school.card.payment"]._cmi_ready(company),
        }

    @api.model
    def algharb_parent_child(self, student_id, term=None):
        child = self._algharb_child(student_id)
        terms = self._algharb_terms(child)
        published = [t["term"] for t in terms if t["published"]]
        term = str(term) if str(term) in published else (published[-1] if published else None)
        absences, counts = self._algharb_attendance(child)
        result = {
            "id": child.id, "name": child.name, "class_name": child.class_id.name or "",
            "level_name": child.level_id.name or "", "year_name": child.class_id.year_id.name or "",
            "teacher": child.class_id.teacher or "", "state": child.state, "terms": terms, "term": term,
            "absences": [{"date": _ds(a.date), "kind": a.kind, "justified": a.justified, "reason": a.reason or ""}
                         for a in absences.sorted("date", reverse=True)[:60]],
            **counts, "card": None,
            "life": self._algharb_parent_life(child),
        }
        if term:
            card = child._algharb_report_card(term)
            k = card["scale"]
            result["card"] = {
                "scale": k, "tests": card["tests"], "distinction": card["distinction"],
                "subjects": [{"name": s["subject"].name, "coefficient": s["subject"].coefficient,
                              "marks": [_f(to_scale(m, k)) for m in s["marks"]], "average": _f(to_scale(s["average"], k)),
                              "rank": s["rank"]}
                             for s in card["subjects"]],
                "average": _f(to_scale(card["average"], k)), "rank": card["rank"], "size": card["size"],
                "mention": mention(card["average"]), "class_average": _f(to_scale(card["class_average"], k)),
                "best": _f(to_scale(card["best"], k)), "lowest": _f(to_scale(card["lowest"], k)), "remark": card["remark"],
                "competencies": card.get("competencies", []),
            }
        return result

    @api.model
    def _algharb_parent_life(self, child):
        """School life the family sees: decided discipline measures, exit permits and infirmary visits (without the
        office's care note) of the school year."""
        Student = self.env["algharb.student"].sudo()
        since = child.class_id.year_id.date_start or fields.Date.subtract(fields.Date.context_today(self), days=365)
        incidents = self.env["algharb.school.incident"].sudo().search(
            [("student_id", "=", child.id), ("state", "=", "decided"), ("date", ">=", since)], limit=50)
        exits = self.env["algharb.school.exit"].sudo().search([("student_id", "=", child.id), ("out_at", ">=", since)], limit=50)
        visits = self.env["algharb.school.infirmary"].sudo().search([("student_id", "=", child.id), ("at", ">=", since)], limit=50)
        rows = []
        for i in incidents:
            row = Student._algharb_incident_row(i)
            rows.append({k: row[k] for k in ("id", "date", "kind", "description", "measure", "exclusion_from",
                                             "exclusion_days", "decision_note")})
        return {
            "incidents": rows,
            "exits": [{k: v for k, v in Student._algharb_exit_row(e).items()
                       if k in ("id", "out_at", "back_at", "reason", "picked_by", "relation")} for e in exits],
            "visits": [Student._algharb_visit_row(v, staff=False) for v in visits],
        }

    @api.model
    def algharb_parent_account(self):
        guardian, children, company = self._algharb_parent()
        Student = self.env["algharb.student"].sudo().with_company(company)
        balances, overdue = Student._algharb_balances(guardian)
        invoices = self.env["account.move"].sudo().search([
            ("company_id", "=", company.id), ("partner_id", "=", guardian.id),
            ("move_type", "in", ("out_invoice", "out_refund")), ("state", "=", "posted")], limit=36)
        payments = self.env["account.payment"].sudo().search([
            ("company_id", "=", company.id), ("partner_id", "=", guardian.id), ("payment_type", "=", "inbound"),
            ("state", "not in", ("draft", "canceled"))], limit=36)
        Tx = self.env["algharb.school.card.payment"].sudo()
        today = fields.Date.context_today(self)
        # A card payment left on CMI's page blocks a second one for a few minutes only.
        recent = fields.Datetime.subtract(fields.Datetime.now(), minutes=20)
        pending = set(Tx.search([("move_id", "in", invoices.ids), ("state", "=", "pending"),
                                 ("create_date", ">", recent)]).move_id.ids)
        return {
            "name": guardian.name, "school": company.name, "currency": company.currency_id.name,
            "balance": round(balances.get(guardian.id, 0.0), 2), "overdue": round(overdue.get(guardian.id, 0.0), 2),
            "card": Tx._cmi_ready(company),
            "invoices": [{
                "id": m.id, "name": m.name, "date": _ds(m.invoice_date), "due": _ds(m.invoice_date_due),
                "origin": m.invoice_origin or "", "refund": m.move_type == "out_refund", "total": m.amount_total,
                "original": (m.reversed_entry_id.name or "") if m.move_type == "out_refund" else "",
                "reason": m.algharb_credit_reason or "",
                "residual": m.amount_residual, "payment_state": m.payment_state,
                "late": m.move_type == "out_invoice" and m.amount_residual > 0 and bool(m.invoice_date_due)
                and m.invoice_date_due < today,
                "pending_card": m.id in pending and m.amount_residual > 0,
            } for m in invoices],
            "payments": [{"id": p.id, "name": p.name, "date": _ds(p.date), "amount": p.amount,
                          "journal": p.journal_id.name, "memo": p.memo or ""} for p in payments],
        }

    @api.model
    def algharb_parent_card_start(self, invoice_id, lang="fr", ok_url="", fail_url="", callback_url=""):
        """A signed order at CMI for what is left on one of the family's invoices."""
        guardian, _children, company = self._algharb_parent()
        Tx = self.env["algharb.school.card.payment"]
        if not Tx._cmi_ready(company):
            raise UserError(self.env._("Card payment is not available: the school has not set up its CMI account."))
        for url in (ok_url, fail_url, callback_url):
            if not str(url or "").startswith(("https://", "http://")):
                raise UserError(self.env._("Invalid return address."))
        move = self._algharb_open_invoices(guardian, company).filtered(lambda m: m.id == int(invoice_id or 0))
        if not move:
            raise UserError(self.env._("This invoice has nothing left to pay."))
        return Tx._start(move, lang if lang in ("ar", "fr", "en") else "fr", ok_url, fail_url, callback_url)

    @api.model
    def algharb_parent_card_status(self, invoice_id):
        """The last card payment of one of the family's invoices: pending, done, declined or failed."""
        guardian, _children, company = self._algharb_parent()
        move = self.env["account.move"].sudo().browse(int(invoice_id or 0)).exists()
        if not move or move.partner_id != guardian or move.company_id != company:
            raise UserError(self.env._("This invoice was not found."))
        tx = self.env["algharb.school.card.payment"].sudo().search([("move_id", "=", move.id)], limit=1)
        return {"invoice": move.name, "state": tx.state if tx else "", "residual": move.amount_residual,
                "paid": move.payment_state in ("paid", "in_payment"), "error": tx.cmi_error or "" if tx else ""}
