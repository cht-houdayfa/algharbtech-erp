import re
from urllib.parse import urlencode

from markupsafe import Markup

from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError

from .school_api import LANGS
from .tracking import _iso

CREW = "algharb_school_ma.group_school_crew"
EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
KEY_PREFIX = "Algharb frontend"  # the sign-in sessions of the web frontend (algharb_frontend_auth)


def phone_login(phone):
    """A Moroccan mobile number as a login: digits only, 0XXXXXXXXX (+212 / 00212 accepted); None if it is not one."""
    digits = re.sub(r"[\s.\-()]", "", phone or "")
    digits = re.sub(r"^(\+|00)212", "0", digits)
    return digits if re.fullmatch(r"0[5-7]\d{8}", digits) else None


class AlgharbSchoolCrew(models.Model):
    """A bus's driver or attendant with their own account: they sign in like everyone else (password, two-factor
    authentication if they turn it on, failed attempts limited) and only see their bus's trips of the day."""
    _name = "algharb.school.crew"
    _description = "School Bus Crew Member"
    _order = "bus_id, role desc, name"

    name = fields.Char(string="Name", required=True)
    role = fields.Selection([("driver", "Driver"), ("attendant", "Attendant")], string="Role", required=True,
                            default="driver")
    phone = fields.Char(string="Phone")
    email = fields.Char(string="Email")
    bus_id = fields.Many2one("algharb.school.bus", string="Bus", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one(related="bus_id.company_id", store=True, index=True)
    user_id = fields.Many2one("res.users", string="Account", ondelete="set null", copy=False, index=True)
    active = fields.Boolean(default=True)

    _user_uniq = models.Constraint("UNIQUE(user_id)", "This account already belongs to another crew member.")

    def _algharb_row(self):
        self.ensure_one()
        user = self.sudo().user_id
        sessions = self.env["res.users.apikeys"].sudo().search_count(
            [("user_id", "=", user.id), ("name", "=like", f"{KEY_PREFIX} %")]) if user else 0
        state = "none" if not user or not user.active else "active" if user.login_date else "invited"
        return {"id": self.id, "name": self.name, "role": self.role, "phone": self.phone or "", "email": self.email or "",
                "bus_id": self.bus_id.id, "bus_name": self.bus_id.name, "state": state,
                "login": user.login if user and user.active else "", "last_login": _iso(user.login_date) if user else None,
                "sessions": sessions,
                "invite": user.partner_id._algharb_invite_info() if user and user.active and not user.login_date else None}


class ResUsers(models.Model):
    _inherit = "res.users"

    algharb_crew_ids = fields.One2many("algharb.school.crew", "user_id", string="Bus Crew")

    def _algharb_frontend_area(self):
        """A bus's driver or attendant lands in the crew's area (their bus's trips), nothing else."""
        if self.has_group(CREW) and self.sudo().algharb_crew_ids:
            return "crew"
        return super()._algharb_frontend_area()


class AlgharbSchoolCrewApp(models.AbstractModel):
    """API of the crew's area of the web frontend (and of the crew app on their phone), called with the signed-in
    crew member's own key: everything is limited to the bus they belong to."""
    _name = "algharb.school.crew.app"
    _description = "School Bus Crew API"

    @api.model
    def _algharb_bus(self):
        user = self.env.user
        if not user.has_group(CREW):
            raise AccessError(self.env._("Only a bus's crew can use this screen."))
        crew = self.env["algharb.school.crew"].sudo().search([("user_id", "=", user.id)], limit=1)
        if not crew or not crew.bus_id.active:
            raise AccessError(self.env._("You are not on a bus's crew any more: ask the school."))
        return crew.bus_id

    def _run(self):
        return self.env["algharb.school.run"]

    @api.model
    def algharb_crew_info(self):
        return self._run()._algharb_crew_info(self._algharb_bus())

    @api.model
    def algharb_crew_start(self, trip_id):
        return self._run()._algharb_crew_start(self._algharb_bus(), trip_id)

    @api.model
    def algharb_crew_ping(self, run_id, lat, lon, accuracy=None, speed=None):
        return self._run()._algharb_crew_ping(self._algharb_bus(), run_id, lat, lon, accuracy, speed)

    @api.model
    def algharb_crew_positions(self, run_id, points):
        return self._run()._algharb_crew_positions(self._algharb_bus(), run_id, points)

    @api.model
    def algharb_crew_mark(self, run_id, student_id, mark=None, at=None):
        return self._run()._algharb_crew_mark(self._algharb_bus(), run_id, student_id, mark, at)

    @api.model
    def algharb_crew_drop_all(self, run_id, at=None):
        return self._run()._algharb_crew_drop_all(self._algharb_bus(), run_id, at)

    @api.model
    def algharb_crew_stop_here(self, run_id, stop_id, lat, lon, accuracy=None):
        return self._run()._algharb_crew_stop_here(self._algharb_bus(), run_id, stop_id, lat, lon, accuracy)

    @api.model
    def algharb_crew_finish(self, run_id):
        return self._run()._algharb_crew_finish(self._algharb_bus(), run_id)


class AlgharbStudent(models.Model):
    """Web frontend API: the accounts of the buses' drivers and attendants (the school's director manages them)."""
    _inherit = "algharb.student"

    @api.model
    def algharb_school_crew(self):
        self._algharb_check()
        crew = self.env["algharb.school.crew"].search([("company_id", "=", self.env.company.id)])
        return [c._algharb_row() for c in crew]

    @api.model
    def algharb_school_crew_save(self, vals):
        """Adds or changes a crew member (name, role, phone, email, bus); the account follows the new bus."""
        self._algharb_check(manager=True)
        vals = vals or {}
        crew = self._algharb_get("algharb.school.crew", vals["id"]) if vals.get("id") else self.env["algharb.school.crew"]
        bus = self._algharb_get("algharb.school.bus", vals.get("bus_id"))
        name = (vals.get("name") or "").strip()
        if not name:
            raise UserError(self.env._("Enter the crew member's name."))
        phone = (vals.get("phone") or "").strip()
        email = (vals.get("email") or "").strip().lower()
        if email and not EMAIL.match(email):
            raise UserError(self.env._("This email address is not valid."))
        if phone and not phone_login(phone):
            raise UserError(self.env._("Enter a Moroccan mobile number, e.g. 0661 23 45 67."))
        data = {"name": name, "role": vals.get("role") if vals.get("role") in ("driver", "attendant") else "driver",
                "phone": phone, "email": email, "bus_id": bus.id}
        if crew:  # sudo: the staff only read crew records, the director changes them here
            crew.sudo().write(data)
            user = crew.sudo().user_id
            if user:
                user.name = name
                login = email or phone_login(phone)
                if not user.login_date and login and login != user.login:  # not signed in yet: follow the change
                    if self.env["res.users"].sudo().with_context(active_test=False).search_count(
                            [("login", "=ilike", login), ("id", "!=", user.id)]):
                        raise UserError(self.env._("This mobile number or email address is already used by another account."))
                    user.write({"login": login, "email": email or False})
        else:
            crew = crew.browse(crew.sudo().create(data).id)
        return crew._algharb_row()

    @api.model
    def algharb_school_crew_invite(self, crew_id, lang="fr", link_base=""):
        """Gives the crew member an account (login: email, else mobile number) and a link to choose their password,
        valid 6 days, to send by WhatsApp or SMS; it is also emailed when there is an email address."""
        self._algharb_check(manager=True)
        crew = self._algharb_get("algharb.school.crew", crew_id)
        if not re.match(r"^https?://[^\s/]+$", link_base or ""):
            raise UserError(self.env._("Invalid invitation address."))
        login = crew.email or phone_login(crew.phone)
        if not login:
            raise UserError(self.env._("Enter the crew member's mobile number or email address first."))
        lang = lang if lang in LANGS else "fr"
        Users = self.env["res.users"].sudo().with_context(active_test=False)
        company = self.env.company
        user = crew.sudo().user_id
        if not user:
            other = Users.search([("login", "=ilike", login)], limit=1)
            if other:
                raise UserError(self.env._("This mobile number or email address is already used by another account."))
            odoo_lang = LANGS[lang] if self.env["res.lang"]._lang_get(LANGS[lang]) else self.env.lang
            user = Users.with_context(no_reset_password=True).create({
                "name": crew.name, "login": login, "email": crew.email or False, "lang": odoo_lang,
                "company_id": company.id, "company_ids": [(6, 0, [company.id])],
                "group_ids": [(6, 0, [self.env.ref("base.group_portal").id, self.env.ref(CREW).id])],
            })
            crew.sudo().user_id = user
        else:
            user.write({"active": True})
        url = ""
        if not user.login_date:
            url = f"{link_base}/{lang}/invite?{urlencode({'token': user.partner_id._algharb_invite_token()})}"
        if crew.email:
            self._algharb_crew_invite_email(user, url, link_base, lang)
        return {"url": url, "login": user.login, "emailed": bool(crew.email), "crew": crew._algharb_row()}

    @api.model
    def algharb_school_crew_invite_cancel(self, crew_id):
        """The crew member's invitation link stops working; the account stays (a new link can be sent)."""
        self._algharb_check(manager=True)
        crew = self._algharb_get("algharb.school.crew", crew_id)
        crew.sudo().user_id.partner_id._algharb_invite_cancel()
        return crew._algharb_row()

    @api.model
    def _algharb_crew_invite_email(self, user, url, link_base, lang):
        user = user.with_context(lang=user.lang)
        env = user.env
        company = self.env.company
        link = url or f"{link_base}/{lang}/login"
        body = Markup('<div dir="%s"><p>%s</p><p>%s</p><p><a href="%s">%s</a></p><p>%s</p></div>') % (
            "rtl" if (user.lang or "").startswith("ar") else "ltr",
            env._("Hello %(name)s,", name=user.name),
            env._("%(school)s gives you an account for the school bus: your trips of the day, the pupils who board, "
                  "and the bus's position for the parents.", school=company.name),
            link, env._("Choose your password") if url else env._("Sign in"),
            env._("Your login: %s", user.login),
        )
        self.env["mail.mail"].sudo().create({
            "subject": env._("School bus account at %(school)s", school=company.name),
            "email_to": user.email, "email_from": company.email or self.env.user.email or False,
            "body_html": body, "auto_delete": True,
        })

    @api.model
    def algharb_school_crew_sign_out(self, crew_id):
        """Signs the crew member out of every phone and browser at once (a lost phone); the account stays."""
        self._algharb_check(manager=True)
        crew = self._algharb_get("algharb.school.crew", crew_id)
        if crew.user_id:
            self.env["res.users.apikeys"].sudo().search([("user_id", "=", crew.user_id.id)])._remove()
        return crew._algharb_row()

    @api.model
    def algharb_school_crew_revoke(self, crew_id):
        """Closes the account (signed out everywhere); the crew member stays on the bus's record."""
        self._algharb_check(manager=True)
        crew = self._algharb_get("algharb.school.crew", crew_id)
        user = crew.sudo().user_id
        if user:
            self.env["res.users.apikeys"].sudo().search([("user_id", "=", user.id)])._remove()
            user.write({"active": False})
        return crew._algharb_row()

    @api.model
    def algharb_school_crew_delete(self, crew_id):
        self._algharb_check(manager=True)
        crew = self._algharb_get("algharb.school.crew", crew_id)
        self.algharb_school_crew_revoke(crew.id)
        crew.sudo().unlink()  # the closed account stays, so the trips it started or ended keep their author
        return True
