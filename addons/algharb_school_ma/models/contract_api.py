from odoo import api, fields, models
from odoo.exceptions import UserError

from ..lib.contract_text import html_to_text, text_to_html
from .contract import DOC_KINDS, FEE_FIELDS
from .school_api import _date, _ds, _num


def _dts(value):
    return fields.Datetime.to_string(value) if value else None


class AlgharbStudent(models.Model):
    """Web frontend API: the school-family contracts, the fees of each school year and the pupils' document
    requests (standard school-family contract)."""
    _inherit = "algharb.student"

    # ------------------------------------------------------------------ helpers
    @api.model
    def _algharb_contract_year(self, year_id=None):
        if year_id:
            return self._algharb_get("algharb.school.year", year_id)
        year = self.env["algharb.school.year"]._current()
        if not year:
            raise UserError(self.env._("Create a school year first."))
        return year

    @api.model
    def _algharb_years_list(self):
        return [{"id": y.id, "name": y.name} for y in self.env["algharb.school.year"].search(
            [("company_id", "=", self.env.company.id)], order="date_start desc")]

    @api.model
    def _algharb_contract_pupils(self, year):
        """The pupils a year's contracts are for: enrolled in one of its classes, re-enrolled into it, or with a
        contract for it."""
        company = self.env.company.id
        pupils = self.search([("company_id", "=", company), ("state", "=", "enrolled"), ("class_id.year_id", "=", year.id)])
        pupils |= self.env["algharb.school.enrolment"].search([("next_class_id.year_id", "=", year.id)]).student_id.filtered(
            lambda s: s.state == "enrolled")
        pupils |= self.env["algharb.school.contract"].search([("year_id", "=", year.id), ("state", "!=", "cancelled")]).student_id
        return pupils.filtered(lambda s: s.company_id.id == company)

    @api.model
    def _algharb_contract_row(self, contract):
        return {"id": contract.id, "state": contract.state, "issued_on": _dts(contract.create_date),
                "signed_on": _dts(contract.signed_on), "signer_name": contract.signer_name or "",
                "sign_method": contract.sign_method or None, "reminded_on": _dts(contract.reminded_on)}

    @api.model
    def _algharb_open_contract(self, student, year):
        return self.env["algharb.school.contract"].search([
            ("student_id", "=", student.id), ("year_id", "=", year.id), ("state", "!=", "cancelled")], limit=1)

    # ------------------------------------------------------------------ contracts
    @api.model
    def algharb_school_contracts(self, year_id=None):
        """Every pupil of the year with their contract (to sign, signed, or none yet)."""
        self._algharb_check()
        year = self._algharb_contract_year(year_id)
        contracts = {c.student_id.id: c for c in self.env["algharb.school.contract"].search(
            [("year_id", "=", year.id), ("state", "!=", "cancelled")])}
        rows = []
        for p in self._algharb_contract_pupils(year).sorted(lambda s: (s.class_id.level_id.sequence, s.class_id.name or "", s.name)):
            c = contracts.get(p.id)
            rows.append({"student_id": p.id, "name": p.name, "class_name": p.class_id.name or "",
                         "guardian": p.guardian_id.name, "guardian_portal": bool(p.guardian_id._algharb_family_users()),
                         "contract": self._algharb_contract_row(c) if c else None})
        count = lambda state: sum(1 for r in rows if (r["contract"] or {}).get("state") == state)  # noqa: E731
        return {"year": {"id": year.id, "name": year.name}, "years": self._algharb_years_list(), "pupils": rows,
                "counts": {"pupils": len(rows), "signed": count("signed"), "sent": count("sent"),
                           "missing": sum(1 for r in rows if not r["contract"])},
                "manager": self.env.user.has_group("algharb_school_ma.group_school_manager")}

    @api.model
    def algharb_school_contract_issue(self, year_id, student_ids=None):
        """Issues the year's contract to every pupil without one (or to the pupils given). A contract not signed
        yet whose fees or clauses changed is issued again; a signed one is never changed."""
        self._algharb_check()
        year = self._algharb_contract_year(year_id)
        pupils = self._algharb_contract_pupils(year)
        if student_ids:
            pupils = pupils.filtered(lambda s: s.id in [int(i) for i in student_ids])
        issued = 0
        for pupil in pupils:
            _contract, new = pupil._algharb_contract_issue(year)
            issued += new
        return {"issued": issued, "unchanged": len(pupils) - issued}

    @api.model
    def _algharb_contract_detail(self, contract):
        c = contract
        return {**self._algharb_contract_row(c), "student_id": c.student_id.id, "year": c.year_id.name, "year_id": c.year_id.id,
                "content": c.content or {}, "clauses": str(c.clauses or ""), "hash": c.content_hash or "",
                "intact": c._algharb_intact(), "lang": (c.lang or "")[:2], "signer_ip": c.signer_ip or "",
                "recorded_by": c.recorded_by_id.name or "", "issued_by": c.issued_by_id.name or ""}

    @api.model
    def algharb_school_contract(self, contract_id):
        self._algharb_check()
        contract = self._algharb_get("algharb.school.contract", contract_id)
        others = self.env["algharb.school.contract"].search([("student_id", "=", contract.student_id.id),
                                                              ("id", "!=", contract.id)])
        return {**self._algharb_contract_detail(contract),
                "history": [{"id": o.id, "year": o.year_id.name, "state": o.state, "issued_on": _dts(o.create_date)}
                            for o in others]}

    @api.model
    def algharb_school_contract_paper(self, contract_id, signer_name, signed_on=None):
        """The office records that the family signed the printed contract (kept in the pupil's file)."""
        self._algharb_check()
        contract = self._algharb_get("algharb.school.contract", contract_id)
        day = _date(self.env, signed_on, self.env._("The signature date")) or fields.Date.context_today(self)
        if day > fields.Date.context_today(self):
            raise UserError(self.env._("The signature date cannot be in the future."))
        contract._algharb_sign(signer_name, "paper", when=fields.Datetime.to_datetime(day))
        return self.algharb_school_contract(contract.id)

    @api.model
    def algharb_school_contract_cancel(self, contract_id):
        self._algharb_check(manager=True)
        contract = self._algharb_get("algharb.school.contract", contract_id)
        if contract.state == "cancelled":
            raise UserError(self.env._("This contract is already cancelled."))
        contract.sudo().state = "cancelled"
        return self.algharb_school_contract(contract.id)

    # ------------------------------------------------------------------ clauses
    @api.model
    def algharb_school_contract_template(self, year_id=None):
        """The year's clauses as plain text in the user's language (each language is edited on its own)."""
        self._algharb_check()
        year = self._algharb_contract_year(year_id)
        template = self.env["algharb.school.contract.template"].sudo()._algharb_for(year)
        company = self.env.company
        return {"year": {"id": year.id, "name": year.name}, "years": self._algharb_years_list(),
                "text": html_to_text(template.with_context(lang=self.env.lang).clauses),
                "lang": (self.env.lang or "")[:2], "insurance": company.algharb_school_insurance_note or "",
                "insurance_info": company._algharb_insurance_info(), "currency": company.currency_id.name,
                "manager": self.env.user.has_group("algharb_school_ma.group_school_manager")}

    @api.model
    def algharb_school_contract_template_save(self, year_id, text=None, insurance=None, reset=False):
        """Saves the clauses of the year in the user's language (or puts back the default text in every language).
        Contracts already issued keep their text; those not signed yet are issued again from the contracts page."""
        self._algharb_check(manager=True)
        year = self._algharb_contract_year(year_id)
        template = self.env["algharb.school.contract.template"].sudo()._algharb_for(year)
        if reset:
            template._algharb_reset()
        elif text is not None:
            text = str(text or "").strip()[:30000]
            if len(text) < 50:
                raise UserError(self.env._("Write the clauses of the contract."))
            template.with_context(lang=self.env.lang).clauses = text_to_html(text)
        if insurance is not None:
            self.env.company.sudo().with_context(lang=self.env.lang).algharb_school_insurance_note = \
                str(insurance or "").strip()[:300] or False
        return self.algharb_school_contract_template(year.id)

    @api.model
    def algharb_school_insurance_save(self, vals):
        """What the parents' area says of the insurance contract: insurer, premium, cover and the steps after an
        accident (the two texts in the user's language)."""
        self._algharb_check(manager=True)
        text = lambda key, size: str(vals.get(key) or "").strip()[:size] or False  # noqa: E731
        company = self.env.company.sudo().with_context(lang=self.env.lang)
        company.write({
            "algharb_school_insurer": text("insurer", 120),
            "algharb_school_insurance_premium": _num(self.env, vals.get("premium") or 0, self.env._("The insurance premium")),
            "algharb_school_insurance_cover": text("cover", 3000), "algharb_school_insurance_steps": text("steps", 3000)})
        return company._algharb_insurance_info()

    # ------------------------------------------------------------------ fees
    @api.model
    def algharb_school_fees(self, year_id=None):
        """Each level's fees for the year, beside the year before, with the reason of each change."""
        self._algharb_check()
        year = self._algharb_contract_year(year_id)
        previous = self.env["algharb.school.year"].search([("company_id", "=", year.company_id.id),
                                                          ("date_start", "<", year.date_start)], order="date_start desc", limit=1)
        Fee = self.env["algharb.school.fee"]
        grids = {g.level_id.id: g for g in Fee.search([("year_id", "=", year.id)])}
        rows = []
        for level in self.env["algharb.school.level"].search([("company_id", "=", self.env.company.id)]):
            fees = level._algharb_fees(year)
            before = level._algharb_fees(previous) if previous else None
            grid = grids.get(level.id)
            rows.append({"level_id": level.id, "name": level.name, **fees, "previous": before,
                         "own": bool(grid), "reason": grid.reason or "" if grid else ""})
        published = Fee.search([("year_id", "=", year.id), ("published_on", "!=", False)], limit=1)
        return {"year": {"id": year.id, "name": year.name, "started": year.date_start <= fields.Date.context_today(self)},
                "years": self._algharb_years_list(), "previous": previous.name or None, "levels": rows,
                "published_on": _ds(published.published_on) if published else None,
                "currency": self.env.company.currency_id.name,
                "manager": self.env.user.has_group("algharb_school_ma.group_school_manager")}

    @api.model
    def algharb_school_fees_save(self, year_id, lines):
        """lines: [{level_id, tuition, registration, reregistration, insurance, reason}]; a fee left out keeps its
        amount. A rise needs its reason, and is refused once the year has started."""
        self._algharb_check(manager=True)
        year = self._algharb_contract_year(year_id)
        previous = self.env["algharb.school.year"].search([("company_id", "=", year.company_id.id),
                                                          ("date_start", "<", year.date_start)], order="date_start desc", limit=1)
        Fee = self.env["algharb.school.fee"].sudo()
        for line in lines or []:
            level = self._algharb_get("algharb.school.level", line.get("level_id"))
            current = level._algharb_fees(year)
            vals = {f: _num(self.env, line.get(f) or 0, level.name) if f in line else current[f] for f in FEE_FIELDS}
            reason = str(line.get("reason") or "").strip()[:300]
            before = level._algharb_fees(previous) if previous else None
            if before and any(vals[f] > before[f] for f in FEE_FIELDS) and not reason:
                raise UserError(self.env._("%s: write the reason of the increase (standard school-family contract).",
                                           level.name))
            grid = Fee.search([("year_id", "=", year.id), ("level_id", "=", level.id)], limit=1)
            if grid:
                grid.write({**vals, "reason": reason or False})
            else:
                if year.date_start <= fields.Date.context_today(self) and any(vals[f] > current[f] for f in FEE_FIELDS):
                    raise UserError(self.env._(
                        "The fees of %(year)s cannot rise: the school year has started (standard school-family "
                        "contract). Set the increase in the next year's fees.", year=year.name))
                Fee.create({"year_id": year.id, "level_id": level.id, **vals, "reason": reason or False})
        return self.algharb_school_fees(year.id)

    @api.model
    def algharb_school_fees_publish(self, year_id, email=False, link_base=""):
        """Announces the year's fees to every family (parents' area notice, and email if asked) and shows them on
        the school's public admission page."""
        self._algharb_check(manager=True)
        year = self._algharb_contract_year(year_id)
        data = self.algharb_school_fees(year.id)
        Fee = self.env["algharb.school.fee"].sudo()
        for row in data["levels"]:
            if not row["own"]:
                Fee.create({"year_id": year.id, "level_id": row["level_id"],
                            **{f: row[f] for f in FEE_FIELDS}})
        Fee.search([("year_id", "=", year.id)]).published_on = fields.Date.context_today(self)
        cur = data["currency"]
        lines = []
        for row in data["levels"]:
            line = self.env._("%(level)s: tuition %(tuition)s %(cur)s per month, registration %(reg)s %(cur)s",
                              level=row["name"], tuition=f"{row['tuition']:,.2f}", reg=f"{row['registration']:,.2f}", cur=cur)
            if row["reregistration"]:
                line += self.env._(", re-enrolment %(fee)s %(cur)s", fee=f"{row['reregistration']:,.2f}", cur=cur)
            if row["insurance"]:
                line += self.env._(", insurance %(fee)s %(cur)s per year", fee=f"{row['insurance']:,.2f}", cur=cur)
            if row["reason"]:
                line += f" ({row['reason']})"
            lines.append(line)
        self.algharb_school_announcement_post({
            "title": self.env._("School fees %s", year.name),
            "body": "\n".join([self.env._("The fees of the school year %s:", year.name), *lines]),
            "audience": "school", "email": bool(email)}, link_base)
        return self.algharb_school_fees(year.id)

    # ------------------------------------------------------------------ document requests
    @api.model
    def _algharb_doc_row(self, req, now=None):
        labels = dict(DOC_KINDS)
        return {"id": req.id, "student_id": req.student_id.id, "pupil": req.student_id.name,
                "class_name": req.student_id.class_id.name or "", "state": req.student_id.state,
                "kind": req.kind, "kind_label": labels[req.kind], "note": req.note or "", "status": req.state,
                "requested_on": _dts(req.requested_on), "deadline": _dts(req._algharb_deadline()),
                "overdue": req._algharb_overdue(now), "by_family": req.by_family, "done_on": _dts(req.done_on),
                "done_by": req.done_by_id.name or ""}

    @api.model
    def algharb_school_docs(self, status="open"):
        self._algharb_check()
        domain = [("company_id", "=", self.env.company.id)]
        if status in ("open", "done", "cancelled"):
            domain.append(("state", "=", status))
        reqs = self.env["algharb.school.doc.request"].search(domain, limit=200,
                                                              order="requested_on" if status == "open" else "requested_on desc")
        now = fields.Datetime.now()
        rows = [self._algharb_doc_row(r, now) for r in reqs]
        open_reqs = self.env["algharb.school.doc.request"].search([("company_id", "=", self.env.company.id),
                                                                    ("state", "=", "open")])
        return {"requests": rows, "open": len(open_reqs), "overdue": sum(r._algharb_overdue(now) for r in open_reqs),
                "kinds": [k for k, _l in DOC_KINDS]}

    @api.model
    def algharb_school_doc_save(self, student_id, kind, note=""):
        """The office records a request made at the desk or by phone (the 72 hours start now)."""
        self._algharb_check()
        student = self._algharb_get("algharb.student", student_id)
        if kind not in dict(DOC_KINDS):
            raise UserError(self.env._("Choose the document."))
        req = self.env["algharb.school.doc.request"].create({
            "student_id": student.id, "kind": kind, "note": str(note or "").strip()[:200] or False})
        return self._algharb_doc_row(req)

    @api.model
    def algharb_school_doc_set(self, request_id, state):
        self._algharb_check()
        req = self._algharb_get("algharb.school.doc.request", request_id)
        if state not in ("done", "cancelled", "open"):
            raise UserError(self.env._("Unknown status."))
        req.write({"state": state, "done_on": fields.Datetime.now() if state == "done" else False,
                   "done_by_id": self.env.uid if state == "done" else False})
        return self._algharb_doc_row(req)

    # ------------------------------------------------------------------ dashboard
    @api.model
    def algharb_school_dashboard(self):
        result = super().algharb_school_dashboard()
        year = self.env["algharb.school.year"]._current()
        if year:
            data = self.algharb_school_contracts(year.id)
            result["contracts"] = {**data["counts"], "year": year.name}
        docs = self.algharb_school_docs("open")
        result["documents"] = {"open": docs["open"], "overdue": docs["overdue"]}
        return result
