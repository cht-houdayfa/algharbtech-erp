-- PDFs: wkhtmltopdf fetches each report's styles and images over HTTP while the worker that asked for the
-- PDF waits. Through the public address they come back to the same workers: as many PDFs at once as there are
-- workers and nobody is left to answer, so the whole site freezes. "report.url" (a standard Odoo setting)
-- sends them to Odoo's separate gevent process instead (gevent_port in odoo.conf.template).
-- Applied by deploy.sh before Odoo starts; checked by test_parallel_pdf.sh.
INSERT INTO ir_config_parameter (key, value, create_uid, write_uid, create_date, write_date)
VALUES ('report.url', 'http://localhost:8072', 1, 1, now() AT TIME ZONE 'UTC', now() AT TIME ZONE 'UTC')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, write_date = EXCLUDED.write_date
WHERE ir_config_parameter.value IS DISTINCT FROM EXCLUDED.value;
