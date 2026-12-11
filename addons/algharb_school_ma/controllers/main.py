from odoo import http
from odoo.exceptions import UserError
from odoo.http import request

LANGS = {"ar": "ar_001", "fr": "fr_FR", "en": "en_US"}


def _pdf(report, ids, filename, lang, data=None):
    pdf, _type = request.env["ir.actions.report"].with_context(lang=lang)._render_qweb_pdf(
        report, ids, data={**(data or {}), "lang": lang})
    return request.make_response(pdf, headers=[
        ("Content-Type", "application/pdf"),
        ("Content-Length", str(len(pdf))),
        ("Content-Disposition", http.content_disposition(filename.replace("/", "_"))),
    ])


def _lang(fallback):
    """The ?lang= of the frontend (ar, fr, en), else the family's own language."""
    return LANGS.get(request.params.get("lang")) or fallback or request.env.lang


def _school_user():
    if not request.env.user.has_group("algharb_school_ma.group_school_user"):
        raise request.not_found()


class AlgharbSchoolDocuments(http.Controller):
    """School PDFs for the web frontend (bearer API key, rendered as that user)."""

    @http.route("/algharb/school/receipt/<int:payment_id>/pdf", type="http", auth="bearer", methods=["GET"], readonly=False)
    def receipt_pdf(self, payment_id, **kw):
        _school_user()
        payment = request.env["account.payment"].browse(payment_id).exists()
        if not payment or payment.payment_type != "inbound" or payment.company_id not in request.env.companies:
            raise request.not_found()
        payment.check_access("read")
        return _pdf("algharb_school_ma.action_report_school_receipt", payment.ids, f"{payment.name or 'receipt'}.pdf",
                    _lang(payment.partner_id.lang))

    @http.route("/algharb/school/report-card/<int:student_id>/<string:term>/pdf", type="http", auth="bearer", methods=["GET"], readonly=False)
    def report_card_pdf(self, student_id, term, **kw):
        _school_user()
        student = request.env["algharb.student"].browse(student_id).exists()
        if not student or term not in ("1", "2") or not student.class_id:
            raise request.not_found()
        student.check_access("read")
        return _pdf("algharb_school_ma.action_report_card", student.ids, f"{student.name} - T{term}.pdf",
                    _lang(student.guardian_id.lang), {"term": term})

    @http.route("/algharb/school/statement/<int:partner_id>/pdf", type="http", auth="bearer", methods=["GET"], readonly=False)
    def statement_pdf(self, partner_id, **kw):
        _school_user()
        partner = request.env["res.partner"].browse(partner_id).exists()
        if not partner or not request.env["algharb.student"].search_count([("guardian_id", "=", partner.id)]):
            raise request.not_found()
        return _pdf("algharb_school_ma.action_report_family_statement", partner.ids, f"{partner.name}.pdf",
                    _lang(partner.lang))

    @http.route("/algharb/school/certificate/<int:student_id>/pdf", type="http", auth="bearer", methods=["GET"], readonly=False)
    def certificate_pdf(self, student_id, **kw):
        _school_user()
        student = request.env["algharb.student"].browse(student_id).exists()
        if not student or not student.class_id:
            raise request.not_found()
        student.check_access("read")
        return _pdf("algharb_school_ma.action_report_school_certificate", student.ids,
                    f"{student.name} - certificate.pdf", _lang(student.guardian_id.lang))


