from datetime import timedelta

from odoo import api, fields, models
from odoo.exceptions import UserError

from ..lib.guardians import PAYERS, RELATIONS, normalize_cin
from ..lib.privacy import KEEP_AFTER_LEAVING
from ..lib.school import normalize_phone
from ..lib.school_import import EMAIL
from .school_api import LANGS

STAFF = "algharb_school_ma.group_school_user"


class ResPartner(models.Model):
    """A family is one contact: the guardian who holds its account. A second guardian and the person billed are
    kept on it, so that the invoices, payments and balance of a family stay in one place."""
    _inherit = "res.partner"

    algharb_relation = fields.Selection(RELATIONS, string="Relation to the Pupils", groups=STAFF)
    algharb_cin = fields.Char(string="Guardian's Identity Card (CIN)", groups=STAFF)
    algharb_guardian2_name = fields.Char(string="Second Guardian", groups=STAFF)
    algharb_guardian2_relation = fields.Selection(RELATIONS, string="Second Guardian's Relation", groups=STAFF)
    algharb_guardian2_phone = fields.Char(string="Second Guardian's Phone", groups=STAFF)
    algharb_guardian2_email = fields.Char(string="Second Guardian's Email", groups=STAFF)
    algharb_guardian2_cin = fields.Char(string="Second Guardian's Identity Card (CIN)", groups=STAFF)
    algharb_payer = fields.Selection(PAYERS, string="Billed To", default="guardian", groups=STAFF,
                                     help="Whose name is printed on the family's next invoices and receipts.")
    algharb_payer_name = fields.Char(string="Person Billed", groups=STAFF)
    algharb_payer_phone = fields.Char(string="Phone of the Person Billed", groups=STAFF)
    algharb_payer_email = fields.Char(string="Email of the Person Billed", groups=STAFF)
    algharb_payer_cin = fields.Char(string="Identity Card of the Person Billed (CIN)", groups=STAFF)
    algharb_payer_address = fields.Char(string="Address of the Person Billed", groups=STAFF)

    # The second guardian's own contact, once invited to the parents' area: it acts for the family's contact.
    algharb_family_id = fields.Many2one("res.partner", string="Acts for the Family", index=True, copy=False,
                                        groups="base.group_system")
    algharb_member_ids = fields.One2many("res.partner", "algharb_family_id", string="Second Guardian's Contact",
                                         groups="base.group_system")

    def _algharb_family_users(self):
        """The accounts of these families: the guardian's and the second guardian's."""
        return self.user_ids | self.sudo().algharb_member_ids.user_ids

    @api.model
    def _algharb_cron_purge_cin(self):
        """Identity card numbers are deleted a year after a family's last child left the school, once it owes nothing
        (law 09-08); so are those of the people who picked up a pupil who left. Issued invoices and signed contracts
        keep the number printed on them."""
        limit = fields.Date.context_today(self) - timedelta(days=KEEP_AFTER_LEAVING)
        cins = ("algharb_cin", "algharb_guardian2_cin", "algharb_payer_cin")
        families = self.sudo().with_context(active_test=False).search([
            "|", "|", *((f, "!=", False) for f in cins), ("algharb_student_ids", "!=", False)])
        families = families.filtered(lambda p: all(
            s.state == "left" and s.leave_date and s.leave_date < limit for s in p.algharb_student_ids))
        owing = self.env["account.move.line"].sudo().search([
            ("partner_id", "in", families.ids), ("account_id.account_type", "=", "asset_receivable"),
            ("parent_state", "=", "posted"), ("reconciled", "=", False), ("amount_residual", ">", 0)]).partner_id
        gone = families - owing
        gone.write(dict.fromkeys(cins, False))
        self.env["algharb.school.exit"].sudo().search([
            ("id_number", "!=", False), ("student_id.state", "=", "left"), ("student_id.leave_date", "<", limit),
        ]).write({"id_number": False})
        return len(gone)

    def _algharb_billed_to(self):
        """The person billed when it is not the guardian: {"name", "cin", "address", "phone", "email"}, else {}."""
        self.ensure_one()
        p = self.sudo()
        if p.algharb_payer == "second" and p.algharb_guardian2_name:
            person = {"name": p.algharb_guardian2_name, "cin": p.algharb_guardian2_cin,
                      "phone": p.algharb_guardian2_phone, "email": p.algharb_guardian2_email}
        elif p.algharb_payer == "other" and p.algharb_payer_name:
            person = {"name": p.algharb_payer_name, "cin": p.algharb_payer_cin,
                      "phone": p.algharb_payer_phone, "email": p.algharb_payer_email}
        else:
            return {}
        return {k: v or "" for k, v in {**person, "address": p.algharb_payer_address}.items()}

    def _algharb_reminder_contact(self):
        """Who a fee reminder is written to: the person billed when they can be reached by email, else the guardian."""
        self.ensure_one()
        billed = self._algharb_billed_to()
        if billed.get("email"):
            return {"name": billed["name"], "email": billed["email"]}
        return {"name": self.name, "email": self.email or ""}

    def _algharb_guardians(self):
        self.ensure_one()
        p = self.sudo()
        return {
            "relation": p.algharb_relation or "", "cin": p.algharb_cin or "",
            "second": {"name": p.algharb_guardian2_name or "", "relation": p.algharb_guardian2_relation or "",
                       "phone": p.algharb_guardian2_phone or "", "email": p.algharb_guardian2_email or "",
                       "cin": p.algharb_guardian2_cin or ""},
            "payer": p.algharb_payer or "guardian",
            "other": {"name": p.algharb_payer_name or "", "phone": p.algharb_payer_phone or "",
                      "email": p.algharb_payer_email or "", "cin": p.algharb_payer_cin or ""},
            "payer_address": p.algharb_payer_address or "",
            "billed_name": self._algharb_billed_to().get("name") or self.name,
        }


