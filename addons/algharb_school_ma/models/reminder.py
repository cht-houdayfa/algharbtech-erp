from odoo import api, fields, models
from odoo.exceptions import UserError

CHANNELS = [("email", "Email"), ("whatsapp", "WhatsApp")]


class AlgharbSchoolReminder(models.Model):
    """One overdue reminder to a family: when, by whom, how and for how much."""
    _name = "algharb.school.reminder"
    _description = "School Fee Reminder"
    _order = "create_date desc, id desc"

    guardian_id = fields.Many2one("res.partner", string="Guardian", required=True, ondelete="cascade", index=True)
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    currency_id = fields.Many2one(related="company_id.currency_id")
    channel = fields.Selection(CHANNELS, string="Sent By", required=True)
    amount = fields.Monetary(string="Overdue Amount")
    message = fields.Text(string="Message")


class ResPartner(models.Model):
    _inherit = "res.partner"

    def _algharb_school_late_rows(self, lang):
        """What the family is late on, by pupil and fee, labelled in `lang`:
        [{"student", "label", "amount", "invoices", "due"}], `due` being the oldest date missed."""
        self.ensure_one()
        today = fields.Date.to_string(fields.Date.context_today(self))
        Student = self.with_context(lang=lang).env["algharb.student"]
        rows = []
        for group in Student._algharb_owed(self):
            late = [l for l in group["lines"] if l["due"] and l["due"] < today]
            if group["overdue"] > 0 and late:
                rows.append({"student": group["student"], "label": group["label"], "amount": group["overdue"],
                             "invoices": ", ".join(dict.fromkeys(l["invoice"] for l in late)),
                             "due": fields.Date.to_date(min(l["due"] for l in late))})
        return rows

    def _algharb_whatsapp_contact(self):
        """Who a WhatsApp reminder is written to: the person billed when they have a phone, else the guardian."""
        self.ensure_one()
        billed = self._algharb_billed_to()
        if billed.get("phone"):
            return {"name": billed["name"], "phone": billed["phone"]}
        return {"name": self.name, "phone": self.phone or ""}

    def _algharb_school_reminder_text(self):
        """The short reminder to pass on by WhatsApp, in the family's language; "" when nothing is overdue."""
        self.ensure_one()
        _due, late, _moves = self._algharb_school_overdue()
        if late <= 0:
            return ""
        lang = self.lang or self.env.lang
        env = self.with_context(lang=lang).env
        company = self.env.company
        money = company.currency_id.with_context(lang=lang).format
        rows = self._algharb_school_late_rows(lang)
        lines = [env._("Dear %s,", self._algharb_whatsapp_contact()["name"]),
                 env._("%s: these school fees are past their due date:", company.name)]
        lines += ["- %s: %s" % (" · ".join(x for x in (r["student"], r["label"]) if x), money(r["amount"]))
                  for r in rows]
        # An advance not yet set against an invoice lowers what is really late.
        advance = sum(r["amount"] for r in rows) - late
        if rows and company.currency_id.compare_amounts(advance, 0) > 0:
            lines.append(env._("Already received on account: %s", money(advance)))
        lines.append(env._("Total overdue: %s", money(late)))
        lines.append(env._("Please settle them at the school's office, by cheque or by transfer. "
                           "If you have already paid, please disregard this message."))
        return "\n".join(lines)


class AlgharbStudent(models.Model):
    _inherit = "algharb.student"

    @api.model
    def algharb_school_family(self, partner_id):
        result = super().algharb_school_family(partner_id)
        guardian = self._algharb_family(partner_id)
        result["reminder_text"] = guardian._algharb_school_reminder_text()
        result["reminder_phone"] = guardian._algharb_whatsapp_contact()["phone"]
        result["reminders"] = [
            {"date": fields.Datetime.to_string(r.create_date), "by": r.create_uid.name, "channel": r.channel,
             "amount": r.amount}
            for r in self.env["algharb.school.reminder"].search(
                [("guardian_id", "=", guardian.id), ("company_id", "=", self.env.company.id)], limit=20)]
        return result

    @api.model
    def algharb_school_reminder_whatsapp(self, partner_id):
        """Records that the office opened a family's reminder in WhatsApp (it is sent from their own phone)."""
        self._algharb_check()
        guardian = self._algharb_family(partner_id)
        text = guardian._algharb_school_reminder_text()
        if not text:
            raise UserError(self.env._("This family has nothing overdue."))
        self.env["algharb.school.reminder"].create({
            "guardian_id": guardian.id, "channel": "whatsapp", "message": text,
            "amount": guardian._algharb_school_overdue()[1]})
        return True
