import re
import secrets
from urllib.parse import urlencode

from markupsafe import Markup

from odoo import api, fields, models
from odoo.exceptions import UserError

from ..lib.school import age_on, month_start, normalize_massar, normalize_phone
from .admission import OPEN_STATES
from .school_api import LANGS, _date, _ds

SHORT = {"ar_001": "ar", "fr_FR": "fr", "en_US": "en"}
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
MAX_OPEN_PER_PHONE = 6  # applications of one family still open for one year (siblings, not a flood)
LIMITS = {"child_name": 120, "child_name_latin": 120, "previous_school": 120, "massar_code": 12, "guardian_name": 120,
          "guardian_email": 120, "city": 80, "needs": 1000, "message": 1000}


def _text(vals, key):
    return re.sub(r"\s+", " ", str(vals.get(key) or "")).strip()[:LIMITS.get(key, 200)]


def _long(vals, key):
    return str(vals.get(key) or "").strip()[:LIMITS.get(key, 1000)]


class AlgharbSchoolApplication(models.Model):
    _inherit = "algharb.school.application"

    # ------------------------------------------------------------------ rows and helpers

    def _algharb_row(self, positions=None, seats=None):
        self.ensure_one()
        positions = positions if positions is not None else self._waitlist_position()
        return {
            "id": self.id, "name": self.name, "state": self.state, "source": self.source,
            "date": _ds(self.create_date.date()) if self.create_date else None,
            "year_id": self.year_id.id, "year_name": self.year_id.name,
            "level_id": self.level_id.id, "level_name": self.level_id.name,
            "child_name": self.child_name, "child_name_latin": self.child_name_latin or "",
            "birth_date": _ds(self.birth_date), "age": age_on(self.birth_date, self.year_id.date_start),
            "gender": self.gender or "", "previous_school": self.previous_school or "",
            "massar_code": self.massar_code or "", "transport": self.transport, "canteen": self.canteen,
            "needs": self.needs or "", "guardian_name": self.guardian_name, "guardian_phone": self.guardian_phone,
            "guardian_email": self.guardian_email or "", "guardian_lang": self.guardian_lang, "city": self.city or "",
            "message": self.message or "", "family_id": self.family_id.id or None, "family_name": self.family_id.name or "",
            "internal_note": self.internal_note or "", "refusal_reason": self.refusal_reason or "",
            "decided_on": _ds(self.decided_on), "student_id": self.student_id.id or None,
            "student_name": self.student_id.name or "", "class_name": self.student_id.class_id.name or "",
            "invoice_id": self.invoice_id.id or None, "invoice_name": self.invoice_id.name or "",
            "invoice_total": self.invoice_id.amount_total if self.invoice_id else 0.0,
            "position": positions.get(self.id), "consent_on": _ds(self.consent_on.date()) if self.consent_on else None,
        }

    @api.model
    def _algharb_find_family(self, company, phone, email):
        """A family of the school (guardian of one of its pupils) with this phone or email."""
        guardians = self.env["algharb.student"].sudo().with_context(active_test=False).search(
            [("company_id", "=", company.id)]).guardian_id
        email = (email or "").strip().lower()
        for g in guardians:
            if phone and normalize_phone(g.phone) == phone:
                return g
        for g in guardians:
            if email and (g.email or "").strip().lower() == email:
                return g
        for g in guardians:  # the other parent may be the one applying
            if (phone and normalize_phone(g.algharb_guardian2_phone) == phone) \
                    or (email and (g.algharb_guardian2_email or "").lower() == email):
                return g
        return self.env["res.partner"]

    @api.model
    def _algharb_clean(self, company, vals, year=None):
        """Checks a form (public or office) and returns the application's values."""
        env = self.env
        year = year or company.algharb_school_admission_year_id
        if not year or year.company_id != company:
            raise UserError(env._("Choose the school year."))
        level = env["algharb.school.level"].sudo().browse(int(vals.get("level_id") or 0)).exists()
        if not level or level.company_id != company or not level.active:
            raise UserError(env._("Choose the level the child applies for."))
        child = _text(vals, "child_name")
        if len(child) < 3:
            raise UserError(env._("Enter the child's full name."))
        birth = _date(env, vals.get("birth_date"), env._("The date of birth"), required=True)
        age = age_on(birth, year.date_start)
        if age is None or age < 2 or age > 20:
            raise UserError(env._("Check the date of birth."))
        guardian = _text(vals, "guardian_name")
        if len(guardian) < 3:
            raise UserError(env._("Enter the parent's or guardian's full name."))
        phone = normalize_phone(vals.get("guardian_phone"))
        if not phone:
            raise UserError(env._("Enter a valid phone number, e.g. 06 12 34 56 78."))
        email = _text(vals, "guardian_email").lower()
        if email and not EMAIL_RE.match(email):
            raise UserError(env._("Check the email address."))
        massar = normalize_massar(_text(vals, "massar_code")) if vals.get("massar_code") else ""
        if massar and not re.match(r"^[A-Z]\d{9}$", massar):
            raise UserError(env._("A Massar code is a letter followed by nine digits."))
        lang = vals.get("guardian_lang") if vals.get("guardian_lang") in ("ar", "fr", "en") else "fr"
        return {
            "company_id": company.id, "year_id": year.id, "level_id": level.id,
            "child_name": child, "child_name_latin": _text(vals, "child_name_latin") or False, "birth_date": birth,
            "gender": vals.get("gender") if vals.get("gender") in ("female", "male") else False,
            "previous_school": _text(vals, "previous_school") or False, "massar_code": massar or False,
            "transport": bool(vals.get("transport")), "canteen": bool(vals.get("canteen")),
            "needs": _long(vals, "needs") or False, "guardian_name": guardian, "guardian_phone": phone,
            "guardian_email": email or False, "guardian_lang": lang, "city": _text(vals, "city") or False,
            "message": _long(vals, "message") or False,
        }

    @api.model
    def _algharb_check_duplicate(self, data):
        Application = self.sudo()
        same = Application.search([
            ("company_id", "=", data["company_id"]), ("year_id", "=", data["year_id"]),
            ("birth_date", "=", data["birth_date"]), ("state", "in", OPEN_STATES + ("accepted",))])
        name = data["child_name"].casefold()
        dup = same.filtered(lambda a: a.child_name.casefold() == name)
        if dup:
            raise UserError(self.env._("An application for this child was already received (reference %s).",
                                       dup[0].name))
        if Application.search_count([
                ("company_id", "=", data["company_id"]), ("year_id", "=", data["year_id"]),
                ("guardian_phone", "=", data["guardian_phone"]), ("state", "in", OPEN_STATES)]) >= MAX_OPEN_PER_PHONE:
            raise UserError(self.env._("Too many applications are already open for this phone number."))

    @api.model
    def _algharb_level_full(self, year, level):
        row = year._seats_by_level().get(level.id)
        return bool(row and row["left"] is not None and row["left"] <= 0)

    def _algharb_status_url(self, link_base, lang):
        self.ensure_one()
        if not link_base:
            return False
        return f"{link_base}/{lang}/admission/status?" + urlencode({"ref": self.name, "token": self.sudo().access_token})

    def _algharb_email(self, kind):
        """Tells the family, in its language, that the application was received, waitlisted, accepted or refused."""
        self.ensure_one()
        app = self.sudo()
        if not app.guardian_email:
            return False
        lang = LANGS.get(app.guardian_lang, "fr_FR")
        if not self.env["res.lang"]._lang_get(lang):
            lang = self.env.lang
        env = app.with_context(lang=lang).env
        company = app.company_id
        greet = env._("Hello %(name)s,", name=app.guardian_name)
        child = app.child_name
        level = app.level_id.with_context(lang=lang).name
        if kind == "received":
            subject = env._("%(school)s: application %(ref)s received", school=company.name, ref=app.name)
            lines = [env._("We have received the application of %(child)s for %(level)s, school year %(year)s.",
                           child=child, level=level, year=app.year_id.name),
                     env._("Your reference is %(ref)s. The school will contact you after studying it.", ref=app.name)]
            if app.state == "waitlist":
                lines.append(env._("This level is full for now: the application is on the waiting list."))
        elif kind == "waitlist":
            subject = env._("%(school)s: application %(ref)s on the waiting list", school=company.name, ref=app.name)
            position = app._waitlist_position().get(app.id)
            lines = [env._("The application of %(child)s for %(level)s is on the waiting list (position %(pos)s).",
                           child=child, level=level, pos=position or "—"),
                     env._("We will write to you as soon as a seat is free.")]
        elif kind == "accepted":
            subject = env._("%(school)s: %(child)s is accepted", school=company.name, child=child)
            lines = [env._("We are pleased to tell you that %(child)s is accepted in %(class)s for the school year "
                           "%(year)s.", child=child, year=app.year_id.name,
                           **{"class": app.student_id.class_id.name or level})]
            if app.invoice_id:
                lines.append(env._("The registration fee of %(amount)s is due (invoice %(invoice)s): you can pay it "
                                   "at the school's office.", amount=app.invoice_id.currency_id.format(
                                       app.invoice_id.amount_total), invoice=app.invoice_id.name))
        else:
            subject = env._("%(school)s: application %(ref)s", school=company.name, ref=app.name)
            lines = [env._("We are sorry: we cannot accept the application of %(child)s for %(level)s this year.",
                           child=child, level=level)]
            if app.refusal_reason:
                lines.append(app.refusal_reason)
        url = app.status_url
        body = Markup('<div dir="%s"><p>%s</p>') % ("rtl" if lang.startswith("ar") else "ltr", greet)
        for line in lines:
            body += Markup("<p>%s</p>") % line
        if url:
            body += Markup('<p><a href="%s">%s</a></p>') % (url, env._("Follow the application"))
        body += Markup("<p>%s</p></div>") % company.name
        self.env["mail.mail"].sudo().create({
            "subject": subject, "email_to": app.guardian_email,
            "email_from": company.email or False, "body_html": body, "auto_delete": True,
        })
        return True

    # ------------------------------------------------------------------ public form (called as superuser by the controller)

    @api.model
    def _algharb_public_company(self):
        return self.env.user.company_id or self.env["res.company"].sudo().search([], limit=1)

    @api.model
    def _algharb_public_info(self):
        company = self.sudo()._algharb_public_company()
        year = company.algharb_school_admission_year_id
        today = fields.Date.context_today(self)
        is_open = bool(year and year.state == "open" and year.date_end >= today)
        info = {"school": company.name, "company_id": company.id, "logo": bool(company.logo),
                "open": is_open, "year": None, "levels": [],
                "note": company.algharb_school_admission_note or "", "currency": company.currency_id.name,
                "transport": bool(company.algharb_school_transport_fee), "canteen": bool(company.algharb_school_canteen_fee),
                "transport_fee": company.algharb_school_transport_fee, "canteen_fee": company.algharb_school_canteen_fee,
                "insurance": company.algharb_school_insurance_note or "", "privacy": company._algharb_privacy_notice(),
                "fees": self._algharb_public_fees(company, year)}
        if not is_open:
            return info
        seats = year._seats_by_level()
        levels = self.env["algharb.school.level"].sudo().search([("company_id", "=", company.id)])
        info["year"] = {"id": year.id, "name": year.name, "date_start": _ds(year.date_start)}
        info["levels"] = [{
            "id": lv.id, "name": lv.name, "cycle": lv.cycle, **lv._algharb_fees(year),
            "full": bool(seats.get(lv.id) and seats[lv.id]["left"] is not None and seats[lv.id]["left"] <= 0),
        } for lv in levels]
        return info

    @api.model
    def _algharb_public_fees(self, company, year=None):
        """The fees every family may read (standard school-family contract): the running year's grid, and the
        next year's once announced."""
        Year = self.env["algharb.school.year"].sudo().with_company(company)
        today = fields.Date.context_today(self)
        current = Year.search([("company_id", "=", company.id), ("date_start", "<=", today), ("date_end", ">=", today)],
                              limit=1)
        years = current
        upcoming = Year.search([("company_id", "=", company.id), ("date_start", ">", today)], order="date_start", limit=1)
        Fee = self.env["algharb.school.fee"].sudo()
        if upcoming and (upcoming == year or Fee.search_count([("year_id", "=", upcoming.id), ("published_on", "!=", False)])):
            years |= upcoming
        levels = self.env["algharb.school.level"].sudo().search([("company_id", "=", company.id)])
        return [{"year": y.name, "levels": [{"name": lv.name, **lv._algharb_fees(y)} for lv in levels]}
                for y in years.sorted("date_start")]

    @api.model
    def _algharb_public_apply(self, vals, link_base="", lang="fr"):
        info = self._algharb_public_info()
        if not info["open"]:
            raise UserError(self.env._("Online applications are closed."))
        if not vals.get("consent"):
            raise UserError(self.env._("Please accept the processing of the details to send the application."))
        company = self.sudo()._algharb_public_company()
        data = self._algharb_clean(company, vals)
        self._algharb_check_duplicate(data)
        year, level = company.algharb_school_admission_year_id, self.env["algharb.school.level"].sudo().browse(data["level_id"])
        family = self._algharb_find_family(company, data["guardian_phone"], data["guardian_email"])
        app = self.sudo().create({
            **data, "consent_on": fields.Datetime.now(), "consent_notice": "\n".join(info["privacy"]), "source": "web", "family_id": family.id or False,
            "state": "waitlist" if self._algharb_level_full(year, level) else "new",
        })
        lang = lang if lang in ("ar", "fr", "en") else "fr"
        if link_base and re.match(r"^https?://[^\s/]+$", link_base):
            app.status_url = app._algharb_status_url(link_base, lang)
        app._algharb_email("received")
        return {"ref": app.name, "token": app.access_token, "state": app.state, "emailed": bool(app.guardian_email)}

    @api.model
    def _algharb_public_status(self, ref, token):
        app = self.sudo().search([("name", "=", str(ref or "")[:40])], limit=1)
        if not app or not token or not secrets.compare_digest(app.access_token or "", str(token)):
            return None
        return {
            "ref": app.name, "school": app.company_id.name, "state": app.state, "child_name": app.child_name,
            "level_name": app.level_id.with_context(lang=self.env.lang).name, "year_name": app.year_id.name,
            "date": _ds(app.create_date.date()), "decided_on": _ds(app.decided_on),
            "position": app._waitlist_position().get(app.id),
            "class_name": app.student_id.class_id.name or "" if app.state == "accepted" else "",
            "reason": app.refusal_reason or "" if app.state == "refused" else "",
        }


