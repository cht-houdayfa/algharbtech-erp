from odoo import api, fields, models
from odoo.exceptions import UserError


class AlgharbPayrollAddition(models.AbstractModel):
    """Something owed to an employee that a payslip picks up: it waits until there is a draft payslip ending on or
    after its date, and a validated payslip keeps it."""
    _name = "algharb.payroll.addition"
    _description = "Payslip Addition"
    _order = "date desc, id desc"

    name = fields.Char(string="Reference", required=True)
    employee_id = fields.Many2one("hr.employee", string="Employee", required=True, index=True, ondelete="restrict")
    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company, index=True)
    date = fields.Date(string="Date", required=True, default=fields.Date.context_today)
    payslip_id = fields.Many2one("algharb.payslip", string="Paid With", ondelete="set null", index=True, copy=False)

    def _algharb_check_free(self, payslips):
        if any(slip.state == "done" for slip in payslips):
            raise UserError(self.env._("A validated payslip cannot be modified. Reset it to draft first."))

    @api.model_create_multi
    def create(self, vals_list):
        records = super().create(vals_list)
        records._algharb_check_free(records.payslip_id)
        records._algharb_add_to_drafts()
        return records

    def write(self, vals):
        self._algharb_check_free(self.payslip_id)
        if vals.get("payslip_id"):
            self._algharb_check_free(self.env["algharb.payslip"].browse(vals["payslip_id"]))
        return super().write(vals)

    def unlink(self):
        self._algharb_check_free(self.payslip_id)
        return super().unlink()

    def _algharb_add_to_drafts(self):
        """Puts each record on the earliest draft payslip that ends on or after its date, if there is one."""
        for record in self.filtered(lambda r: not r.payslip_id):
            slip = self.env["algharb.payslip"].sudo().search([
                ("employee_id", "=", record.employee_id.id), ("company_id", "=", record.company_id.id),
                ("state", "=", "draft"), ("date_to", ">=", record.date),
            ], order="date_from", limit=1)
            if slip:
                record.payslip_id = slip

    @api.model
    def _algharb_claim_for(self, slip):
        """A new payslip takes what is still owed."""
        self.sudo().search([
            ("employee_id", "=", slip.employee_id.id), ("company_id", "=", slip.company_id.id),
            ("payslip_id", "=", False), ("date", "<=", slip.date_to),
        ]).write({"payslip_id": slip.id})
