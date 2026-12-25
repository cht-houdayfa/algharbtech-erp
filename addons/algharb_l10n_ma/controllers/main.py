from odoo import http
from odoo.http import request


LANGS = {"ar": "ar_001", "fr": "fr_FR", "en": "en_US"}


class AlgharbInvoicePdf(http.Controller):
    @http.route("/algharb/invoice/<int:move_id>/pdf", type="http", auth="bearer", methods=["GET"], readonly=False)
    def invoice_pdf(self, move_id, lang=None, **kw):
        """Invoice PDF for the web frontend, which signs in with a per-user API key.

        Odoo's /report routes need a browser session; this one takes the same bearer
        key as the JSON-2 API and renders the report as that user, so record rules apply.
        `lang` (ar, fr, en) picks the document's language; without it, the customer's own is used.
        """
        move = request.env["account.move"].browse(move_id).exists()
        if not move or not move.is_sale_document(include_receipts=True):
            raise request.not_found()
        move.check_access("read")
        pdf, _type = request.env["ir.actions.report"].with_context(
            algharb_doc_lang=LANGS.get(lang))._render_qweb_pdf("account.account_invoices", move.ids)
        filename = f"{move._get_report_base_filename()}.pdf".replace("/", "_")
        return request.make_response(pdf, headers=[
            ("Content-Type", "application/pdf"),
            ("Content-Length", str(len(pdf))),
            ("Content-Disposition", http.content_disposition(filename)),
        ])
