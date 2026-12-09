from odoo import http
from odoo.http import request

# Delivery slip for deliveries; Odoo's picking operations sheet for receipts.
REPORTS = {"outgoing": "stock.action_report_delivery", "incoming": "stock.action_report_picking"}


class AlgharbPickingPdf(http.Controller):
    @http.route("/algharb/picking/<int:picking_id>/pdf", type="http", auth="bearer", methods=["GET"], readonly=False)
    def picking_pdf(self, picking_id):
        """Delivery slip (bon de livraison) or receipt sheet for the web frontend (bearer key, as that user)."""
        picking = request.env["stock.picking"].browse(picking_id).exists()
        if not picking or picking.picking_type_code not in REPORTS:
            raise request.not_found()
        picking.check_access("read")
        pdf, _type = request.env["ir.actions.report"]._render_qweb_pdf(REPORTS[picking.picking_type_code], picking.ids)
        filename = f"{picking.name}.pdf".replace("/", "_")
        return request.make_response(pdf, headers=[
            ("Content-Type", "application/pdf"),
            ("Content-Length", str(len(pdf))),
            ("Content-Disposition", http.content_disposition(filename)),
        ])
