import datetime

from odoo import api, fields, models
from odoo.exceptions import UserError

from ..lib.ma_attendance import badge_code

# A reading is evidence: after it is recorded only its owner (unknown numbers) and its cancellation may change.
CHANGEABLE = {"employee_id", "voided", "void_reason"}
MAX_AGE_DAYS = 400


class AlgharbAttendancePunch(models.Model):
    _name = "algharb.attendance.punch"
    _description = "Clock-in record"
    _order = "at desc, id desc"

    company_id = fields.Many2one("res.company", required=True, readonly=True, index=True)
    employee_id = fields.Many2one("hr.employee", index=True, ondelete="restrict")
    code = fields.Char("Number on the device", readonly=True)
    at = fields.Datetime("Time", required=True, readonly=True, index=True)
    direction = fields.Selection([("in", "In"), ("out", "Out")], readonly=True)
    origin = fields.Selection([("file", "Imported file"), ("device", "Device"), ("phone", "Phone"),
                               ("correction", "Correction")], required=True, readonly=True)
    source_id = fields.Many2one("algharb.attendance.source", "Device", readonly=True)
    site_id = fields.Many2one("algharb.attendance.site", readonly=True)
    distance = fields.Float("Distance from the site (m)", readonly=True)
    accuracy = fields.Float("Position accuracy (m)", readonly=True)
    dedup_key = fields.Char(readonly=True, copy=False)
    voided = fields.Boolean("Cancelled")
    void_reason = fields.Char("Reason for cancelling")

    _dedup_unique = models.Constraint("UNIQUE(company_id, dedup_key)", "This reading is already recorded.")

    def write(self, vals):
        purge = self.env.context.get("algharb_purge_positions") and set(vals) <= {"distance", "accuracy"}
        if not purge and not set(vals) <= CHANGEABLE:
            raise UserError(self.env._("A clock-in record cannot be changed: ask for a correction."))
        return super().write(vals)

    @api.ondelete(at_uninstall=False)
    def _no_delete(self):
        raise UserError(self.env._("A clock-in record cannot be deleted: ask for a correction."))

    @api.model
    def _algharb_owners(self, company):
        badges = self.env["algharb.attendance.badge"].sudo().search([("company_id", "=", company.id)])
        return {b.code: b.employee_id.id for b in badges}

    @api.model
    def _algharb_record(self, company, readings, origin, source=None):
        """readings: {code, at (naive local), direction}. Records the new ones; what was already recorded (the same
        number at the same second, whatever the file or device) is skipped, so sending twice is harmless."""
        tools = self.env["algharb.attendance.tools"]
        owners = self._algharb_owners(company)
        now = fields.Datetime.now()
        rows, rejected = {}, 0
        for reading in readings:
            code = badge_code(reading["code"])
            at = tools._algharb_to_utc(reading["at"].replace(microsecond=0))
            if not code or at > now + datetime.timedelta(minutes=10) or at < now - datetime.timedelta(days=MAX_AGE_DAYS):
                rejected += 1  # a device with a wrong clock would otherwise fill other months
                continue
            key = f"{code}|{fields.Datetime.to_string(at)}"
            rows[key] = {"company_id": company.id, "code": code, "employee_id": owners.get(code, False), "at": at,
                         "direction": reading.get("direction") or False, "origin": origin,
                         "source_id": source.id if source else False, "dedup_key": key}
        known = set(self.sudo().search([("company_id", "=", company.id), ("dedup_key", "in", list(rows))])
                    .mapped("dedup_key"))
        fresh = [vals for key, vals in rows.items() if key not in known]
        self.sudo().create(fresh)
        return {"received": len(readings), "added": len(fresh), "duplicates": len(readings) - len(fresh) - rejected,
                "rejected": rejected, "unknown": sorted({v["code"] for v in fresh if not v["employee_id"]})}

    @api.model
    def _cron_purge_positions(self):
        """Phone positions are only kept for a while (the reading itself stays)."""
        months = int(self.env["ir.config_parameter"].sudo().get_param("algharb_attendance.location_months") or 12)
        limit = fields.Datetime.now() - datetime.timedelta(days=30 * max(months, 1))
        old = self.sudo().search([("origin", "=", "phone"), ("at", "<", limit), ("accuracy", "!=", 0)])
        old.with_context(algharb_purge_positions=True).write({"distance": 0, "accuracy": 0})
