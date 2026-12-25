from odoo import SUPERUSER_ID, api

from odoo.addons.algharb_school_ma.lib.contract_text import DEFAULT_CLAUSES, lang_key, text_to_html, wrong_language


def migrate(cr, version):
    """The clauses of a school year were kept in one language for all (the last one saved): put the standard text
    back in the languages that hold a copy of another one. Contracts already issued are not touched."""
    env = api.Environment(cr, SUPERUSER_ID, {})
    langs = [code for code, _name in env["res.lang"].get_installed()]
    for template in env["algharb.school.contract.template"].search([]):
        values = {code: str(template.with_context(lang=code).clauses or "") for code in langs}
        for code in wrong_language(values):
            template.with_context(lang=code).clauses = text_to_html(DEFAULT_CLAUSES[lang_key(code)])
