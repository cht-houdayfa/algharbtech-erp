import base64

from odoo import http
from odoo.http import request


class AlgharbVatEdi(http.Controller):
    @http.route("/algharb/vat/<int:return_id>/edi", type="http", auth="bearer", methods=["GET"])
    def edi(self, return_id):
        """The SIMPL-TVA deductions statement (zip), with the caller's own access rights."""
        ret = request.env["algharb.vat.return"].search([("id", "=", return_id)], limit=1)
        if not ret or not ret.edi_file:
            return request.not_found()
        data = base64.b64decode(ret.edi_file)
        return request.make_response(data, headers=[
            ("Content-Type", "application/zip"),
            ("Content-Disposition", http.content_disposition(ret.edi_filename or "releve.zip")),
        ])
