from odoo import http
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
