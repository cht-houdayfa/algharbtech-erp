import re
from urllib.parse import urlencode

from markupsafe import Markup

from odoo import api, models, tools
from odoo.exceptions import AccessError, UserError

EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
LANGS = {"ar": "ar_001", "fr": "fr_FR", "en": "en_US"}

# Simple roles of the frontend -> Odoo groups (only those whose module is installed are used).
# The first group decides whether a user "has" the role.
ROLES = {
    "admin": ["base.group_system", "base.group_partner_manager", "account.group_account_manager",
              "account.group_account_user", "sales_team.group_sale_manager", "purchase.group_purchase_manager",
              "stock.group_stock_manager", "hr.group_hr_manager", "product.group_product_manager",
              "point_of_sale.group_pos_manager"],
    "accountant": ["account.group_account_manager", "account.group_account_user", "base.group_partner_manager"],
    "sales": ["sales_team.group_sale_salesman_all_leads", "account.group_account_invoice", "base.group_partner_manager"],
    "purchase": ["purchase.group_purchase_user", "account.group_account_invoice", "base.group_partner_manager"],
    "cashier": ["point_of_sale.group_pos_user"],
    "stock": ["stock.group_stock_user"],
    "hr": ["hr.group_hr_manager"],
    # Private schools (algharb_school_ma). Teachers, bus crews and parents are not roles: each account is tied to
    # its own record (classes, bus, children) and is invited from that screen.
    "school_director": ["algharb_school_ma.group_school_manager"],
    "school_secretary": ["algharb_school_ma.group_school_user"],
}
SCHOOL_TEACHER = "algharb_school_ma.group_school_teacher"
SCHOOL_CREW = "algharb_school_ma.group_school_crew"


