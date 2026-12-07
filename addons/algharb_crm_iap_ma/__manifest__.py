{
    "name": "Algharb - CRM without automatic lead enrichment",
    "version": "19.0.0.1.0",
    "summary": "Turns off Odoo's automatic lead enrichment (emails sent to an outside paid service) by default",
    "description": """
Odoo's lead enrichment sends the email of every new opportunity to Odoo's paid enrichment service.
Customer data must not leave the server without the company's choice (law 09-08), so this module
switches enrichment to manual when it is installed. A company that wants it can turn it back on in
the CRM settings; updating the module does not switch it off again.
""",
    "category": "Sales/CRM",
    "author": "algharbtech.ma",
    "license": "OPL-1",
    "depends": ["algharb_crm_ma", "crm_iap_enrich"],
    "auto_install": True,
    "post_init_hook": "_disable_lead_enrichment",
    "installable": True,
}
