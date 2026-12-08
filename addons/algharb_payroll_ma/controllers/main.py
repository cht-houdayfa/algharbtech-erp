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