class ResUsers(models.Model):
    _inherit = "res.users"

    # ------------------------------------------------------------------ helpers
    def _algharb_check_admin(self):
        if not self.env.user.has_group("base.group_system"):
            raise AccessError(self.env._("Only the company's administrators can manage users."))

    @api.model
    def _algharb_role_groups(self):
        """{role: [groups]} for the roles available in this database (their first group exists)."""
        out = {}
        for role, xmlids in ROLES.items():
            groups = [self.env.ref(x, raise_if_not_found=False) for x in xmlids]
            if groups[0]:
                out[role] = [g for g in groups if g]
        return out

    def _algharb_roles(self, role_groups):
        """The user's roles, leaving out a role that another of them already includes (a director is a secretary too)."""
        self.ensure_one()
        held = [role for role, groups in role_groups.items() if groups[0] in self.all_group_ids]
        return [role for role in held if not any(
            other != role and role_groups[role][0] in role_groups[other][0].all_implied_ids for other in held)]

    @api.model
    def _algharb_school_accounts(self):
        """Accounts managed from the school's own screens, counted for the users screen (None without the school)."""
        teacher, crew = self.env.ref(SCHOOL_TEACHER, raise_if_not_found=False), self.env.ref(SCHOOL_CREW, raise_if_not_found=False)
        if not teacher or "algharb.student" not in self.env:
            return None
        company = self.env.company

        def mine(users):
            return users.filtered(lambda u: u.active and company in u.company_ids)
        guardians = self.env["algharb.student"].sudo().search([("company_id", "=", company.id)]).guardian_id
        parents = mine(guardians.with_context(active_test=False).user_ids).filtered(
            lambda u: u.share and not (crew and crew in u.all_group_ids))
        return {"teachers": len(mine(teacher.sudo().all_user_ids)),
                "crew": len(mine(crew.sudo().all_user_ids)) if crew else 0, "parents": len(parents)}

    @api.model
    def _algharb_staff_domain(self):
        return [("share", "=", False), ("id", "not in", [self.env.ref("base.user_root").id,
                                                          self.env.ref("base.public_user").id])]

    def _algharb_admins_left(self):
        admin = self.env.ref("base.group_system")
        return self.sudo().search(self._algharb_staff_domain() + [("active", "=", True)]).filtered(
            lambda u: admin in u.all_group_ids)

    def _algharb_get_staff(self, user_id):
        user = self.sudo().with_context(active_test=False).search(self._algharb_staff_domain() + [("id", "=", int(user_id))])
        if not user or self.env.company not in user.company_ids:
            raise UserError(self.env._("This user was not found."))
        return user

    def _algharb_set_role_groups(self, roles, role_groups):
        unknown = set(roles) - set(role_groups)
        if unknown:
            raise UserError(self.env._("Unknown role: %s", ", ".join(sorted(unknown))))
        managed = {g for groups in role_groups.values() for g in groups}
        wanted = {g for role in roles for g in role_groups[role]}
        commands = [(3, g.id) for g in managed - wanted] + [(4, g.id) for g in wanted]
        commands.append((4, self.env.ref("base.group_user").id))
        self.sudo().write({"group_ids": commands})

    @api.model
    def _algharb_invite_url(self, user, link_base, lang):
        if not re.match(r"^https?://[^\s/]+$", link_base or ""):
            raise UserError(self.env._("Invalid invitation address."))
        token = user.partner_id._algharb_invite_token()
        return f"{link_base}/{lang}/invite?{urlencode({'token': token})}"

    @api.model
    def _algharb_queue_invite_email(self, user, url):
        """Queues the invitation email (sent by Odoo's mail queue when a mail server is set up)."""
        # Without an outgoing mail server the email would never leave: the administrator shares the link.
        has_server = self.env["ir.mail_server"].sudo().search_count([]) or tools.config.get("smtp_server") not in (None, "", "localhost")
        if not user.email or not has_server:
            return False
        user = user.with_context(lang=user.lang)
        company = self.env.company.name
        body = Markup("<p>%s</p><p><a href=\"%s\">%s</a></p><p>%s</p>") % (
            user.env._("%(inviter)s invites you to use Algharb ERP for %(company)s.",
                       inviter=self.env.user.name, company=company),
            url, user.env._("Choose your password"),
            user.env._("This link is valid for 6 days."),
        )
        self.env["mail.mail"].sudo().create({
            "subject": user.env._("Your access to %(company)s on Algharb ERP", company=company),
            "email_to": user.email,
            "email_from": self.env.company.email or self.env.user.email or False,
            "body_html": body,
            "auto_delete": True,
        })
        return True

    # ------------------------------------------------------------------ API for the frontend
    @api.model
    def algharb_users(self):
        self._algharb_check_admin()
        role_groups = self._algharb_role_groups()
        teacher = self.env.ref(SCHOOL_TEACHER, raise_if_not_found=False)
        users = self.sudo().with_context(active_test=False).search(
            self._algharb_staff_domain() + [("company_ids", "in", self.env.company.id)], order="active desc, name")
        rows = [{
            "id": u.id, "name": u.name, "login": u.login, "email": u.email or "", "active": u.active,
            "roles": u._algharb_roles(role_groups), "me": u == self.env.user,
            "teacher": bool(teacher and teacher in u.all_group_ids),
            "pending": not u.login_date, "last_login": u.login_date and u.login_date.isoformat() or False,
            "invite": u.partner_id._algharb_invite_info() if not u.login_date else None,
        } for u in users]
        info = self._algharb_subscription() if hasattr(self, "_algharb_subscription") else {"maxUsers": 0}
        return {"users": rows, "roles": list(role_groups), "max_users": info.get("maxUsers", 0),
                "teachers": self._algharb_free_teachers(),
                "active_count": sum(1 for r in rows if r["active"]), "school_accounts": self._algharb_school_accounts()}

    @api.model
    def _algharb_free_teachers(self):
        """The school's teachers without a login (to link a new account to), or None without the school."""
        if "algharb.school.teacher" not in self.env or not self.env.ref(SCHOOL_TEACHER, raise_if_not_found=False):
            return None
        teachers = self.env["algharb.school.teacher"].sudo().search(
            [("company_id", "=", self.env.company.id), ("user_id", "=", False)], order="name")
        return [{"id": t.id, "name": t.name, "email": t.email or ""} for t in teachers]

    @api.model
    def _algharb_link_teacher(self, user, teacher_id, name, email):
        """Gives a new account the teachers' area, tied to the teacher's record (chosen, else created)."""
        Teacher = self.env["algharb.school.teacher"].sudo()
        if teacher_id:
            teacher = Teacher.browse(int(teacher_id)).exists()
            if not teacher or teacher.company_id != self.env.company or teacher.user_id:
                raise UserError(self.env._("This teacher already has a login or no longer exists."))
            teacher.write({"user_id": user.id, "email": teacher.email or email})
        else:
            teacher = Teacher.create({"name": name, "email": email, "company_id": self.env.company.id,
                                      "user_id": user.id})
        user.sudo().write({"group_ids": [(4, self.env.ref(SCHOOL_TEACHER).id)]})
        return teacher

    @api.model
    def algharb_invite_user(self, name, email, roles, lang="fr", link_base="", teacher_id=None):
        """Creates the user with the chosen roles and returns the invitation link (signup token). The "teacher"
        role (with the school) gives the teachers' area, tied to a teacher's record: teacher_id, else a new one."""
        self._algharb_check_admin()
        name, email = (name or "").strip(), (email or "").strip().lower()
        if not name:
            raise UserError(self.env._("Enter the person's name."))
        if not EMAIL.match(email):
            raise UserError(self.env._("Enter a valid email address."))
        if self.sudo().with_context(active_test=False).search_count([("login", "=ilike", email)]):
            raise UserError(self.env._("A user with this email already exists."))
        role_groups = self._algharb_role_groups()
        roles = list(dict.fromkeys(roles or []))
        teacher = "teacher" in roles
        roles = [r for r in roles if r != "teacher"]
        if teacher and self._algharb_free_teachers() is None:
            raise UserError(self.env._("Unknown role: %s", "teacher"))
        if not roles and not teacher:
            raise UserError(self.env._("Choose at least one role."))
        lang = lang if lang in LANGS else "fr"
        odoo_lang = LANGS[lang] if self.env["res.lang"]._lang_get(LANGS[lang]) else self.env.lang
        company = self.env.company
        user = self.sudo().with_context(no_reset_password=True).create({
            "name": name, "login": email, "email": email, "lang": odoo_lang,
            "company_id": company.id, "company_ids": [(6, 0, [company.id])],
            "group_ids": [(6, 0, [self.env.ref("base.group_user").id])],
        })
        user._algharb_set_role_groups(roles, role_groups)
        if teacher:
            self._algharb_link_teacher(user, teacher_id, name, email)
        url = self._algharb_invite_url(user, link_base, lang)
        return {"id": user.id, "url": url, "emailed": self._algharb_queue_invite_email(user, url),
                "invite": user.partner_id._algharb_invite_info()}

    @api.model
    def algharb_invite_link(self, user_id, lang="fr", link_base=""):
        """A new invitation link for a user who has not signed in yet."""
        self._algharb_check_admin()
        user = self._algharb_get_staff(user_id)
        if user.login_date:
            raise UserError(self.env._("This user has already signed in."))
        if not user.active:
            raise UserError(self.env._("Reactivate this user first."))
        lang = lang if lang in LANGS else "fr"
        url = self._algharb_invite_url(user, link_base, lang)
        return {"id": user.id, "url": url, "emailed": self._algharb_queue_invite_email(user, url),
                "invite": user.partner_id._algharb_invite_info()}

    @api.model
    def algharb_invite_cancel(self, user_id):
        """The user's invitation link stops working (the account stays; a new link can be made later)."""
        self._algharb_check_admin()
        user = self._algharb_get_staff(user_id)
        user.partner_id._algharb_invite_cancel()
        return True

    @api.model
    def algharb_set_roles(self, user_id, roles):
        self._algharb_check_admin()
        user = self._algharb_get_staff(user_id)
        roles = list(dict.fromkeys(roles or []))
        teacher = self.env.ref(SCHOOL_TEACHER, raise_if_not_found=False)
        # A teacher keeps their account without any office role (the teachers' area).
        if not roles and not (teacher and teacher in user.all_group_ids):
            raise UserError(self.env._("Choose at least one role."))
        if "admin" not in roles and user == self.env.user:
            raise UserError(self.env._("You cannot remove your own administrator role."))
        user._algharb_set_role_groups(roles, self._algharb_role_groups())
        if not self._algharb_admins_left():
            raise UserError(self.env._("The company must keep at least one active administrator."))
        return True

    @api.model
    def algharb_set_active(self, user_id, active):
        self._algharb_check_admin()
        user = self._algharb_get_staff(user_id)
        if not active and user == self.env.user:
            raise UserError(self.env._("You cannot deactivate your own account."))
        user.sudo().write({"active": bool(active)})
        if not active:
            # Signs the user out of the frontend: its API keys stop working.
            user.sudo().api_key_ids.unlink()
            if not self._algharb_admins_left():
                raise UserError(self.env._("The company must keep at least one active administrator."))
        return True
