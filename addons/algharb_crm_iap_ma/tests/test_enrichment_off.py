from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestEnrichmentOff(TransactionCase):
    def test_enrichment_is_manual(self):
        self.assertEqual(self.env["ir.config_parameter"].sudo().get_param("crm.iap.lead.enrich.setting"), "manual")
        cron = self.env.ref("crm_iap_enrich.ir_cron_lead_enrichment").sudo()
        self.assertFalse(cron.active)
        self.assertEqual(self.env["res.config.settings"].create({}).lead_enrich_auto, "manual")
