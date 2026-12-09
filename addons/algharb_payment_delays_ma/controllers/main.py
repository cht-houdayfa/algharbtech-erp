import csv
import io

from odoo import http
from odoo.http import request


class AlgharbPaymentDelays(http.Controller):
    def _declaration(self, decl_id, lang):
        env = request.env
        if lang and env["res.lang"]._lang_get(lang):
            env = env(context=dict(env.context, lang=lang))
        decl = env["algharb.payment.delay"].search([("id", "=", decl_id)], limit=1)
        return decl if decl and decl.state != "draft" else None

    @http.route("/algharb/payment-delays/<int:decl_id>/pdf", type="http", auth="bearer", methods=["GET"])
    def pdf(self, decl_id, lang=None):
        """The declaration as PDF, with the caller's own access rights, in the screen's language."""
        decl = self._declaration(decl_id, lang)
        if not decl:
            return request.not_found()
        pdf, _type = decl.env["ir.actions.report"]._render_qweb_pdf("algharb_payment_delays_ma.action_report_payment_delay", decl.ids)
        return request.make_response(pdf, headers=[
            ("Content-Type", "application/pdf"),
            ("Content-Length", str(len(pdf))),
            ("Content-Disposition", http.content_disposition(f"delais-paiement-T{decl.quarter}-{decl.year}.pdf")),
        ])

    @http.route("/algharb/payment-delays/<int:decl_id>/csv", type="http", auth="bearer", methods=["GET"])
    def csv(self, decl_id, lang=None):
        """The declaration's bills as CSV (semicolon, UTF-8 with BOM for spreadsheets), to copy into the DGI form."""
        decl = self._declaration(decl_id, lang)
        if not decl:
            return request.not_found()
        Line = decl.env["algharb.payment.delay.line"]
        names = ["partner_id", "partner_ice", "partner_if", "reference", "invoice_date", "due_date", "amount_total",
                 "paid_in_term", "paid_late", "unpaid", "months_late", "fine_total", "fine_previous", "fine", "disputed"]
        out = io.StringIO()
        writer = csv.writer(out, delimiter=";")
        writer.writerow([Line._fields[n]._description_string(decl.env) for n in names])
        for line in decl.line_ids:
            writer.writerow([
                line.partner_id.display_name or "", line.partner_ice or "", line.partner_if or "", line.reference or "",
                line.invoice_date or "", line.due_date or "", *(f"{line[n]:.2f}" for n in names[6:10]), line.months_late,
                *(f"{line[n]:.2f}" for n in names[11:14]), "1" if line.disputed else "0",
            ])
        data = ("﻿" + out.getvalue()).encode()
        return request.make_response(data, headers=[
            ("Content-Type", "text/csv; charset=utf-8"),
            ("Content-Disposition", http.content_disposition(f"delais-paiement-T{decl.quarter}-{decl.year}.csv")),
        ])
