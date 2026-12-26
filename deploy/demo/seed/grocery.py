# Demo data of the grocery edition (DEMO_EDITION=grocery). Run once, by deploy.sh, in "odoo shell" on a fresh
# database with the grocery's modules:  DEMO_PASSWORD=... odoo shell -d demo < seed/grocery.py
# Everything here is made up (people, phone numbers, prices, legal identifiers): the repository is public.
# Every account gets DEMO_PASSWORD. Each part runs in its own savepoint: one that fails is reported and
# skipped. Business data goes through the methods the screens call.
import os
import traceback
from contextlib import contextmanager
from datetime import timedelta

from odoo import fields

PASSWORD = os.environ.get("DEMO_PASSWORD") or ""
if len(PASSWORD) < 8:
    raise SystemExit("DEMO_PASSWORD must have at least 8 characters.")
SHOP = os.environ.get("DEMO_BRAND") or "Epicerie Démo"
LINK = "https://" + (os.environ.get("DEMO_DOMAIN") or "erp.algharbtech.ma")
NOW = fields.Datetime.now()
TODAY = fields.Date.today()
REPORT = []


@contextmanager
def step(name):
    try:
        with env.cr.savepoint():
            yield
        env.cr.commit()
        REPORT.append(("ok", name, ""))
        print(f"[demo] ok   {name}")
    except Exception as exc:  # noqa: BLE001 - one broken part must not stop the demo
        env.invalidate_all()
        REPORT.append(("FAIL", name, f"{type(exc).__name__}: {exc}"))
        print(f"[demo] FAIL {name}: {exc}")
        traceback.print_exc()


company = env.company
MA = env.ref("base.ma")

with step("company"):
    for code in ("ar_001", "fr_FR"):
        env["res.lang"]._activate_lang(code)
    company.write({"name": SHOP, "country_id": MA.id, "phone": "0500 00 00 00", "email": "contact@demo.algharbtech.ma"})
    company.partner_id.write({"ma_ice": "009999999000099", "ma_if": "99999999", "ma_rc": "99999"})
    env["stock.warehouse"].search([("company_id", "=", company.id)], limit=1).name = SHOP


def user(login, name, roles):
    Users = env["res.users"]
    # The same roles as the Settings screen gives.
    uid = Users.algharb_invite_user(name, login, roles, lang="ar", link_base=LINK)["id"]
    u = Users.browse(uid)
    u.write({"password": PASSWORD, "tz": "Africa/Casablanca"})
    return u


with step("users"):
    admin = env.ref("base.user_admin")
    admin.write({"lang": "fr_FR", "name": "Administrateur", "email": "admin@demo.algharbtech.ma", "tz": "Africa/Casablanca"})
    admin.password = PASSWORD
    user("patron@demo.algharbtech.ma", "صاحب المحل", ["admin", "purchase"])
    user("caisse@demo.algharbtech.ma", "أمين الصندوق", ["cashier"])

owner = env["res.users"].search([("login", "=", "patron@demo.algharbtech.ma")])
env = env(user=owner.id, context={**env.context, "lang": "fr_FR", "tz": "Africa/Casablanca"})
Product, Partner = env["product.product"], env["res.partner"]

