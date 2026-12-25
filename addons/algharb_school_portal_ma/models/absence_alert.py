import logging
from datetime import timedelta

from markupsafe import Markup

from odoo import api, fields, models
from odoo.exceptions import UserError
from odoo.tools import format_date

from odoo.addons.algharb_school_ma.models.school_api import _date

_logger = logging.getLogger(__name__)

WAIT_MINUTES = 10   # the time the teacher has to correct a wrong tap before the family is told
REASON_DAYS = 30    # a family may explain an absence of the last 30 days
RANK = {"present": 0, "late": 1, "absent": 2}


def _ds(value):
    return value.isoformat() if value else None


class AlgharbSchoolAbsenceAlert(models.Model):
    """What a family was told about a pupil's day, and what it answered. Kept apart from the roll, whose lines are
    written again at each save."""
    _name = "algharb.school.absence.alert"
    _description = "Absence Alert to a Family"
    _order = "date desc, id desc"

    student_id = fields.Many2one("algharb.student", string="Pupil", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one("res.company", required=True, index=True)
    roll_id = fields.Many2one("algharb.school.roll", ondelete="set null", index=True)
    date = fields.Date(string="Date", required=True, index=True)
    kind = fields.Selection([("present", "Present"), ("absent", "Absent"), ("late", "Late")], string="Kind",
                            required=True, default="present")
    # What the family believes: nothing said means present.
    told_kind = fields.Selection([("present", "Present"), ("absent", "Absent"), ("late", "Late")], string="Family Told",
                                 required=True, default="present")
    state = fields.Selection([("none", "Nothing to send"), ("pending", "To send"), ("push", "Sent to the phone"),
                              ("email", "Sent by email"), ("unreached", "Not reached")],
                             string="Alert", required=True, default="none", index=True)
    due_at = fields.Datetime(string="To Send At")
    told_at = fields.Datetime(string="Told At")
    # Emails are deleted once sent: those left tell which could not be delivered.
    mail_ids = fields.Many2many("mail.mail", string="Emails")
    mail_count = fields.Integer(string="Emails Written")
    called_at = fields.Datetime(string="Called At")
    called_by_id = fields.Many2one("res.users", string="Called by")
    family_reason = fields.Char(string="Family's Reason")
    reason_state = fields.Selection([("asked", "To decide"), ("accepted", "Accepted"), ("refused", "Refused")],
                                    string="Decision", index=True)
    reason_at = fields.Datetime(string="Reason Given At")
    answer = fields.Char(string="School's Answer")
    decided_by_id = fields.Many2one("res.users", string="Decided by")

    _student_date_uniq = models.Constraint("UNIQUE(student_id, date)", "One alert per pupil and day.")

    # ------------------------------------------------------------------ from the roll

    @api.model
    def _algharb_from_roll(self, roll):
        """Called (as superuser) after a roll is saved: plans, cancels or corrects what the families are told."""
        lines = {line.student_id: line for line in roll.line_ids}
        alerts = {a.student_id: a for a in self.search([("company_id", "=", roll.company_id.id), ("date", "=", roll.date)])
                  if a.student_id.class_id == roll.class_id}
        for pupil in lines.keys() - alerts.keys():
            alerts[pupil] = self.create({"student_id": pupil.id, "company_id": roll.company_id.id, "date": roll.date})
        today = roll.date == self.env["algharb.school.run"]._algharb_today(roll.company_id)
        for pupil, alert in alerts.items():
            line = lines.get(pupil)
            # A page opened before the office's decision must not undo it.
            if line and line.kind == "absent" and alert.reason_state == "accepted" and not line.justified:
                line.justified = True
            alert._algharb_plan(line.kind if line else "present", roll, today)

    def _algharb_plan(self, kind, roll, today):
        self.ensure_one()
        waiting = self.state == "pending" and self.kind == kind
        self.write({"kind": kind, "roll_id": roll.id})
        if kind != "absent" and self.reason_state:
            self.reason_state = False  # nothing left to explain
        if kind == self.told_kind:
            if self.state == "pending":
                self.state = "none"
        elif RANK[kind] < RANK[self.told_kind]:
            if self._algharb_unreached() and not self.called_at:
                self.write({"state": "none", "told_kind": kind})  # the family never heard of it
            else:
                self.write({"called_at": False, "called_by_id": False})
                self._algharb_tell()  # good news does not wait
        elif today and not waiting:
            self.write({"state": "pending", "due_at": roll.taken_at + timedelta(minutes=WAIT_MINUTES),
                        "called_at": False, "called_by_id": False})
            self.env.ref("algharb_school_portal_ma.cron_absence_alert")._trigger(self.due_at)

    @api.model
    def _algharb_cron_send(self):
        for alert in self.sudo().search([("state", "=", "pending"), ("due_at", "<=", fields.Datetime.now())]):
            # The server was stopped for days: an old absence is no longer news.
            today = self.env["algharb.school.run"]._algharb_today(alert.company_id)
            if alert.student_id.state != "enrolled" or alert.date < today - timedelta(days=1):
                alert.state = "none"
                continue
            alert._algharb_tell()

    # ------------------------------------------------------------------ to the family

    def _algharb_tell(self):
        """Tells the family what the roll says now: on its phones, else by email; else the office has to call."""
        self.ensure_one()
        vals = {"state": "unreached", "mail_ids": [(5,)], "mail_count": 0}
        try:
            with self.env.cr.savepoint():
                if self._algharb_push():
                    vals["state"] = "push"
                else:
                    mails = self._algharb_email()
                    if mails:
                        vals.update(state="email", mail_ids=[(6, 0, mails.ids)], mail_count=len(mails))
        except Exception:  # noqa: BLE001 - the roll is kept; the office sees that the family was not reached
            _logger.exception("Absence alert %s failed", self.id)
        self.write(dict(vals, told_kind=self.kind, told_at=fields.Datetime.now()))

    def _algharb_text(self, env):
        """(title, body) in the language of env."""
        name, day = self.student_id.name, format_date(env, self.date)
        if self.kind == "absent":
            title = env._("%s is absent", name)
            justified = self.roll_id.line_ids.filtered(lambda l: l.student_id == self.student_id).justified
            body = (env._("%(name)s was marked absent on %(date)s. The absence is noted as justified.", name=name, date=day)
                    if justified else
                    env._("%(name)s was marked absent on %(date)s. You can write the reason in the parents' area.",
                          name=name, date=day))
        elif self.kind == "late":
            title = env._("%s arrived late", name)
            body = (env._("Correction: %(name)s is at school, and arrived late on %(date)s.", name=name, date=day)
                    if self.told_kind == "absent" else
                    env._("%(name)s was marked late on %(date)s.", name=name, date=day))
        else:
            title = env._("Correction: %s was present", name)
            body = (env._("%(name)s was not absent on %(date)s. We apologise for the mistake.", name=name, date=day)
                    if self.told_kind == "absent" else
                    env._("%(name)s was not late on %(date)s. We apologise for the mistake.", name=name, date=day))
        return title, body

    def _algharb_push(self):
        users = self.student_id.guardian_id._algharb_family_users()
        return self.env["algharb.push"]._send(users, self._algharb_text, f"/parent/child/{self.student_id.id}",
                                              tag=f"absence-{self.student_id.id}-{self.date}")

    def _algharb_addresses(self):
        guardian = self.student_id.guardian_id
        found = [guardian.email, *guardian._algharb_family_users().filtered("active").mapped("email")]
        if not any(found):
            found = [guardian.algharb_guardian2_email]
        return list(dict.fromkeys(e.strip().lower() for e in found if e and e.strip()))

    def _algharb_email(self):
        addresses = self._algharb_addresses()
        if not addresses:
            return self.env["mail.mail"]
        company = self.company_id
        lang = self.student_id.guardian_id.lang or company.partner_id.lang or "en_US"
        env = self.with_context(lang=lang).env
        title, body = self._algharb_text(env)
        html = Markup('<div dir="%s"><p>%s</p><p>%s</p></div>') % (
            "rtl" if lang.startswith("ar") else "ltr", body, company.name)
        # One each: separated parents do not see each other's address.
        return self.env["mail.mail"].create([{
            "subject": f"{company.name}: {title}", "email_to": address,
            "email_from": company.email or False, "body_html": html, "auto_delete": True} for address in addresses])

    # ------------------------------------------------------------------ for the office

    def _algharb_unreached(self):
        return self.filtered(lambda a: a.state == "unreached" or (
            a.state == "email" and len(a.mail_ids.filtered(lambda m: m.state == "exception")) >= a.mail_count))

    def _algharb_line(self):
        self.ensure_one()
        return self.env["algharb.school.absence"].search(
            [("student_id", "=", self.student_id.id), ("date", "=", self.date)], limit=1)

    def _algharb_row(self):
        self.ensure_one()
        guardian = self.student_id.guardian_id
        return {
            "id": self.id, "student_id": self.student_id.id, "name": self.student_id.name,
            "class_name": self.student_id.class_id.name or "", "date": _ds(self.date), "kind": self.kind,
            "state": "unreached" if self._algharb_unreached() else self.state,
            "told_at": self.env["algharb.student"]._algharb_local(self.told_at) if self.told_at else None,
            "guardian_name": guardian.name or "", "phone": guardian.phone or "",
            "phone2": guardian.algharb_guardian2_phone or "", "called_by": self.called_by_id.name or "",
            "justified": self._algharb_line().justified,
            "family_reason": self.family_reason or "", "reason_state": self.reason_state or None,
            "answer": self.answer or "", "decided_by": self.decided_by_id.name or "",
        }


class AlgharbStudent(models.Model):
    """Web frontend API: the alerts sent to the families and the reasons they give (school office only)."""
    _inherit = "algharb.student"

    @api.model
    def algharb_school_roll_save(self, class_id, date, lines, request_id=None, taken_at=None):
        result = super().algharb_school_roll_save(class_id, date, lines, request_id=request_id, taken_at=taken_at)
        if result.get("duplicate") or result.get("conflict"):
            return result
        roll = self.env["algharb.school.roll"].sudo().search(
            [("class_id", "=", result["class"]["id"]), ("date", "=", result["date"])], limit=1)
        try:
            with self.env.cr.savepoint():
                self.env["algharb.school.absence.alert"].sudo()._algharb_from_roll(roll)
        except Exception:  # noqa: BLE001 - the roll must be kept whatever happens to the alerts
            _logger.exception("Absence alerts of roll %s failed", roll.id)
        return result

    @api.model
    def _algharb_absence_alert(self, alert_id):
        self._algharb_check()
        return self._algharb_get("algharb.school.absence.alert", alert_id).sudo()

    @api.model
    def algharb_school_absence_desk(self, date=None):
        """The families' reasons waiting for a decision (any day) and what each family was told on a day."""
        self._algharb_check()
        company = self.env.company
        today = self.env["algharb.school.run"].sudo()._algharb_today(company)
        day = _date(self.env, date, self.env._("The date")) or today
        Alert = self.env["algharb.school.absence.alert"].sudo()
        base = [("company_id", "=", company.id)]
        alerts = Alert.search(base + [("date", "=", day), ("state", "!=", "none")]).sorted(lambda a: a.student_id.name)
        to_call = alerts._algharb_unreached().filtered(
            lambda a: not a.called_at and not a._algharb_line().justified)
        decided = Alert.search(base + [("reason_state", "in", ("accepted", "refused")),
                                       ("date", ">=", today - timedelta(days=REASON_DAYS))], limit=30)
        return {
            "date": _ds(day), "today": _ds(today),
            "reasons": [a._algharb_row() for a in Alert.search(base + [("reason_state", "=", "asked")], order="reason_at")],
            "decided": [a._algharb_row() for a in decided],
            "to_call": [a._algharb_row() for a in to_call], "alerts": [a._algharb_row() for a in alerts],
        }

    @api.model
    def algharb_school_absence_called(self, alert_id):
        """The office called a family that no alert reached."""
        self._algharb_absence_alert(alert_id).write({"called_at": fields.Datetime.now(), "called_by_id": self.env.uid})
        return {"ok": True}

    @api.model
    def algharb_school_absence_decide(self, alert_id, accept, answer=None):
        """Accepts the family's reason (the absence becomes justified) or refuses it, with an answer the family reads."""
        alert = self._algharb_absence_alert(alert_id)
        answer = (answer or "").strip()[:200]
        line = alert._algharb_line()
        if not alert.reason_state or line.kind != "absent":
            raise UserError(self.env._("This absence was corrected: there is nothing left to decide."))
        if not accept and not answer:
            raise UserError(self.env._("Write why the reason is refused: the family will read it."))
        alert.write({"reason_state": "accepted" if accept else "refused", "answer": answer or False,
                     "decided_by_id": self.env.uid})
        line.justified = bool(accept)
        name, day = alert.student_id.name, alert.date
        self.env["algharb.push"]._send(alert.student_id.guardian_id._algharb_family_users(), lambda env: (
            env._("Reason accepted") if accept else env._("Reason refused"),
            env._("%(name)s: the absence of %(date)s is now justified.", name=name, date=format_date(env, day)) if accept
            else env._("%(name)s: the reason for the absence of %(date)s was not accepted. Open the app for the answer.",
                       name=name, date=format_date(env, day)),
        ), f"/parent/child/{alert.student_id.id}", tag=f"absence-reason-{alert.id}")
        return {"ok": True}


class AlgharbSchoolParent(models.AbstractModel):
    """The parents' area: the family writes the reason of an absence; the office accepts or refuses it."""
    _inherit = "algharb.school.parent"

    @api.model
    def _algharb_explainable(self, absence, alert):
        """Unjustified, recent, and not already waiting for the office."""
        today = self.env["algharb.school.run"].sudo()._algharb_today(absence.company_id)
        return (absence.kind == "absent" and not absence.justified and alert.reason_state != "asked"
                and absence.date >= today - timedelta(days=REASON_DAYS))

    @api.model
    def algharb_parent_child(self, student_id, term=None):
        result = super().algharb_parent_child(student_id, term)
        child = self._algharb_child(student_id)
        alerts = {_ds(a.date): a for a in self.env["algharb.school.absence.alert"].sudo().search(
            [("student_id", "=", child.id), ("reason_state", "!=", False)])}
        absences = {_ds(a.date): a for a in child.absence_ids}
        none = self.env["algharb.school.absence.alert"].sudo()
        for row in result["absences"]:
            alert = alerts.get(row["date"], none)
            row.update({"can_explain": self._algharb_explainable(absences[row["date"]], alert),
                        "reason_state": alert.reason_state or None, "family_reason": alert.family_reason or "",
                        "answer": alert.answer or ""})
        return result

    @api.model
    def algharb_parent_absence_reason(self, student_id, date, reason):
        child = self._algharb_child(student_id)
        day = _date(self.env, date, self.env._("The date"), required=True)
        reason = " ".join(str(reason or "").split())[:200]
        if not reason:
            raise UserError(self.env._("Write the reason of the absence."))
        absence = child.absence_ids.filtered(lambda a: a.date == day and a.kind == "absent")[:1]
        Alert = self.env["algharb.school.absence.alert"].sudo()
        alert = Alert.search([("student_id", "=", child.id), ("date", "=", day)], limit=1)
        if not absence or not self._algharb_explainable(absence, alert):
            raise UserError(self.env._("This absence cannot be explained online any more: please contact the school."))
        alert = alert or Alert.create({"student_id": child.id, "company_id": child.company_id.id, "date": day,
                                       "kind": "absent", "roll_id": absence.roll_id.id})
        alert.write({"family_reason": reason, "reason_state": "asked", "reason_at": fields.Datetime.now(),
                     "answer": False, "decided_by_id": False})
        office = self.env.ref("algharb_school_ma.group_school_user").sudo().all_user_ids.filtered(
            lambda u: child.company_id in u.company_ids and not u.share)
        name = child.name
        self.env["algharb.push"]._send(office, lambda env: (
            env._("Reason for an absence"),
            env._("%(name)s's family explains the absence of %(date)s.", name=name, date=format_date(env, day)),
        ), "/school/attendance/alerts", tag="absence-reasons")
        return {"ok": True}