class AlgharbSchoolAdmission(http.Controller):
    """The school's public admission form (frontend pages /admission): no login, rate limited by the frontend."""

    @http.route("/algharb/school/admission/info", type="jsonrpc", auth="public", methods=["POST"])
    def admission_info(self, lang=None, **kw):
        env = request.env(context=dict(request.env.context, lang=LANGS.get(lang) or request.env.lang))
        return env["algharb.school.application"].sudo()._algharb_public_info()

    @http.route("/algharb/school/admission/apply", type="jsonrpc", auth="public", methods=["POST"])
    def admission_apply(self, vals=None, link_base="", lang=None, **kw):
        if not isinstance(vals, dict) or vals.get("website"):  # honeypot field filled: a robot
            return {"ok": False, "error": "invalid"}
        env = request.env(context=dict(request.env.context, lang=LANGS.get(lang) or request.env.lang))
        try:
            result = env["algharb.school.application"].sudo()._algharb_public_apply(vals, link_base, lang or "fr")
        except UserError as e:
            return {"ok": False, "error": "form", "message": str(e.args[0] if e.args else e)}
        return {"ok": True, **result}

    @http.route("/algharb/school/admission/status", type="jsonrpc", auth="public", methods=["POST"])
    def admission_status(self, ref=None, token=None, lang=None, **kw):
        env = request.env(context=dict(request.env.context, lang=LANGS.get(lang) or request.env.lang))
        status = env["algharb.school.application"].sudo()._algharb_public_status(ref, token)
        return {"ok": True, **status} if status else {"ok": False, "error": "invalid"}


class AlgharbSchoolBusCrew(http.Controller):
    """The phone page of a bus's driver or attendant (frontend /bus/<token>): no login, the bus's secret link is the
    key. The phone sends the bus's position during a trip and ticks the pupils who board."""

    def _call(self, method, lang, *args):
        env = request.env(context=dict(request.env.context, lang=LANGS.get(lang) or request.env.lang))
        try:
            return {"ok": True, "result": getattr(env["algharb.school.run"].sudo(), method)(*args)}
        except UserError as e:
            return {"ok": False, "error": "refused", "message": str(e.args[0] if e.args else e)}

    @http.route("/algharb/school/bus/info", type="jsonrpc", auth="public", methods=["POST"])
    def bus_info(self, token=None, lang=None, **kw):
        info = self._call("_algharb_crew_info", lang, token)
        return info if info.get("result") else {"ok": False, "error": "invalid"}

    @http.route("/algharb/school/bus/start", type="jsonrpc", auth="public", methods=["POST"])
    def bus_start(self, token=None, trip_id=None, lang=None, **kw):
        return self._call("_algharb_crew_start", lang, token, trip_id)

    @http.route("/algharb/school/bus/ping", type="jsonrpc", auth="public", methods=["POST"])
    def bus_ping(self, token=None, run_id=None, lat=None, lon=None, accuracy=None, speed=None, lang=None, **kw):
        return self._call("_algharb_crew_ping", lang, token, run_id, lat, lon, accuracy, speed)

    @http.route("/algharb/school/bus/mark", type="jsonrpc", auth="public", methods=["POST"])
    def bus_mark(self, token=None, run_id=None, student_id=None, mark=None, lang=None, **kw):
        return self._call("_algharb_crew_mark", lang, token, run_id, student_id, mark)

    @http.route("/algharb/school/bus/stop_here", type="jsonrpc", auth="public", methods=["POST"])
    def bus_stop_here(self, token=None, run_id=None, stop_id=None, lat=None, lon=None, accuracy=None, lang=None, **kw):
        return self._call("_algharb_crew_stop_here", lang, token, run_id, stop_id, lat, lon, accuracy)

    @http.route("/algharb/school/bus/positions", type="jsonrpc", auth="public", methods=["POST"])
    def bus_positions(self, token=None, run_id=None, points=None, lang=None, **kw):
        return self._call("_algharb_crew_positions", lang, token, run_id, points)

    @http.route("/algharb/school/bus/pair", type="jsonrpc", auth="public", methods=["POST"])
    def bus_pair(self, code=None, name=None, platform=None, lang=None, **kw):
        return self._call("_algharb_crew_pair", lang, code, name, platform)

    @http.route("/algharb/school/bus/finish", type="jsonrpc", auth="public", methods=["POST"])
    def bus_finish(self, token=None, run_id=None, lang=None, **kw):
        return self._call("_algharb_crew_finish", lang, token, run_id)
