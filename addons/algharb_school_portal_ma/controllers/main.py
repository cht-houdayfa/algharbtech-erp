from odoo import http
from odoo.http import request

from odoo.addons.algharb_settings_ma.controllers.main import AlgharbInvite

LANGS = {"ar": "ar_001", "fr": "fr_FR", "en": "en_US"}


def _pdf(report, records, filename, lang, data=None):
    pdf, _type = request.env["ir.actions.report"].sudo().with_context(lang=lang, algharb_doc_lang=lang)._render_qweb_pdf(
        report, records.ids, data={**(data or {}), "lang": lang})
    return request.make_response(pdf, headers=[
        ("Content-Type", "application/pdf"),
        ("Content-Length", str(len(pdf))),
        ("Content-Disposition", http.content_disposition(filename.replace("/", "_"))),
    ])


def _parent():
    """The signed-in guardian and their children (as for the parents' API), or 404."""
    try:
        return request.env["algharb.school.parent"]._algharb_parent()
    except Exception:  # noqa: BLE001 - any refusal is a plain "not found" for a document link
        raise request.not_found()


def _lang(fallback):
    return LANGS.get(request.params.get("lang")) or fallback or request.env.lang


class AlgharbParentInvite(AlgharbInvite):
    def _partner(self, token):
        """Staff invitations, and the guardians invited to the parents' area (portal users)."""
        partner = super()._partner(token)
        if partner:
            return partner
        try:
            partner = request.env["res.partner"].sudo()._get_partner_from_token(str(token or ""))
        except (ValueError, TypeError):
            return None
        if not partner or not partner.user_ids.filtered(lambda u: u.active and u.share and u._is_portal()):
            return None
        if not request.env["algharb.student"].sudo().search_count(
                [("guardian_id", "in", [partner.id, partner.algharb_family_id.id or partner.id])]):
            return None
        return partner


class AlgharbSchoolParentDocuments(http.Controller):
    """The parents' documents (bearer key of the guardian's portal user), rendered in sudo once ownership is checked."""

    @http.route("/algharb/school/parent/report-card/<int:student_id>/<string:term>/pdf", type="http", auth="bearer",
                methods=["GET"], readonly=False)
    def report_card(self, student_id, term, **kw):
        guardian, children, _company = _parent()
        child = children.filtered(lambda s: s.id == student_id)
        if not child or term not in ("1", "2") or not child.class_id \
                or not request.env["algharb.student"].sudo()._algharb_published(child.class_id, term):
            raise request.not_found()
        return _pdf("algharb_school_ma.action_report_card", child, f"{child.name} - T{term}.pdf",
                    _lang(guardian.lang), {"term": term})

    @http.route("/algharb/school/parent/statement/pdf", type="http", auth="bearer", methods=["GET"], readonly=False)
    def statement(self, **kw):
        guardian, _children, company = _parent()
        return _pdf("algharb_school_ma.action_report_family_statement", guardian.with_company(company),
                    f"{guardian.name}.pdf", _lang(guardian.lang))

    @http.route("/algharb/school/parent/receipt/<int:payment_id>/pdf", type="http", auth="bearer", methods=["GET"],
                readonly=False)
    def receipt(self, payment_id, **kw):
        guardian, _children, company = _parent()
        payment = request.env["account.payment"].sudo().browse(payment_id).exists()
        if not payment or payment.partner_id != guardian or payment.company_id != company \
                or payment.payment_type != "inbound" or payment.state in ("draft", "canceled"):
            raise request.not_found()
        return _pdf("algharb_school_ma.action_report_school_receipt", payment, f"{payment.name or 'receipt'}.pdf",
                    _lang(guardian.lang))

    @http.route("/algharb/school/parent/credit-note/<int:move_id>/pdf", type="http", auth="bearer", methods=["GET"],
                readonly=False)
    def credit_note(self, move_id, **kw):
        guardian, _children, company = _parent()
        note = request.env["account.move"].sudo().browse(move_id).exists()
        if not note or note.partner_id != guardian or note.company_id != company or note.move_type != "out_refund" \
                or note.state != "posted":
            raise request.not_found()
        return _pdf("account.account_invoices", note, f"{note.name}.pdf", _lang(guardian.lang))

    @http.route("/algharb/school/parent/contract/<int:contract_id>/pdf", type="http", auth="bearer", methods=["GET"],
                readonly=False)
    def contract(self, contract_id, **kw):
        _guardian, children, _company = _parent()
        contract = request.env["algharb.school.contract"].sudo().browse(contract_id).exists()
        if not contract or contract.student_id not in children or contract.state == "cancelled":
            raise request.not_found()
        return _pdf("algharb_school_ma.action_report_school_contract", contract,
                    f"{contract.student_id.name} - {contract.year_id.name}.pdf", contract.lang or request.env.lang)


class AlgharbSchoolCmi(http.Controller):
    @http.route("/algharb/school/cmi/callback", type="http", auth="public", methods=["POST"], csrf=False,
                save_session=False)
    def callback(self, **post):
        """CMI's server-to-server result of a school fee card payment (signed with the school's store key)."""
        answer = request.env["algharb.school.card.payment"].sudo()._handle_callback(post)
        return request.make_response(answer, headers=[("Content-Type", "text/plain; charset=utf-8")])
