from odoo.exceptions import UserError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestPipeline(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.Lead = cls.env["crm.lead"]
        cls.stages = cls.env["crm.stage"].search([])
        cls.open_stages = cls.stages.filtered(lambda s: not s.is_won)

    def _create(self, **kw):
        values = {"name": "ERP Souk Pro", "company": "Souk Pro SARL", "contact": "Karim Alaoui",
                  "email": "karim@soukpro.ma", "revenue": 60000, "deadline": "2026-12-31"}
        values.update(kw)
        return self.Lead.browse(self.Lead.algharb_create_opportunity(**values))

    def test_create_and_board(self):
        lead = self._create()
        self.assertEqual(lead.type, "opportunity")
        self.assertEqual(lead.partner_name, "Souk Pro SARL")
        self.assertEqual(str(lead.date_deadline), "2026-12-31")
        board = self.Lead.algharb_pipeline()
        column = next(c for c in board if c["id"] == lead.stage_id.id)
        card = next(c for c in column["cards"] if c["id"] == lead.id)
        self.assertEqual(card["company"], "Souk Pro SARL")
        self.assertGreaterEqual(column["revenue"], 60000)
        self.assertEqual([c["id"] for c in board], self.stages.ids)
        found = self.Lead.algharb_pipeline(query="Souk Pro")
        self.assertIn(lead.id, [c["id"] for col in found for c in col["cards"]])
        self.assertNotIn(lead.id, [c["id"] for col in self.Lead.algharb_pipeline(query="zzz-none") for c in col["cards"]])
        with self.assertRaises(UserError):
            self.Lead.algharb_create_opportunity(name="  ")

    def test_existing_company_is_linked(self):
        partner = self.env["res.partner"].create({"name": "Oasis Agro SA", "is_company": True})
        lead = self._create(company="oasis agro sa")
        self.assertEqual(lead.partner_id, partner)

    def test_stages_won_lost_reopen(self):
        lead = self._create()
        lead.algharb_set_stage(self.open_stages[-1].id)
        self.assertEqual(lead.stage_id, self.open_stages[-1])
        lead.algharb_mark_won()
        self.assertEqual(lead.won_status, "won")
        lead.algharb_reopen()
        self.assertEqual(lead.won_status, "pending")
        reason = self.env["crm.lost.reason"].create({"name": "Too expensive"})
        lead.algharb_mark_lost(reason.id, "Chose a cheaper offer")
        self.assertFalse(lead.active)
        detail = lead.algharb_detail()
        self.assertEqual(detail["status"], "lost")
        self.assertEqual(detail["lostReason"], "Too expensive")
        lead.algharb_reopen()
        self.assertTrue(lead.active)
        self.assertEqual(lead.won_status, "pending")

    def test_quotation_link(self):
        lead = self._create()
        customer = self.env["res.partner"].create({"name": "Souk Pro SARL", "is_company": True})
        order = self.env["sale.order"].create({"partner_id": customer.id})
        lead.algharb_link_quotation(order.id)
        self.assertEqual(order.opportunity_id, lead)
        self.assertEqual(lead.partner_id, customer)
        detail = lead.algharb_detail()
        self.assertEqual([q["id"] for q in detail["quotations"]], [order.id])
