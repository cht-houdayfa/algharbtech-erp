from odoo import http
from odoo.http import request


class AlgharbCmi(http.Controller):
    @http.route("/algharb/cmi/callback", type="http", auth="public", methods=["POST"], csrf=False, save_session=False)
    def callback(self, **post):
        """CMI's server-to-server result of a card payment (signed with the store key)."""
        answer = request.env["algharb.cmi.transaction"].sudo()._handle_callback(post)
        return request.make_response(answer, headers=[("Content-Type", "text/plain; charset=utf-8")])
