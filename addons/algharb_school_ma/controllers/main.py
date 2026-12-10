from odoo import http
from odoo.http import request


class AlgharbSchoolReceipt(http.Controller):
    @http.route("/algharb/school/receipt/<int:payment_id>/pdf", type="http", auth="bearer", methods=["GET"], readonly=False)
    def receipt_pdf(self, payment_id):
        """Payment receipt of a family, for the web frontend (bearer API key, rendered as that user)."""
        payment = request.env["account.payment"].browse(payment_id).exists()
        if not payment or payment.payment_type != "inbound":
            raise request.not_found()
        payment.check_access("read")
        lang = payment.partner_id.lang or request.env.lang
        pdf, _type = request.env["ir.actions.report"].with_context(lang=lang)._render_qweb_pdf(
            "account.action_report_payment_receipt", payment.ids)
        filename = f"{payment.name or 'receipt'}.pdf".replace("/", "_")
        return request.make_response(pdf, headers=[
            ("Content-Type", "application/pdf"),
            ("Content-Length", str(len(pdf))),
            ("Content-Disposition", http.content_disposition(filename)),
        ])