class AccountMove(models.Model):
    _inherit = "account.move"

    # Fixed when the invoice is posted: a later change of payer does not rewrite the invoices already issued.
    algharb_billed_name = fields.Char(string="Billed To (Person)", copy=False, readonly=True)
    algharb_billed_cin = fields.Char(string="Identity Card of the Person Billed", copy=False, readonly=True, groups=STAFF)
    algharb_billed_address = fields.Char(string="Address of the Person Billed", copy=False, readonly=True)

    def _post(self, soft=True):
        for move in self.filtered(lambda m: m.move_type in ("out_invoice", "out_refund")):
            source = move.reversed_entry_id.sudo()
            if source:  # a credit note goes to whoever was billed
                vals = {f: source[f] for f in ("algharb_billed_name", "algharb_billed_cin", "algharb_billed_address")}
            elif move.partner_id.sudo().algharb_student_ids:
                billed = move.partner_id._algharb_billed_to()
                vals = {"algharb_billed_name": billed.get("name"), "algharb_billed_cin": billed.get("cin"),
                        "algharb_billed_address": billed.get("address")}
            else:
                continue
            vals = {k: v or False for k, v in vals.items()}
            if any((move.sudo()[k] or False) != v for k, v in vals.items()):
                move.sudo().write(vals)
        return super()._post(soft=soft)


class AccountPayment(models.Model):
    _inherit = "account.payment"

    algharb_received_from = fields.Char(string="Received From", copy=False, readonly=True)

    @api.model_create_multi
    def create(self, vals_list):
        payments = super().create(vals_list)
        for payment in payments:
            if payment.payment_type == "inbound" and payment.partner_id.sudo().algharb_student_ids:
                name = payment.partner_id._algharb_billed_to().get("name")
                if name:
                    payment.algharb_received_from = name
        return payments