# (French, Arabic) categories, then articles: French name, Arabic name, price, cost, stock, minimum, by the kilo.
SHELVES = [
    (("Épicerie", "مواد غذائية"), [
        ("Sucre en morceaux 1 kg", "سكر قطع 1 كلغ", 8, 6.5, 60, 20), ("Pain de sucre 2 kg", "قالب سكر 2 كلغ", 14, 12, 35, 10),
        ("Thé vert 200 g", "شاي أخضر 200 غ", 15, 11, 48, 12), ("Huile de table 1 L", "زيت المائدة 1 لتر", 18, 16, 40, 15),
        ("Huile de table 5 L", "زيت المائدة 5 لتر", 88, 80, 6, 8), ("Farine 5 kg", "دقيق 5 كلغ", 32, 27, 18, 6),
        ("Couscous 1 kg", "كسكس 1 كلغ", 13, 10, 24, 8), ("Pâtes 500 g", "معجنات 500 غ", 6, 4.3, 55, 20),
        ("Concentré de tomate 400 g", "معجون الطماطم 400 غ", 9, 6.8, 30, 10), ("Thon à l'huile 80 g", "تونة بالزيت 80 غ", 7, 5.2, 3, 24)]),
    (("Crèmerie", "حليب ومشتقاته"), [
        ("Yaourt nature", "ياغورت طبيعي", 2.5, 1.9, 40, 24), ("Fromage portions x8", "جبن مثلثات 8 قطع", 11, 8.5, 22, 10),
        ("Beurre 200 g", "زبدة 200 غ", 22, 18, 12, 6), ("Œufs (plateau de 30)", "بيض (30 حبة)", 42, 36, 9, 5)]),
    (("Boissons", "مشروبات"), [
        ("Eau minérale 1,5 L", "ماء معدني 1.5 لتر", 6, 4.2, 72, 24), ("Eau minérale 5 L", "ماء معدني 5 لتر", 13, 10, 20, 10),
        ("Limonade 1 L", "مشروب غازي 1 لتر", 9, 6.8, 36, 12), ("Jus d'orange 1 L", "عصير برتقال 1 لتر", 14, 10.5, 0, 6)]),
    (("Vrac", "بالميزان"), [
        ("Olives vertes", "زيتون أخضر", 24, 17, 12, 4, True), ("Lentilles", "عدس", 18, 13, 22, 5, True),
        ("Pois chiches", "حمص", 20, 15, 16.5, 5, True), ("Dattes", "تمر", 38, 28, 9, 3, True),
        ("Amandes", "لوز", 95, 78, 4.5, 2, True)]),
    (("Biscuits", "بسكويت وحلويات"), [
        ("Biscuits 100 g", "بسكويت 100 غ", 3, 2, 80, 24), ("Chocolat au lait 90 g", "شوكولاتة بالحليب 90 غ", 10, 7.4, 26, 10),
        ("Chips 45 g", "شيبس 45 غ", 3, 2.1, 65, 20)]),
    (("Entretien", "تنظيف"), [
        ("Eau de Javel 1 L", "جافيل 1 لتر", 7, 5, 28, 10), ("Lessive en poudre 1 kg", "مسحوق غسيل 1 كلغ", 24, 19, 14, 6),
        ("Savon de ménage", "صابون منزلي", 5, 3.6, 33, 10), ("Papier hygiénique x4", "ورق صحي 4 لفات", 12, 9, 19, 8)]),
]
by_name = {}


def translate(record, ar):
    record.with_context(lang="ar_001").name = ar
    record.with_context(lang="en_US").name = record.with_context(lang="fr_FR").name


with step("products and categories"):
    number = 0
    for sequence, ((shelf_fr, shelf_ar), articles) in enumerate(SHELVES):
        for name, name_ar, price, cost, qty, minimum, *weighed in articles:
            number += 1
            # Barcodes starting with 2 are reserved for in-store use: they are nobody's product.
            code = f"20000{number:07d}"
            check = (10 - sum(int(c) * (3 if i % 2 else 1) for i, c in enumerate(code)) % 10) % 10
            p = Product.browse(Product.algharb_create_stock_product({
                "name": name, "barcode": "" if weighed else f"{code}{check}", "price": price, "cost": cost,
                "qty": qty, "min_qty": minimum, "uom": "kg" if weighed else "unit", "shelf": shelf_fr}))
            translate(p, name_ar)
            by_name[name] = p
        shelf = env["pos.category"].sudo().search([("name", "=", shelf_fr)], limit=1)
        shelf.sequence = sequence
        translate(shelf, shelf_ar)

