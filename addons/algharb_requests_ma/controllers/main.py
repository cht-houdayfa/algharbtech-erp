import base64

from odoo import http
from odoo.http import request

LANGS = {"ar": "ar_001", "fr": "fr_FR", "en": "en_US"}


def _file(data, filename, mimetype):
    return request.make_response(data, headers=[
        ("Content-Type", mimetype), ("Content-Length", str(len(data))),
        ("X-Content-Type-Options", "nosniff"),
        ("Content-Disposition", http.content_disposition(filename.replace("/", "-"))),
    ])


def _attachment(content, name):
    data = base64.b64decode(content)
    kind = ("application/pdf" if data.startswith(b"%PDF-")
            else "image/png" if data.startswith(b"\x89PNG") else "image/jpeg")
    return _file(data, name or "document", kind)


class AlgharbSelfFiles(http.Controller):
    """The employee's documents for the web frontend (bearer API key): each route checks whose they are."""

    @http.route("/algharb/me/certificate/<int:request_id>/pdf", type="http", auth="bearer", methods=["GET"],
                readonly=False)
    def certificate(self, request_id, **kw):
        record = request.env["algharb.self"]._algharb_visible(request_id)
        if record.state != "approved" or not record.type_id.code.startswith("cert_"):
            raise request.not_found()
        lang = LANGS.get(record.certificate_lang) or request.env.lang
        if not request.env["res.lang"]._lang_get(lang):
            lang = "en_US"
        pdf, _type = request.env["ir.actions.report"].sudo().with_context(lang=lang)._render_qweb_pdf(
            "algharb_requests_ma.action_report_certificate", record.ids, data={"lang": lang})
        return _file(pdf, f"{record.name}.pdf", "application/pdf")

    @http.route("/algharb/me/payslip/<int:slip_id>/pdf", type="http", auth="bearer", methods=["GET"], readonly=False)
    def payslip(self, slip_id, **kw):
        employee = request.env["algharb.self"]._algharb_me()
        slip = request.env["algharb.payslip"].sudo().search(
            [("id", "=", slip_id), ("employee_id", "=", employee.id), ("state", "=", "done")])
        if not slip:
            raise request.not_found()
        pdf, _type = request.env["ir.actions.report"].sudo()._render_qweb_pdf(
            "algharb_payroll_ma.action_report_payslip", slip.ids)
        return _file(pdf, f"payslip-{slip.date_to:%Y-%m}.pdf", "application/pdf")

    @http.route("/algharb/me/request/<int:request_id>/file", type="http", auth="bearer", methods=["GET"])
    def attachment(self, request_id, **kw):
        record = request.env["algharb.self"]._algharb_visible(request_id)
        if not record.attachment:
            raise request.not_found()
        return _attachment(record.attachment, record.attachment_name)

    @http.route("/algharb/me/expense/<int:line_id>/file", type="http", auth="bearer", methods=["GET"])
    def receipt(self, line_id, **kw):
        line = request.env["algharb.request.expense"].sudo().browse(line_id).exists()
        if not line:
            raise request.not_found()
        request.env["algharb.self"]._algharb_visible(line.request_id.id)
        if not line.attachment:
            raise request.not_found()
        return _attachment(line.attachment, line.attachment_name)