class AlgharbStudent(models.Model):
    _inherit = "algharb.student"

    # ------------------------------------------------------------------ checks
    @api.model
    def _algharb_person_vals(self, vals, who):
        """Name, phone, email and identity number of a person of the family, checked."""
        _ = self.env._

        def text(key, size=128):
            return str(vals.get(key) or "").strip()[:size]

        phone, email, cin = text("phone", 32), text("email").lower(), normalize_cin(text("cin", 32))
        if phone:
            phone = normalize_phone(phone)
            if not phone:
                raise UserError(_("%s: the phone number is not valid.", who))
        if email and not EMAIL.match(email):
            raise UserError(_("%s: the email address is not valid.", who))
        if cin is None:
            raise UserError(_("%s: the identity card number is not valid.", who))
        return {"name": text("name") or False, "phone": phone or False, "email": email or False, "cin": cin or False}

    @api.model
    def _algharb_relation(self, value):
        return value if value in dict(RELATIONS) else False

    @api.model
    def _algharb_guardian(self, vals):
        """Also keeps the relation and identity number given with a new family."""
        g = vals.get("guardian") or {}
        extra = {}
        if not vals.get("guardian_id") and (g.get("relation") or g.get("cin")):
            person = self._algharb_person_vals({"cin": g.get("cin")}, self.env._("The guardian"))
            extra = {"algharb_relation": self._algharb_relation(g.get("relation")), "algharb_cin": person["cin"]}
        guardian = super()._algharb_guardian(vals)
        if extra:
            guardian.write(extra)
        return guardian

    # ------------------------------------------------------------------ API
    @api.model
    def algharb_school_family(self, partner_id):
        result = super().algharb_school_family(partner_id)
        result["guardians"] = self._algharb_family(partner_id)._algharb_guardians()
        return result

    @api.model
    def algharb_school_student_detail(self, student_id):
        result = super().algharb_school_student_detail(student_id)
        guardian = self._algharb_get("algharb.student", student_id).guardian_id
        result["guardian"].update(guardian._algharb_guardians())
        return result

    @api.model
    def algharb_school_guardians_save(self, partner_id, vals):
        """Saves a family's guardians and who is billed. vals: {name, phone, email, lang, relation, cin,
        second: {name, relation, phone, email, cin}, payer: guardian|second|other,
        other: {name, phone, email, cin}, payer_address}. The invoices already posted keep the name printed on them."""
        self._algharb_check()
        _ = self.env._
        family = self._algharb_family(partner_id)
        # A phone or email kept as it was is not checked again: it may date from before these checks.
        first = self._algharb_person_vals({k: v for k, v in vals.items() if k not in ("phone", "email")
                                           or str(v or "").strip() != (family[k] or "")}, _("The guardian"))
        if not first["name"]:
            raise UserError(_("Enter the guardian's name."))
        data = {"name": first["name"], "algharb_relation": self._algharb_relation(vals.get("relation")),
                "algharb_cin": first["cin"]}
        for key in ("phone", "email"):
            if str(vals.get(key) or "").strip() != (family[key] or ""):
                data[key] = first[key]
        if vals.get("lang") in LANGS:
            data["lang"] = LANGS[vals["lang"]]

        second = vals.get("second") or {}
        person = self._algharb_person_vals(second, _("The second guardian"))
        if not person["name"] and (person["phone"] or person["email"] or person["cin"]):
            raise UserError(_("Enter the second guardian's name."))
        data.update({f"algharb_guardian2_{k}": v for k, v in person.items()})
        data["algharb_guardian2_relation"] = person["name"] and self._algharb_relation(second.get("relation"))

        payer = vals.get("payer") if vals.get("payer") in dict(PAYERS) else "guardian"
        if payer == "second" and not person["name"]:
            raise UserError(_("Enter the second guardian to bill them."))
        other = self._algharb_person_vals((vals.get("other") or {}) if payer == "other" else {}, _("The person billed"))
        if payer == "other" and not other["name"]:
            raise UserError(_("Enter the name of the person billed."))
        data["algharb_payer"] = payer
        data.update({f"algharb_payer_{k}": v for k, v in other.items()})
        data["algharb_payer_address"] = payer != "guardian" and str(vals.get("payer_address") or "").strip()[:200] or False

        before = family._algharb_guardians()["billed_name"]
        family.write(data)
        after = family._algharb_guardians()["billed_name"]
        if after != before:
            family.message_post(body=_("School fees billed to %(new)s (before: %(old)s).", new=after, old=before))
        return family._algharb_guardians()
