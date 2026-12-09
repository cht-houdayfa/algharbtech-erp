from odoo import fields, models


class AlgharbCollectionReminder(models.Model):
    _name = "algharb.collection.reminder"
    _description = "Customer Payment Reminder"
    _order = "create_date desc, id desc"

    company_id = fields.Many2one("res.company", required=True, default=lambda self: self.env.company)
    currency_id = fields.Many2one(related="company_id.currency_id")
    partner_id = fields.Many2one("res.partner", string="Customer", required=True, index=True, ondelete="cascade")
    level = fields.Selection([("1", "Friendly reminder"), ("2", "Firm reminder"), ("3", "Formal notice")], required=True)
    move_ids = fields.Many2many("account.move", string="Invoices")
    amount = fields.Monetary(string="Amount Claimed", help="Overdue invoices less the customer's open credits.")
    credits = fields.Monetary(string="Credits Deducted", help="Open credit notes and payments not yet matched.")
    auto = fields.Boolean(string="Automatic", help="Sent by the daily run, not by a user.")
    pdf_count = fields.Integer(string="Invoice PDFs")
    email = fields.Char()
    mail_id = fields.Many2one("mail.mail", string="Email Message", ondelete="set null")
