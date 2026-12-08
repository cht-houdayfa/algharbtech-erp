import base64

from odoo import http
from odoo.http import request


class AlgharbPayslipPdf(http.Controller):
    @http.route("/algharb/payslip/<int:slip_id>/pdf", type="http", auth="bearer", methods=["GET"], readonly=False)
    def payslip_pdf(self, slip_id):
        """Payslip PDF for the web frontend, rendered as the signed-in user (HR managers only, by access rights)."""
        slip = request.env["algharb.payslip"].browse(slip_id).exists()
        if not slip:
            raise request.not_found()
        slip.check_access("read")
        pdf, _type = request.env["ir.actions.report"]._render_qweb_pdf("algharb_payroll_ma.action_report_payslip", slip.ids)
        filename = f"{slip.name or 'payslip'}.pdf".replace("/", "-")
        return request.make_response(pdf, headers=[
            ("Content-Type", "application/pdf"),
            ("Content-Length", str(len(pdf))),
            ("Content-Disposition", http.content_disposition(filename)),
        ])


class AlgharbDeclarationFiles(http.Controller):
    MODELS = {"cnss": "algharb.cnss.declaration", "ir": "algharb.ir.declaration"}

    @http.route("/algharb/declaration/<string:kind>/<int:decl_id>/file", type="http", auth="bearer", methods=["GET"])
    def declaration_file(self, kind, decl_id):
        """Damancom DS file or SIMPL-IR XML, with the caller's own access rights (HR managers)."""
        model = self.MODELS.get(kind)
        if not model:
            raise request.not_found()
        decl = request.env[model].search([("id", "=", decl_id)], limit=1)
        if not decl or not decl.declaration_file:
            raise request.not_found()
        data = base64.b64decode(decl.declaration_file)
        kind_type = "text/plain; charset=iso-8859-1" if kind == "cnss" else "application/xml"
        return request.make_response(data, headers=[
            ("Content-Type", kind_type),
            ("Content-Disposition", http.content_disposition(decl.declaration_filename or f"{kind}.txt")),
        ])
