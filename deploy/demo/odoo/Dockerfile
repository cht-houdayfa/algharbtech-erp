# The official Odoo 19 image, unchanged, plus Arabic fonts for PDF reports (wkhtmltopdf).
FROM odoo:19
USER root
RUN apt-get update \
 && apt-get install -y --no-install-recommends fonts-noto-core \
 && rm -rf /var/lib/apt/lists/*
USER odoo
