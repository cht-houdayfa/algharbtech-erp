def _disable_lead_enrichment(env):
    """Once, at install: no automatic enrichment until the company asks for it in the settings."""
    env["ir.config_parameter"].sudo().set_param("crm.iap.lead.enrich.setting", "manual")
    cron = env.ref("crm_iap_enrich.ir_cron_lead_enrichment", raise_if_not_found=False)
    if cron:
        cron.sudo().active = False
