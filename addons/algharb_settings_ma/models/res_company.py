import base64
import re

from odoo import api, models
from odoo.exceptions import AccessError, UserError

# Company fields the settings screen edits (when the module that defines them is installed).
COMPANY_FIELDS = (
    "name", "ma_legal_form", "ma_capital", "street", "street2", "city", "zip", "phone", "email", "website",
    "ma_vat_regime", "ma_vat_periodicity", "ma_dgi_commune_code",
    "ma_representative_last_name", "ma_representative_first_name", "ma_representative_cin",
)
# Moroccan identifiers, kept on the company's partner (algharb_l10n_ma) where invoices read them.
PARTNER_FIELDS = ("ma_ice", "ma_if", "ma_rc", "ma_tp", "ma_cnss")
DIGITS = {"ma_ice": 15}
DIGITS_ONLY = ("ma_ice", "ma_if", "ma_cnss")
MAX_LOGO_BYTES = 1024 * 1024


def _logo_kind(data):
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    return None


class ResCompany(models.Model):
    _inherit = "res.company"

    def _algharb_settings_fields(self):
        return [f for f in COMPANY_FIELDS if f in self._fields]

    def _algharb_check_admin(self):
        if not self.env.user.has_group("base.group_system"):
            raise AccessError(self.env._("Only the company's administrators can change its settings."))

    @api.model
    def algharb_settings(self):
        """The current company's profile, for every user (the header shows it); editable by administrators."""
        company = self.env.company.sudo()
        values = {name: company[name] or ("" if company._fields[name].type != "monetary" else 0)
                  for name in self._algharb_settings_fields()}
        values.update({name: company.partner_id[name] or "" for name in PARTNER_FIELDS})
        selections = {}
        for name in ("ma_vat_regime", "ma_vat_periodicity"):
            if name in company._fields:
                selections[name] = [key for key, _label in company._fields[name]._description_selection(self.env)]
        return {
            "values": values,
            "fields": self._algharb_settings_fields() + list(PARTNER_FIELDS),
            "selections": selections,
            "has_logo": bool(company.logo),
            "logo_version": company.write_date and str(int(company.write_date.timestamp())) or "0",
            "currency": company.currency_id.name,
            "can_edit": self.env.user.has_group("base.group_system"),
        }

    @api.model
    def algharb_save_settings(self, values):
        """Writes the profile. Unknown keys are ignored; identifiers are checked before anything is written."""
        self._algharb_check_admin()
        company = self.env.company.sudo()
        company_vals, partner_vals = {}, {}
        for name in self._algharb_settings_fields():
            if name in values:
                value = values[name]
                if company._fields[name].type == "monetary":
                    value = float(value or 0)
                    if value < 0:
                        raise UserError(self.env._("The share capital cannot be negative."))
                elif isinstance(value, str):
                    value = value.strip() or False
                company_vals[name] = value
        if "name" in company_vals and not company_vals["name"]:
            raise UserError(self.env._("Enter the company name."))
        for name in PARTNER_FIELDS:
            if name in values:
                value = re.sub(r"\s", "", str(values[name] or "")) or False
                digits = DIGITS.get(name)
                label = company.partner_id._fields[name].string
                if value and digits and not (value.isdigit() and len(value) == digits):
                    raise UserError(self.env._("%(field)s must have exactly %(digits)s digits.", field=label, digits=digits))
                if value and name in DIGITS_ONLY and not value.isdigit():
                    raise UserError(self.env._("%(field)s must contain digits only.", field=label))
                partner_vals[name] = value
        if company_vals:
            company.write(company_vals)
        if partner_vals:
            company.partner_id.write(partner_vals)
        return self.algharb_settings()

    @api.model
    def algharb_set_logo(self, data=None):
        """data: the image as base64 (PNG or JPEG, 1 MB at most); empty removes the logo."""
        self._algharb_check_admin()
        company = self.env.company.sudo()
        if not data:
            company.logo = False
            return {"has_logo": False}
        try:
            raw = base64.b64decode(data, validate=True)
        except ValueError:
            raise UserError(self.env._("The logo could not be read.")) from None
        if len(raw) > MAX_LOGO_BYTES:
            raise UserError(self.env._("The logo must be 1 MB at most."))
        if not _logo_kind(raw):
            raise UserError(self.env._("The logo must be a PNG or JPEG image."))
        company.logo = base64.b64encode(raw)
        return {"has_logo": True}

    @api.model
    def algharb_logo(self):
        company = self.env.company.sudo()
        if not company.logo:
            return False
        raw = base64.b64decode(company.logo)
        return {"data": company.logo.decode() if isinstance(company.logo, bytes) else company.logo,
                "type": _logo_kind(raw) or "png"}
