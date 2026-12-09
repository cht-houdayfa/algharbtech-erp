from odoo import SUPERUSER_ID, api
from odoo.tools.convert import convert_file


def migrate(cr, version):
    """The reminder templates are noupdate data: load their new text (credits deducted, attached PDFs, company
    signature for the daily run) and its Arabic and French translations."""
    env = api.Environment(cr, SUPERUSER_ID, {})
    convert_file(env, "algharb_collection_ma", "data/mail_template.xml", {}, mode="init", noupdate=True)
    langs = [code for code, _name in env["res.lang"].get_installed() if code != "en_US"]
    if langs:
        env["ir.module.module"]._load_module_terms(["algharb_collection_ma"], langs, overwrite=True)
