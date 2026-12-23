from odoo import api, models


class AlgharbSchoolParent(models.AbstractModel):
    """The parents' area: the family's payment plan for the year (monthly, each term, the whole year) with its
    schedule, and the cheques it handed in."""
    _inherit = "algharb.school.parent"

    @api.model
    def algharb_parent_account(self):
        result = super().algharb_parent_account()
        guardian, _children, company = self._algharb_parent()
        Student = self.env["algharb.student"].sudo().with_company(company)
        year = self.env["algharb.school.year"].sudo().with_company(company)._current()
        if year:
            result["plan"] = Student._algharb_plan_data(guardian, year)
        cheques = self.env["algharb.school.cheque"].sudo().search(
            [("guardian_id", "=", guardian.id), ("company_id", "=", company.id), ("state", "!=", "cancelled")],
            order="due_date desc", limit=24)
        result["cheques"] = [{
            "id": c.id, "bank": c.bank, "number": c.number, "amount": c.amount, "due_date": str(c.due_date),
            "state": c.state, "open_bounce": bool(c._algharb_open_bounce()),
            "deposited_on": str(c.deposit_id.date) if c.deposit_id else None,
        } for c in cheques]
        return result


class AlgharbSchoolCheque(models.Model):
    _inherit = "algharb.school.cheque"

    def _algharb_notify_bounce(self):
        """The family learns that its cheque bounced and that the fees it paid are due again."""
        res = super()._algharb_notify_bounce()
        Push = self.env["algharb.push"]
        for c in self:
            users = c.guardian_id._algharb_family_users()
            if users:
                number, bank = c.number, c.bank
                Push._send(users, lambda env, number=number, bank=bank: (
                    env._("Cheque returned unpaid"),
                    env._("Your cheque %(bank)s no. %(number)s was returned unpaid by the bank. Please contact the "
                          "school to replace it.", bank=bank, number=number),
                ), "/parent/account", tag=f"cheque-{c.id}", key=f"cheque:{c.id}:bounced")
        return res
