from odoo import http
from odoo.http import request


class AlgharbSalePdf(http.Controller):
    @http.route("/algharb/sale/<int:order_id>/pdf", type="http", auth="bearer", methods=["GET"], readonly=False)
    def sale_pdf(self, order_id):
        """Quotation or order PDF for the web frontend (bearer key, rendered as that user)."""
        order = request.env["sale.order"].browse(order_id).exists()
        if not order:
            raise request.not_found()
        order.check_access("read")
        pdf, _type = request.env["ir.actions.report"]._render_qweb_pdf("sale.action_report_saleorder", order.ids)
        filename = f"{order.name}.pdf".replace("/", "_")
        return request.make_response(pdf, headers=[
            ("Content-Type", "application/pdf"),
            ("Content-Length", str(len(pdf))),
            ("Content-Disposition", http.content_disposition(filename)),
        ])