with step("milk with expiry dates"):
    milk = Product.browse(Product.algharb_create_stock_product({
        "name": "Lait 1 L", "barcode": "2000099000014", "price": 10, "cost": 8.4, "min_qty": 12, "shelf": "Crèmerie",
        "tracking": "lot", "use_expiry": True, "expiry_days": 60, "alert_days": 7,
        "qty": 4, "lot": "A-101", "lot_expiry": fields.Date.to_string(TODAY - timedelta(days=2))}))
    milk.algharb_set_lot_quantity("A-117", 10, expiry=fields.Date.to_string(TODAY + timedelta(days=4)))
    milk.algharb_set_lot_quantity("A-132", 36, expiry=fields.Date.to_string(TODAY + timedelta(days=45)))
    translate(milk, "حليب 1 لتر")
    by_name["Lait 1 L"] = milk

with step("suppliers and purchases"):
    suppliers = [Partner.create({"name": name, "is_company": True, "supplier_rank": 1, "country_id": MA.id, "phone": phone})
                 for name, phone in (("Grossiste Al Baraka (démo)", "0500 00 00 11"), ("Laiterie du Nord (démo)", "0500 00 00 12"))]

    def order(supplier, lines, receive):
        po = env["purchase.order"].create({"partner_id": supplier.id, "order_line": [(0, 0, {
            "product_id": by_name[n].id, "product_qty": q, "price_unit": by_name[n].standard_price}) for n, q in lines]})
        if receive:
            po.button_confirm()
            for picking in po.picking_ids:
                for move in picking.move_ids:
                    move.quantity = move.product_uom_qty
                picking.with_context(skip_backorder=True).button_validate()
            po.action_create_invoice()
            po.invoice_ids.write({"invoice_date": TODAY - timedelta(days=1), "ref": f"BL-{po.name}"})
            po.invoice_ids.action_post()

    order(suppliers[0], [("Sucre en morceaux 1 kg", 40), ("Huile de table 1 L", 24), ("Pâtes 500 g", 30)], True)
    order(suppliers[1], [("Yaourt nature", 48), ("Beurre 200 g", 12)], True)
    order(suppliers[0], [("Huile de table 5 L", 12), ("Thon à l'huile 80 g", 48)], False)

