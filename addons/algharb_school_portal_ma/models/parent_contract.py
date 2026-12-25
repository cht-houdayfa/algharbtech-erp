from datetime import timedelta

from odoo import api, fields, models
from odoo.exceptions import UserError
from odoo.http import request

from odoo.addons.algharb_school_ma.models.contract import DOC_KINDS

OPEN_DOC_LIMIT = 3  # open requests per child at a time


def _dts(value):
    return fields.Datetime.to_string(value) if value else None


def _guardian_users(student):
    return student.guardian_id._algharb_family_users() if student.guardian_id else student.env["res.users"]


class AlgharbSchoolParent(models.AbstractModel):
    """The parents' area: the school-family contract of each child (read, then sign online), and requests for the
    pupil's documents (issued by the school within 72 hours)."""
    _inherit = "algharb.school.parent"

    @api.model
    def _algharb_parent_contract(self, contract_id):
        _guardian, children, _company = self._algharb_parent()
        contract = self.env["algharb.school.contract"].sudo().browse(int(contract_id or 0)).exists()
        if not contract or contract.student_id not in children or contract.state == "cancelled":
            raise UserError(self.env._("This contract is not one of your children's."))
        return contract

    @api.model
    def _algharb_parent_contract_row(self, c):
        return {"id": c.id, "student_id": c.student_id.id, "child": c.student_id.name, "year": c.year_id.name,
                "state": c.state, "issued_on": _dts(c.create_date), "signed_on": _dts(c.signed_on),
                "signer_name": c.signer_name or "", "sign_method": c.sign_method or None}

    @api.model
    def algharb_parent_contracts(self):
        _guardian, children, _company = self._algharb_parent()
        contracts = self.env["algharb.school.contract"].sudo().search(
            [("student_id", "in", children.ids), ("state", "!=", "cancelled")], order="year_id desc, id desc")
        return [self._algharb_parent_contract_row(c) for c in contracts]

    @api.model
    def algharb_parent_contract(self, contract_id):
        c = self._algharb_parent_contract(contract_id)
        return {**self._algharb_parent_contract_row(c), "content": c.content or {}, "clauses": str(c.clauses or ""),
                "hash": c.content_hash or "", "lang": (c.lang or "")[:2]}

    @api.model
    def algharb_parent_contract_sign(self, contract_id, name, agree=False):
        """The guardian signs online: their full name, the box "I have read and accept", the time and the address
        the request came from are kept with the contract's fingerprint."""
        c = self._algharb_parent_contract(contract_id)
        if not agree:
            raise UserError(self.env._("Tick the box to accept the contract."))
        ip = request.httprequest.remote_addr if request else None
        c.with_user(self.env.user)._algharb_sign(name, "portal", user=self.env.user, ip=ip)
        return self.algharb_parent_contract(c.id)

    @api.model
    def algharb_parent_insurance(self):
        """The school insurance as the law asks it to be told to families (law 59.21, article 39): insurer, cover,
        premium and the steps after an accident, with the yearly fee of each child still in the school."""
        _guardian, children, company = self._algharb_parent()
        info = company.with_context(lang=self.env.lang)._algharb_insurance_info()
        rows = [{"id": c.id, "child": c.name, "year": c.class_id.year_id.name,
                 "fee": c.level_id._algharb_fees(c.class_id.year_id)["insurance"]}
                for c in children if c.state == "enrolled" and c.class_id]
        return {**info, "known": any(info.values()), "children": rows, "currency": company.currency_id.name}

    @api.model
    def algharb_parent_docs(self):
        _guardian, children, _company = self._algharb_parent()
        reqs = self.env["algharb.school.doc.request"].sudo().search(
            [("student_id", "in", children.ids)], order="requested_on desc", limit=50)
        labels = dict(DOC_KINDS)
        return {"requests": [{"id": r.id, "student_id": r.student_id.id, "child": r.student_id.name, "kind": r.kind,
                              "kind_label": labels[r.kind], "note": r.note or "", "status": r.state,
                              "requested_on": _dts(r.requested_on), "deadline": _dts(r._algharb_deadline()),
                              "done_on": _dts(r.done_on)} for r in reqs],
                "children": [{"id": c.id, "name": c.name} for c in children], "kinds": [k for k, _l in DOC_KINDS]}

    @api.model
    def algharb_parent_doc_request(self, student_id, kind, note=""):
        child = self._algharb_child(student_id)
        if kind not in dict(DOC_KINDS):
            raise UserError(self.env._("Choose the document."))
        Req = self.env["algharb.school.doc.request"].sudo()
        if Req.search_count([("student_id", "=", child.id), ("state", "=", "open")]) >= OPEN_DOC_LIMIT:
            raise UserError(self.env._("You already have requests waiting for this child: the school answers within 72 hours."))
        Req.create({"student_id": child.id, "kind": kind, "note": str(note or "").strip()[:200] or False,
                    "by_family": True, "requested_by_id": self.env.uid})
        return self.algharb_parent_docs()

    @api.model
    def algharb_parent_home(self):
        result = super().algharb_parent_home()
        _guardian, children, _company = self._algharb_parent()
        todo = self.env["algharb.school.contract"].sudo().search([("student_id", "in", children.ids), ("state", "=", "sent")])
        result["contracts_todo"] = [{"id": c.id, "child": c.student_id.name, "year": c.year_id.name} for c in todo]
        return result


class AlgharbSchoolContract(models.Model):
    """The family is told when a contract is ready to sign, and reminded once a week until it is signed."""
    _inherit = "algharb.school.contract"

    REMIND_DAYS = 7

    def _algharb_push_sign(self):
        Push = self.env["algharb.push"]
        for c in self:
            users = _guardian_users(c.student_id)
            if users:
                name, year = c.student_id.name, c.year_id.name
                Push._send(users, lambda env, name=name, year=year: (
                    env._("Contract %(year)s to sign", year=year),
                    env._("The school-family contract of %(name)s for %(year)s is ready: read it and sign it online.",
                          name=name, year=year),
                ), f"/parent/contract/{c.id}", tag=f"contract-{c.id}", key=f"contract:{c.id}:{c.reminded_on or 'new'}")

    @api.model_create_multi
    def create(self, vals_list):
        contracts = super().create(vals_list)
        contracts._algharb_push_sign()
        return contracts

    @api.model
    def _algharb_cron_remind(self):
        now = fields.Datetime.now()
        due = self.sudo().search([("state", "=", "sent"), ("create_date", "<", now - timedelta(days=2)),
                                  "|", ("reminded_on", "=", False), ("reminded_on", "<", now - timedelta(days=self.REMIND_DAYS))])
        for c in due:
            c.reminded_on = now
            c._algharb_push_sign()
        return len(due)


class AlgharbSchoolDocRequest(models.Model):
    _inherit = "algharb.school.doc.request"

    def write(self, vals):
        res = super().write(vals)
        if vals.get("state") == "done":
            for r in self.filtered("by_family"):
                users = _guardian_users(r.student_id)
                if users:
                    name, kind = r.student_id.name, r.kind
                    self.env["algharb.push"]._send(users, lambda env, name=name, kind=kind, r=r: (
                        env._("Document ready: %s", name),
                        env._("%(doc)s of %(name)s is ready at the school office.",
                              doc=dict(r.with_context(lang=env.lang)._fields["kind"]._description_selection(env))[kind],
                              name=name),
                    ), "/parent/documents", tag=f"doc-{r.id}", key=f"doc:{r.id}:done")
        return res
