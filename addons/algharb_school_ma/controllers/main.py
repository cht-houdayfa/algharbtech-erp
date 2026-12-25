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

    @http.route("/algharb/school/council/<int:class_id>/<string:term>/pdf", type="http", auth="bearer", methods=["GET"], readonly=False)
    def council_pdf(self, class_id, term, **kw):
        _school_user()
        cls = request.env["algharb.school.class"].browse(class_id).exists()
        if not cls or term not in ("1", "2") or cls.company_id not in request.env.companies:
            raise request.not_found()
        cls.check_access("read")
        return _pdf("algharb_school_ma.action_report_school_council", cls.ids, f"{cls.name} - T{term}.pdf",
                    _lang(request.env.lang), {"term": term})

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


    @http.route("/algharb/school/contract/<int:contract_id>/pdf", type="http", auth="bearer", methods=["GET"], readonly=False)
    def contract_pdf(self, contract_id, **kw):
        _school_user()
        contract = request.env["algharb.school.contract"].browse(contract_id).exists()
        if not contract:
            raise request.not_found()
        contract.check_access("read")
        return _pdf("algharb_school_ma.action_report_school_contract", contract.ids,
                    f"{contract.student_id.name} - {contract.year_id.name}.pdf", contract.lang or request.env.lang)


    @http.route("/algharb/school/cheque-deposit/<int:deposit_id>/pdf", type="http", auth="bearer", methods=["GET"],
                readonly=False)
    def cheque_deposit_pdf(self, deposit_id, **kw):
        _school_user()
        deposit = request.env["algharb.school.cheque.deposit"].browse(deposit_id).exists()
        if not deposit:
            raise request.not_found()
        deposit.check_access("read")
        return _pdf("algharb_school_ma.action_report_school_cheque_deposit", deposit.ids,
                    f"{deposit.name.replace('/', '-')}.pdf", _lang(request.env.lang))


    @http.route("/algharb/school/cash-closing/<int:closing_id>/pdf", type="http", auth="bearer", methods=["GET"],
                readonly=False)
    def cash_closing_pdf(self, closing_id, **kw):
        _school_user()
        closing = request.env["algharb.school.cash.closing"].browse(closing_id).exists()
        if not closing or closing.state != "closed":
            raise request.not_found()
        closing.check_access("read")
        return _pdf("algharb_school_ma.action_report_school_cash_closing", closing.ids, f"caisse-{closing.date}.pdf",
                    _lang(request.env.lang))


    @http.route("/algharb/school/leaving/<int:certificate_id>/pdf", type="http", auth="bearer", methods=["GET"],
                readonly=False)
    def leaving_pdf(self, certificate_id, **kw):
        _school_user()
        certificate = request.env["algharb.school.leaving"].browse(certificate_id).exists()
        if not certificate:
            raise request.not_found()
        certificate.check_access("read")
        return _pdf("algharb_school_ma.action_report_school_leaving", certificate.ids,
                    f"{certificate.pupil_name} - {certificate.name}.pdf",
                    _lang(certificate.student_id.guardian_id.lang))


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
