from . import test_ma_words

if __name__.startswith("odoo.addons."):
    from . import test_partner
    from . import test_invoice
    from . import test_invoice_pdf
    from . import test_product_search
    from . import test_credit_note
