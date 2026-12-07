from odoo import _, fields, models


class AlgharbBankImport(models.TransientModel):
    _name = "algharb.bank.import"
    _description = "Import a bank statement file"

    journal_id = fields.Many2one(
        "account.journal", string="Bank Journal", required=True, domain=[("type", "in", ("bank", "cash"))],
        default=lambda self: self.env["account.journal"].search(
            [*self.env["account.journal"]._check_company_domain(self.env.company), ("type", "=", "bank")], limit=1),
    )
    file = fields.Binary(string="Statement File (CSV)", required=True)
    filename = fields.Char()

    def action_import(self):
        self.ensure_one()
        result = self.env["account.bank.statement.line"].algharb_import_csv(self.journal_id.id, self.file, self.filename or "")
        return {
            "type": "ir.actions.act_window",
            "name": _("Bank operations"),
            "res_model": "account.bank.statement.line",
            "view_mode": "list,form",
            "domain": [("journal_id", "=", self.journal_id.id)],
            "context": {"create": False},
            "help": _("%(created)s operations imported, %(skipped)s already there.", **result),
        }
