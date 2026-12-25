from odoo import http
from odoo.http import request

from odoo.addons.algharb_school_ma.controllers.main import _lang, _pdf


class AlgharbSchoolHoursPdf(http.Controller):

    @http.route("/algharb/school/hours/<int:statement_id>/pdf", type="http", auth="bearer", methods=["GET"], readonly=False)
    def teacher_fees_pdf(self, statement_id, lang=None, **kw):
        if not request.env.user.has_group("algharb_school_ma.group_school_manager"):
            raise request.not_found()
        statement = request.env["algharb.school.hours"].browse(statement_id).exists()
        if not statement or statement.state != "approved" or statement.mode != "fees":
            raise request.not_found()
        statement.check_access("read")
        return _pdf("algharb_school_hr_ma.action_report_teacher_fees", statement.ids,
                    f"{statement.teacher_id.name} - {statement.month:%Y-%m}.pdf", _lang(lang or request.env.lang))
