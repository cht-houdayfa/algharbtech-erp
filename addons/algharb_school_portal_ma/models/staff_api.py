import re
from urllib.parse import urlencode

from markupsafe import Markup

from odoo import api, models
from odoo.exceptions import UserError

EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
LANGS = {"ar": "ar_001", "fr": "fr_FR", "en": "en_US"}


def _ds(value):
    return value.isoformat() if value else None


class AlgharbStudent(models.Model):
    _inherit = "algharb.student"

    # ------------------------------------------------------------------ publishing results
    @api.model
    def _algharb_published(self, cls, term):
        return bool(self.env["algharb.school.publication"].sudo().search_count(
            [("class_id", "=", cls.id), ("term", "=", str(term))]))

    @api.model
    def algharb_school_results(self, class_id, term="1"):
        result = super().algharb_school_results(class_id, term)
        cls = self._algharb_class(class_id)
        result["published"] = self._algharb_published(cls, result["term"])
        result["can_publish"] = self.env.user.has_group("algharb_school_ma.group_school_manager")
        return result

    @api.model
    def algharb_school_publish(self, class_id, term, publish=True):
        """Shows (or hides again) a class's marks and report cards of a term to the parents."""
        self._algharb_check(manager=True)
        cls = self._algharb_class(class_id)
        term = self._algharb_term(term)
        Publication = self.env["algharb.school.publication"]
        existing = Publication.search([("class_id", "=", cls.id), ("term", "=", term)])
        if publish and not existing:
            Publication.create({"class_id": cls.id, "term": term})
        elif not publish:
            existing.unlink()
        return self.algharb_school_results(cls.id, term)

    # ------------------------------------------------------------------ parents' access
    @api.model
    def _algharb_parent_user(self, guardian):
        return self.env["res.users"].sudo().with_context(active_test=False).search(
            [("partner_id", "=", guardian.id)], limit=1)

    @api.model
    def _algharb_parent_row(self, guardian):
        user = self._algharb_parent_user(guardian)
        if not user or not user.share:
            return {"state": "none", "login": "", "last_login": None}
        state = "revoked" if not user.active else ("active" if user.login_date else "invited")
        return {"state": state, "login": user.login, "last_login": _ds(user.login_date),
                "invite": user.partner_id._algharb_invite_info() if state == "invited" else None}

    @api.model
    def algharb_school_family(self, partner_id):
        result = super().algharb_school_family(partner_id)
        result["parent"] = self._algharb_parent_row(self._algharb_family(partner_id))
        return result

    @api.model
    def algharb_school_parent_invite(self, partner_id, email=None, lang="fr", link_base=""):
        """Gives the family's guardian access to the parents' area: a portal user on the guardian's own contact,
        and a link (also emailed) to choose a password. Again for a guardian already invited."""
        self._algharb_check()
        guardian = self._algharb_family(partner_id)
        if not re.match(r"^https?://[^\s/]+$", link_base or ""):
            raise UserError(self.env._("Invalid invitation address."))
        email = (email or guardian.email or "").strip().lower()
        if not EMAIL.match(email):
            raise UserError(self.env._("Enter the guardian's email address."))
        lang = lang if lang in LANGS else "fr"
        Users = self.env["res.users"].sudo().with_context(active_test=False)
        user = self._algharb_parent_user(guardian)
        if user and not user.share:
            raise UserError(self.env._("This contact is a staff member: parents' access is for families only."))
        other = Users.search([("login", "=ilike", email), ("id", "!=", user.id)], limit=1)
        if other:
            raise UserError(self.env._("This email address is already used by another account."))
        if guardian.email != email:
            guardian.sudo().email = email
        company = self.env.company
        if user:
            user.write({"active": True, "login": email})
        else:
            odoo_lang = guardian.lang if guardian.lang in LANGS.values() else LANGS[lang]
            if not self.env["res.lang"]._lang_get(odoo_lang):
                odoo_lang = self.env.lang
            user = Users.with_context(no_reset_password=True).create({
                "partner_id": guardian.id, "login": email, "lang": odoo_lang,
                "company_id": company.id, "company_ids": [(6, 0, [company.id])],
                "group_ids": [(6, 0, [self.env.ref("base.group_portal").id])],
            })
        url = f"{link_base}/{lang}/invite?{urlencode({'token': user.partner_id._algharb_invite_token()})}"
        self._algharb_parent_invite_email(user, url)
        return {"url": url, "emailed": True, "parent": self._algharb_parent_row(guardian)}

    @api.model
    def _algharb_parent_invite_email(self, user, url):
        user = user.with_context(lang=user.lang)
        env = user.env
        company = self.env.company
        rtl = (user.lang or "").startswith("ar")
        body = Markup('<div dir="%s"><p>%s</p><p>%s</p><p><a href="%s">%s</a></p><p>%s</p></div>') % (
            "rtl" if rtl else "ltr",
            env._("Hello %(name)s,", name=user.name),
            env._("%(school)s opens its parents' area to you: your children's attendance, marks and report cards, "
                  "your invoices and receipts, and card payment of the school fees.", school=company.name),
            url, env._("Choose your password"),
            env._("This link is valid for 6 days."),
        )
        self.env["mail.mail"].sudo().create({
            "subject": env._("Parents' area of %(school)s", school=company.name),
            "email_to": user.email or user.login,
            "email_from": company.email or self.env.user.email or False,
            "body_html": body,
            "auto_delete": True,
        })

    @api.model
    def algharb_school_parent_invite_cancel(self, partner_id):
        """The guardian's invitation link stops working; the access stays open for a new link."""
        self._algharb_check()
        guardian = self._algharb_family(partner_id)
        user = self._algharb_parent_user(guardian)
        if user and user.share:
            user.partner_id._algharb_invite_cancel()
        return {"parent": self._algharb_parent_row(guardian)}

    @api.model
    def algharb_school_parent_revoke(self, partner_id):
        """Closes the guardian's access to the parents' area at once (keys included)."""
        self._algharb_check()
        guardian = self._algharb_family(partner_id)
        user = self._algharb_parent_user(guardian)
        if user and user.share:
            self.env["res.users.apikeys"].sudo().search([("user_id", "=", user.id)])._remove()
            user.sudo().active = False
        return {"parent": self._algharb_parent_row(guardian)}

    # ------------------------------------------------------------------ card payment settings
    @api.model
    def _algharb_settings(self):
        result = super()._algharb_settings()
        company = self.env.company.sudo()
        result.update({
            "cmi_client_id": company.algharb_school_cmi_client_id or "",
            "cmi_key_set": bool(company.algharb_school_cmi_store_key),
            "cmi_live": company.algharb_school_cmi_live,
        })
        return result

    @api.model
    def algharb_school_cmi_save(self, vals):
        """The school's CMI merchant account. The store key is write-only: kept when left empty."""
        self._algharb_check(manager=True)
        data = {
            "algharb_school_cmi_client_id": (vals.get("client_id") or "").strip()[:32] or False,
            "algharb_school_cmi_live": bool(vals.get("live")),
        }
        key = (vals.get("store_key") or "").strip()
        if key:
            data["algharb_school_cmi_store_key"] = key[:128]
        if vals.get("clear_key"):
            data["algharb_school_cmi_store_key"] = False
        self.env.company.sudo().write(data)
        return self._algharb_settings()
