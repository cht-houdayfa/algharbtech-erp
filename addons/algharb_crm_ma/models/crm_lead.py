import re

from odoo import api, fields, models
from odoo.exceptions import UserError
from odoo.tools import html2plaintext

DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
CARDS_PER_STAGE = 50


class CrmLead(models.Model):
    _inherit = "crm.lead"

    def _algharb_card(self, today):
        return {
            "id": self.id,
            "name": self.name,
            "company": self.partner_id.commercial_partner_id.name or self.partner_name or self.contact_name or "",
            "revenue": self.expected_revenue,
            "probability": self.probability,
            "deadline": fields.Date.to_string(self.date_deadline) if self.date_deadline else False,
            "late": bool(self.date_deadline and self.date_deadline < today and self.won_status == "pending"),
            "user": self.user_id.name or "",
        }

    @api.model
    def algharb_pipeline(self, query="", mine=False):
        """The opportunities board: every stage in order, with its open opportunities and their total."""
        domain = [("type", "=", "opportunity")]
        if mine:
            domain.append(("user_id", "=", self.env.uid))
        query = (query or "").strip()[:100]
        if query:
            domain += ["|", "|", "|", ("name", "ilike", query), ("partner_name", "ilike", query),
                       ("partner_id.name", "ilike", query), ("contact_name", "ilike", query)]
        today = fields.Date.context_today(self)
        stages = self.env["crm.stage"].search([])
        counts = {stage.id: (count, revenue) for stage, count, revenue in self._read_group(
            domain, ["stage_id"], ["__count", "expected_revenue:sum"]) if stage}
        result = []
        for stage in stages:
            leads = self.search(domain + [("stage_id", "=", stage.id)], limit=CARDS_PER_STAGE,
                                order="priority desc, date_deadline asc, id desc")
            count, revenue = counts.get(stage.id, (0, 0.0))
            result.append({
                "id": stage.id,
                "name": stage.name,
                "won": stage.is_won,
                "count": count,
                "revenue": revenue,
                "cards": [lead._algharb_card(today) for lead in leads],
            })
        return result

    @api.model
    def algharb_create_opportunity(self, name, company="", contact="", email="", phone="", revenue=0.0, deadline=""):
        """Creates an opportunity in the first stage; returns its id."""
        name = (name or "").strip()[:200]
        if not name:
            raise UserError(self.env._("Give the opportunity a title."))
        vals = {
            "type": "opportunity",
            "name": name,
            "partner_name": (company or "").strip()[:200] or False,
            "contact_name": (contact or "").strip()[:200] or False,
            "email_from": (email or "").strip()[:200] or False,
            "phone": (phone or "").strip()[:50] or False,
            "expected_revenue": max(float(revenue or 0), 0.0),
            "user_id": self.env.uid,
        }
        if deadline and DATE.match(deadline):
            vals["date_deadline"] = deadline
        if vals["partner_name"]:
            partner = self.env["res.partner"].search(
                [("is_company", "=", True), ("name", "=ilike", vals["partner_name"])], limit=1)
            if partner:
                vals["partner_id"] = partner.id
        return self.create(vals).id

    def algharb_detail(self):
        """One opportunity with its stages and quotations, for the frontend page."""
        self.ensure_one()
        lead = self.with_context(active_test=False)
        today = fields.Date.context_today(self)
        orders = lead.order_ids.filtered(lambda o: o.state != "cancel").sorted("id", reverse=True)
        partner = lead.partner_id.commercial_partner_id
        return {
            **lead._algharb_card(today),
            "contact": lead.contact_name or (lead.partner_id.name if lead.partner_id != partner else "") or "",
            "email": lead.email_from or "",
            "phone": lead.phone or "",
            "partnerId": partner.id or False,
            "ice": (partner.ma_ice or "") if partner else "",
            "status": lead.won_status,
            "stageId": lead.stage_id.id,
            "lostReason": lead.lost_reason_id.name or "",
            "notes": html2plaintext(lead.description or "").strip(),
            "created": fields.Date.to_string(lead.create_date.date()),
            "stages": [{"id": s.id, "name": s.name, "won": s.is_won} for s in self.env["crm.stage"].search([])],
            "lostReasons": [{"id": r.id, "name": r.name} for r in self.env["crm.lost.reason"].search([])],
            "quotations": [{
                "id": o.id, "name": o.name, "state": o.state, "total": o.amount_total,
                "date": fields.Date.to_string(o.date_order.date()),
            } for o in orders],
        }

    def algharb_set_stage(self, stage_id):
        self.ensure_one()
        stage = self.env["crm.stage"].browse(int(stage_id)).exists()
        if not stage:
            raise UserError(self.env._("This stage does not exist."))
        if stage.is_won:
            return self.algharb_mark_won()
        if not self.active:
            self.action_restore()
        self.stage_id = stage
        return True

    def algharb_mark_won(self):
        self.ensure_one()
        return self.action_set_won()

    def algharb_mark_lost(self, reason_id=False, note=""):
        self.ensure_one()
        values = {}
        if reason_id:
            reason = self.env["crm.lost.reason"].browse(int(reason_id)).exists()
            if reason:
                values["lost_reason_id"] = reason.id
        note = (note or "").strip()[:1000]
        if note:
            self.message_post(body=note)
        self.action_set_lost(**values)
        return True

    def algharb_reopen(self):
        self.ensure_one()
        lead = self.with_context(active_test=False)
        if not lead.active:
            lead.action_restore()
        elif lead.stage_id.is_won:
            first = self.env["crm.stage"].search([("is_won", "=", False)], order="sequence desc", limit=1)
            lead.write({"stage_id": first.id, "probability": lead.automated_probability})
        return True

    def algharb_link_quotation(self, order_id):
        """Ties a quotation made in the frontend to the opportunity (and its customer, when it had none)."""
        self.ensure_one()
        order = self.env["sale.order"].browse(int(order_id)).exists()
        if not order:
            raise UserError(self.env._("This quotation does not exist."))
        order.opportunity_id = self
        if not self.partner_id:
            self.partner_id = order.partner_id
        return True
