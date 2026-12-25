from odoo import SUPERUSER_ID, api

from odoo.addons.algharb_school_ma.lib.contract_text import without_fees_online


def migrate(cr, version):
    """The clauses said that the fees are published online; the public page no longer shows prices. Only that
    sentence is replaced, so a school's own wording stays. Contracts already issued are not touched."""
    env = api.Environment(cr, SUPERUSER_ID, {})
    langs = [code for code, _name in env["res.lang"].get_installed()]
    for template in env["algharb.school.contract.template"].search([]):
        for code in langs:
            clauses = str(template.with_context(lang=code).clauses or "")
            fixed = without_fees_online(clauses)
            if fixed != clauses:
                template.with_context(lang=code).clauses = fixed