class AlgharbStudent(models.Model):
    """Staff API of online admissions (office staff; the director chooses the year open to applications)."""
    _inherit = "algharb.student"

    @api.model
    def _algharb_admission_settings(self):
        company = self.env.company
        year = company.algharb_school_admission_year_id
        years = self.env["algharb.school.year"].search([("company_id", "=", company.id), ("state", "=", "open")])
        return {"year_id": year.id or None, "year_name": year.name or "", "note": company.algharb_school_admission_note or "",
                "years": [self._algharb_year_row(y) for y in years],
                "cndp_number": company.algharb_school_cndp_number or "",
                "hosting": company.algharb_school_hosting_id.code or "",
                "countries": [{"code": c.code, "name": c.name} for c in self.env["res.country"].search([])],
                "can_edit": self.env.user.has_group("algharb_school_ma.group_school_manager")}

    @api.model
    def algharb_school_admissions(self, state=None, search=None, year_id=None):
        """Applications of a school year (default: the year open to applications) with seats left per level."""
        self._algharb_check()
        company = self.env.company
        settings = self._algharb_admission_settings()
        year = self._algharb_get("algharb.school.year", year_id) if year_id else company.algharb_school_admission_year_id \
            or self.env["algharb.school.year"]._current()
        Application = self.env["algharb.school.application"]
        domain = [("company_id", "=", company.id), ("year_id", "=", year.id if year else 0)]
        every = Application.search(domain)
        if state == "open":
            domain.append(("state", "in", OPEN_STATES))
        elif state:
            domain.append(("state", "=", state))
        if search:
            domain += ["|", "|", "|", ("child_name", "ilike", search), ("guardian_name", "ilike", search),
                       ("name", "ilike", search), ("guardian_phone", "ilike", search)]
        apps = Application.search(domain)
        positions = apps._waitlist_position()
        counts = {s: 0 for s in ("new", "review", "waitlist", "accepted", "refused", "cancelled")}
        for app in every:
            counts[app.state] += 1
        seats = year._seats_by_level() if year else {}
        levels = self.env["algharb.school.level"].search([("company_id", "=", company.id)])
        rows = []
        for lv in levels:
            seat = seats.get(lv.id) or {"capacity": 0, "pupils": 0, "left": 0, "classes": 0}
            mine = every.filtered(lambda a, lv=lv: a.level_id == lv)
            rows.append({"level_id": lv.id, "level_name": lv.name, "classes": seat["classes"],
                         "capacity": seat["capacity"], "pupils": seat["pupils"], "left": seat["left"],
                         "open": len(mine.filtered(lambda a: a.state in ("new", "review"))),
                         "waitlist": len(mine.filtered(lambda a: a.state == "waitlist")),
                         "accepted": len(mine.filtered(lambda a: a.state == "accepted"))})
        return {"settings": settings, "year": self._algharb_year_row(year) if year else None, "counts": counts,
                "seats": rows, "applications": [a._algharb_row(positions) for a in apps]}

    @api.model
    def algharb_school_admission_detail(self, application_id):
        self._algharb_check()
        app = self._algharb_get("algharb.school.application", application_id)
        free = self._algharb_seats(app.year_id)
        classes = [{**self._algharb_class_row(c), "free": None if free.get(c, 0) >= 999 else free.get(c, 0)}
                   for c in app.year_id.class_ids.filtered(lambda c: c.level_id == app.level_id)]
        match = app.family_id or app._algharb_find_family(app.company_id, normalize_phone(app.guardian_phone),
                                                          app.guardian_email)
        family = None
        if match:
            children = self.search([("guardian_id", "=", match.id), ("company_id", "=", app.company_id.id)])
            family = {"id": match.id, "name": match.name, "phone": match.phone or "", "email": match.email or "",
                      "children": [{"id": c.id, "name": c.name, "class_name": c.class_id.name or ""} for c in children]}
        return {"application": app._algharb_row(), "classes": classes, "family": family,
                "registration": app.level_id._algharb_fees(app.year_id)["registration"], "currency": app.company_id.currency_id.name,
                "levels": [self._algharb_level_row(lv) for lv in self.env["algharb.school.level"].search(
                    [("company_id", "=", app.company_id.id)])]}

    @api.model
    def algharb_school_admission_create(self, vals):
        """An application typed in by the office (phone call, visit)."""
        self._algharb_check()
        company = self.env.company
        year = self._algharb_get("algharb.school.year", vals.get("year_id")) if vals.get("year_id") \
            else company.algharb_school_admission_year_id
        if not year:
            raise UserError(self.env._("Choose the school year."))
        Application = self.env["algharb.school.application"]
        data = Application._algharb_clean(company, vals, year=year)
        Application._algharb_check_duplicate(data)
        level = self.env["algharb.school.level"].browse(data["level_id"])
        family = Application._algharb_find_family(company, data["guardian_phone"], data["guardian_email"])
        app = Application.create({**data, "source": "office", "family_id": family.id or False,
                                  "internal_note": (vals.get("internal_note") or "").strip() or False,
                                  "state": "waitlist" if Application._algharb_level_full(year, level) else "review"})
        return {"application": app._algharb_row()}

    @api.model
    def algharb_school_admission_update(self, application_id, vals):
        """Corrects an open application: level, child's or family's details, internal note."""
        self._algharb_check()
        app = self._algharb_get("algharb.school.application", application_id)
        if app.state not in OPEN_STATES:
            raise UserError(self.env._("This application is already decided."))
        merged = {**app._algharb_row(), **vals}
        data = app._algharb_clean(app.company_id, merged, year=app.year_id)
        data.pop("company_id")
        data["internal_note"] = (merged.get("internal_note") or "").strip() or False
        app.write(data)
        return {"application": app._algharb_row()}

    @api.model
    def algharb_school_admission_action(self, application_id, action, reason=None):
        """review | waitlist | refuse (reason told to the family) | cancel (the family withdrew) | reopen."""
        self._algharb_check()
        app = self._algharb_get("algharb.school.application", application_id)
        today = fields.Date.context_today(self)
        if action == "reopen":
            if app.state not in ("refused", "cancelled"):
                raise UserError(self.env._("Only a refused or withdrawn application can be reopened."))
            app.write({"state": "review", "decided_on": False, "refusal_reason": False})
        elif app.state not in OPEN_STATES:
            raise UserError(self.env._("This application is already decided."))
        elif action == "review":
            app.state = "review"
        elif action == "waitlist":
            app.state = "waitlist"
            app._algharb_email("waitlist")
        elif action == "refuse":
            app.write({"state": "refused", "decided_on": today, "refusal_reason": (reason or "").strip()[:1000] or False})
            app._algharb_email("refused")
        elif action == "cancel":
            app.write({"state": "cancelled", "decided_on": today})
        else:
            raise UserError(self.env._("Unknown action."))
        return {"application": app._algharb_row()}

    @api.model
    def algharb_school_admission_accept(self, application_id, class_id, family="auto", bill=True, invoice_date=None):
        """Enrols the child in a class of the application's year and level: the pupil joins the family found by
        phone or email (or a new family is created, family="new"), and the registration fee is billed at once."""
        self._algharb_check()
        app = self._algharb_get("algharb.school.application", application_id)
        if app.state not in OPEN_STATES:
            raise UserError(self.env._("This application is already decided."))
        cls = self._algharb_get("algharb.school.class", class_id)
        if cls.year_id != app.year_id or cls.level_id != app.level_id:
            raise UserError(self.env._("Choose a class of %(level)s in %(year)s.", level=app.level_id.name,
                                       year=app.year_id.name))
        if self._algharb_seats(app.year_id).get(cls, 0) <= 0:
            raise UserError(self.env._("%s is full: raise its capacity or choose another class.", cls.name))
        if family == "new":
            guardian = self.env["res.partner"]
        elif family and family != "auto":
            guardian = self.env["res.partner"].browse(int(family)).exists()
            if not guardian or not self.search_count([("guardian_id", "=", guardian.id),
                                                      ("company_id", "=", app.company_id.id)]):
                raise UserError(self.env._("Choose the family again."))
        else:
            guardian = app.family_id or app._algharb_find_family(app.company_id, normalize_phone(app.guardian_phone),
                                                                 app.guardian_email)
        if not guardian:
            guardian = self._algharb_guardian({"guardian": {
                "name": app.guardian_name, "phone": app.guardian_phone, "email": app.guardian_email or "",
                "lang": app.guardian_lang}})
            if app.city:
                guardian.city = app.city
        today = fields.Date.context_today(self)
        data = self._algharb_student_vals({
            "name": app.child_name, "name_latin": app.child_name_latin, "massar_code": app.massar_code,
            "birth_date": app.birth_date, "gender": app.gender, "transport": app.transport, "canteen": app.canteen,
            "class_id": cls.id, "enrolment_date": max(today, app.year_id.date_start),
        })
        student = self.create({**data, "guardian_id": guardian.id, "company_id": app.company_id.id})
        if app.needs:  # health data: kept once, where only the office and the family read it
            self.env["algharb.school.health"].sudo().create(
                {"student_id": student.id, "special_needs": app.needs, "updated_by_id": self.env.uid})
            app.needs = False
        invoice = self.env["account.move"]
        if bill:
            invoice = student._algharb_bill_registration(app.year_id, invoice_date)
        student._algharb_contract_issue(app.year_id)
        app.write({"state": "accepted", "decided_on": today, "student_id": student.id, "family_id": guardian.id,
                   "invoice_id": invoice.id or False})
        app._algharb_email("accepted")
        return {"application": app._algharb_row(), "student_id": student.id}

    def _algharb_bill_registration(self, year, invoice_date=None):
        """Bills the new pupil's registration fee of the year now (posted invoice to the family); the monthly
        billing then leaves it out."""
        self.ensure_one()
        fee = self._algharb_registration_fee(year)
        if not fee:
            return self.env["account.move"]
        company = self.env.company
        vat = company.algharb_school_vat_tuition
        taxes = company.algharb_ma_sale_taxes()
        if vat != "0" and not taxes.get(vat):
            raise UserError(self.env._("No active sale VAT at %s%%.", vat))
        inv_date = _date(self.env, invoice_date, self.env._("The invoice date")) or fields.Date.context_today(self)
        guardian = self.guardian_id
        Move = self.env["account.move"].with_context(lang=guardian.lang or self.env.lang)
        menv = Move.env
        move = Move.create({
            "move_type": "out_invoice", "partner_id": guardian.id, "company_id": company.id,
            "invoice_date": inv_date, "invoice_date_due": inv_date,
            "invoice_origin": menv._("Registration %(year)s", year=year.name),
            "narration": menv._("Fees exempt from VAT (article 91 of the General Tax Code).") if vat == "0" else False,
            "invoice_line_ids": [(0, 0, {
                "name": menv._("Registration – %(pupil)s (%(class)s) – %(year)s", pupil=self.name,
                               **{"class": self.class_id.name}, year=year.name),
                "quantity": 1, "price_unit": fee, **company._algharb_income_vals("registration"),
                "tax_ids": [(6, 0, [taxes[vat]])] if vat != "0" else [(5, 0, 0)],
            })],
        })
        aml = move.invoice_line_ids.filtered(lambda l: l.display_type == "product")[:1]
        self.env["algharb.school.charge"].create({
            "student_id": self.id, "guardian_id": guardian.id, "company_id": company.id, "year_id": year.id,
            "month": month_start(year.date_start), "kind": "registration", "amount": fee, "discount": 0.0,
            "move_id": move.id, "move_line_id": aml.id,
        })
        move.action_post()
        return move

    @api.model
    def algharb_school_admission_settings_save(self, vals):
        """The director opens the online form for a school year (or closes it) and writes the note to families."""
        self._algharb_check(manager=True)
        company = self.env.company
        year = self._algharb_get("algharb.school.year", vals["year_id"]) if vals.get("year_id") else False
        if year and year.state != "open":
            raise UserError(self.env._("This school year is closed."))
        data = {"algharb_school_admission_year_id": year.id if year else False,
                "algharb_school_admission_note": (vals.get("note") or "").strip()[:2000] or False}
        if "cndp_number" in vals:
            data["algharb_school_cndp_number"] = str(vals["cndp_number"] or "").strip()[:60] or False
        if "hosting" in vals:
            data["algharb_school_hosting_id"] = self.env["res.country"].search(
                [("code", "=", str(vals["hosting"] or "").upper())], limit=1).id
        company.sudo().write(data)
        return self._algharb_admission_settings()