with step("till, customers and sales on credit"):
    config = env["pos.config"].browse(env["pos.config"].algharb_pos_create("Caisse principale"))
    config.algharb_pos_set_credit(True)
    method = {m.type: m.id for m in config._algharb_methods()}
    for kind, name_fr, name_ar, name_en in (("cash", "Espèces", "نقدًا", "Cash"), ("bank", "Carte", "بطاقة", "Card"),
                                            ("pay_later", "Sur le carnet", "على الكارني", "On account")):
        for code, name in (("fr_FR", name_fr), ("ar_001", name_ar), ("en_US", name_en)):
            env["pos.payment.method"].sudo().browse(method[kind]).with_context(lang=code).name = name
    customers = {}

    def sell(session, lines, credit=None, share=1.0, card=False):
        """share: the part put on the customer's account, the rest in cash."""
        cart = [{"product_id": by_name[n].id, "qty": q} for n, q in lines]
        prices = {n: next(p["price"] for p in session.algharb_pos_catalog(n, limit=60) if p["id"] == by_name[n].id)
                  for n, _q in lines}
        total = round(sum(round(prices[n] * q, 2) for n, q in lines), 2)
        if credit:
            owed = round(total * share, 2)
            pay = [{"method_id": method["pay_later"], "amount": owed}, {"method_id": method["cash"], "amount": round(total - owed, 2)}]
        else:
            pay = [{"method_id": method["bank" if card else "cash"], "amount": total}]
        return session.algharb_pos_sell(cart, pay, partner_id=customers[credit].id if credit else False)

    def backdate(session, days):
        """The screens' dates only: accounting keeps the day the demo was made."""
        shift = timedelta(days=days)
        for orders in session.order_ids:
            orders.sudo().date_order = orders.date_order - shift
        for payment in session.sudo().algharb_debt_payment_ids:
            payment.date = payment.date - shift
        session.sudo().write({"start_at": NOW - shift - timedelta(hours=9), "stop_at": NOW - shift})

    # Four days already closed, then today's session, left open.
    session = env["pos.session"].browse(config.algharb_pos_open(300))
    for name, phone in (("فاطمة الزهراء", "0600 00 00 01"), ("الحاج إبراهيم", "0600 00 00 02"), ("Karim (voisin)", "0600 00 00 03"),
                        ("أم ياسين", "0600 00 00 04"), ("Café du coin", "0600 00 00 05")):
        customers[name] = Partner.browse(session.algharb_pos_customer_create(name, phone)["id"])
    sell(session, [("Farine 5 kg", 1), ("Huile de table 5 L", 1), ("Sucre en morceaux 1 kg", 2)], credit="فاطمة الزهراء")
    sell(session, [("Lait 1 L", 6), ("Sucre en morceaux 1 kg", 5), ("Thé vert 200 g", 2)], credit="Café du coin")
    sell(session, [("Eau minérale 1,5 L", 6), ("Chips 45 g", 3)])
    session.algharb_pos_close(session._algharb_cash_expected())
    backdate(session, 4)

    session = env["pos.session"].browse(config.algharb_pos_open(300))
    sell(session, [("Amandes", 0.5), ("Dattes", 1), ("Pain de sucre 2 kg", 1)], credit="الحاج إبراهيم", share=0.5)
    sell(session, [("Lentilles", 0.75), ("Concentré de tomate 400 g", 2), ("Pâtes 500 g", 3)])
    sell(session, [("Lessive en poudre 1 kg", 1), ("Eau de Javel 1 L", 2)], card=True)
    customers["فاطمة الزهراء"].algharb_debt_pay(session.id, method["cash"], 50)
    session.algharb_pos_close(session._algharb_cash_expected() - 2)
    backdate(session, 2)

    session = env["pos.session"].browse(config.algharb_pos_open(300))
    sell(session, [("Yaourt nature", 12), ("Biscuits 100 g", 6), ("Limonade 1 L", 2)], credit="أم ياسين")
    sell(session, [("Lait 1 L", 4), ("Pain de sucre 2 kg", 3)], credit="Café du coin")
    sell(session, [("Œufs (plateau de 30)", 1), ("Beurre 200 g", 1)])
    customers["Café du coin"].algharb_debt_pay(session.id, method["cash"], 100)
    session.algharb_pos_close(session._algharb_cash_expected())
    backdate(session, 1)

    session = env["pos.session"].browse(config.algharb_pos_open(300))
    sell(session, [("Lait 1 L", 2), ("Biscuits 100 g", 4)])
    sell(session, [("Olives vertes", 0.35), ("Pois chiches", 1.25), ("Thé vert 200 g", 1)])
    sell(session, [("Huile de table 1 L", 2), ("Sucre en morceaux 1 kg", 1)], card=True)
    sell(session, [("Eau minérale 5 L", 2), ("Savon de ménage", 3), ("Couscous 1 kg", 1)], credit="Karim (voisin)")
    customers["أم ياسين"].algharb_debt_pay(session.id, method["cash"], 20)

with step("a customer invoice"):
    invoice = env["account.move"].create({"move_type": "out_invoice", "partner_id": customers["Café du coin"].id, "invoice_date": TODAY,
        "invoice_line_ids": [(0, 0, {"product_id": by_name[n].id, "quantity": q}) for n, q in (("Sucre en morceaux 1 kg", 10), ("Thé vert 200 g", 5))]})
    invoice.action_post()

with step("no outgoing mail on the demo"):
    # The demo must never email anyone.
    env["mail.mail"].sudo().search([("state", "=", "outgoing")]).write({"state": "cancel"})

env["ir.config_parameter"].sudo().set_param("algharb_demo.seeded", fields.Datetime.to_string(NOW))
env.cr.commit()
print("\n[demo] summary")
for state, name, error in REPORT:
    print(f"[demo] {state:4} {name} {error}")
