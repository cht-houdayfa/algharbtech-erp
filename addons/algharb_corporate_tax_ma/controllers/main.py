from odoo import http
from odoo.http import request


class AlgharbCorporateTaxPdf(http.Controller):
    @http.route("/algharb/corporate-tax/<int:tax_id>/pdf", type="http", auth="bearer", methods=["GET"])
    def pdf(self, tax_id, lang=None):
        """Corporate income tax computation as PDF, with the caller's own access rights, in the screen's language."""
        env = request.env
        if lang and env["res.lang"]._lang_get(lang):
            env = env(context=dict(env.context, lang=lang))
        ret = env["algharb.corporate.tax"].search([("id", "=", tax_id)], limit=1)
        if not ret or ret.state == "draft":
            return request.not_found()
        pdf, _type = env["ir.actions.report"]._render_qweb_pdf("algharb_corporate_tax_ma.action_report_corporate_tax", ret.ids)
        return request.make_response(pdf, headers=[
            ("Content-Type", "application/pdf"),
            ("Content-Length", str(len(pdf))),
            ("Content-Disposition", http.content_disposition(f"IS-{ret.date_to.year}.pdf")),
        ])
