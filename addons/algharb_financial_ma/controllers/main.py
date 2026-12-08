from odoo import http
from odoo.http import request


class AlgharbFinancialPdf(http.Controller):
    @http.route("/algharb/financial/<int:statement_id>/pdf", type="http", auth="bearer", methods=["GET"])
    def pdf(self, statement_id, lang=None):
        """Bilan and CPC as PDF, with the caller's own access rights, in the screen's language."""
        env = request.env
        if lang and env["res.lang"]._lang_get(lang):
            env = env(context=dict(env.context, lang=lang))
        st = env["algharb.financial.statement"].search([("id", "=", statement_id)], limit=1)
        if not st or st.state != "computed":
            return request.not_found()
        pdf, _type = env["ir.actions.report"]._render_qweb_pdf(
            "algharb_financial_ma.action_report_financial_statement", st.ids)
        return request.make_response(pdf, headers=[
            ("Content-Type", "application/pdf"),
            ("Content-Length", str(len(pdf))),
            ("Content-Disposition", http.content_disposition(f"Etats-de-synthese-{st.date_to.year}.pdf")),
        ])
