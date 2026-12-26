# Demo data for the review server (erp.algharbtech.ma). Run once, by deploy.sh, in "odoo shell"
# on a fresh database with every algharb module installed:
#   DEMO_PASSWORD=... odoo shell -d demo < seed/demo.py
# Every account gets DEMO_PASSWORD. Each part runs in its own savepoint: one that fails is
# reported and skipped, the rest still loads. Business data goes through the modules' own
# methods (the same ones the screens call), so the demo shows what the product really does.
import base64
import os
import traceback
from contextlib import contextmanager
from datetime import date, timedelta

from odoo import fields

PASSWORD = os.environ.get("DEMO_PASSWORD") or ""
if len(PASSWORD) < 8:
    raise SystemExit("DEMO_PASSWORD must have at least 8 characters.")
DOMAIN = os.environ.get("DEMO_DOMAIN") or "erp.algharbtech.ma"
# "school": the schools-only demo (one private school, no trading business).
SCHOOL = os.environ.get("DEMO_EDITION") == "school"
LINK = "https://" + DOMAIN if not DOMAIN.startswith(":") else "http://localhost"
SEED = "/mnt/seed/"
TODAY = fields.Date.today()
REPORT = []

# The school year in progress: September to June.
Y0 = TODAY.year if TODAY.month >= 8 else TODAY.year - 1
YEAR_NAME = f"{Y0}-{Y0 + 1}"
YEAR_START, YEAR_END = date(Y0, 9, 1), date(Y0 + 1, 6, 30)


def d(day):
    return fields.Date.to_string(day)


def month_start(back):
    """First day of the month `back` months before this one."""
    y, m = TODAY.year, TODAY.month - back
    while m <= 0:
        y, m = y - 1, m + 12
    return date(y, m, 1)


def schooldays(n, before=TODAY):
    """The n last weekdays (Monday to Friday) up to `before`, oldest first."""
    days, day = [], before
    while len(days) < n:
        if day.weekday() < 5:
            days.append(day)
        day -= timedelta(days=1)
    return list(reversed(days))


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


def ref(xmlid):
    return env.ref(xmlid, raise_if_not_found=False)


def groups(*xmlids):
    return [(4, g.id) for g in map(ref, xmlids) if g]


def user(login, name, lang, xmlids, **extra):
    Users = env["res.users"].with_context(no_reset_password=True, active_test=False)
    u = Users.search([("login", "=", login)], limit=1)
    vals = {"name": name, "login": login, "email": login if "@" in login else False, "lang": lang,
            "company_id": company.id, "company_ids": [(6, 0, company.ids)], **extra}
    u = u or Users.create(vals)
    u.write({"group_ids": groups(*xmlids), "active": True})
    u.password = PASSWORD
    return u


def set_password(login):
    u = env["res.users"].with_context(active_test=False).search([("login", "=ilike", login)], limit=1)
    if u:
        u.write({"active": True})
        u.password = PASSWORD
    return u


def xlsx(name):
    with open(SEED + name, "rb") as f:
        return base64.b64encode(f.read()).decode()


company = env.company
MA = env.ref("base.ma")

# --- Company and people -------------------------------------------------------------------
with step("company"):
    for code in ("ar_001", "fr_FR"):
        env["res.lang"]._activate_lang(code)
    if SCHOOL:
        with open(SEED + "logo-alfath.png", "rb") as f:
            logo = base64.b64encode(f.read())
        company.write({
            "name": "مدرسة الفتح الخاصة", "city": "Kénitra", "zip": "14000",
            "country_id": MA.id, "phone": "0537 00 00 00", "email": "contact@demo.algharbtech.ma",
            "website": LINK, "logo": logo,
        })
    else:
        company.write({
            "name": "Algharb Démo SARL", "street": "12, Boulevard Zerktouni", "city": "Casablanca", "zip": "20000",
            "country_id": MA.id, "phone": "0522 00 00 00", "email": "contact@demo.algharbtech.ma",
            "website": "https://algharbtech.ma",
        })
    partner_vals = {"ma_ice": "002345678000091", "ma_if": "40123456", "ma_rc": "512345", "ma_tp": "35700123",
                    "ma_cnss": "7654321"}
    company.partner_id.write({k: v for k, v in partner_vals.items() if k in company.partner_id._fields})
    company.write({k: v for k, v in {"ma_ice": "002345678000091", "ma_if": "40123456"}.items()
                   if k in company._fields})

ALL_RIGHTS = [
    "base.group_system", "base.group_partner_manager", "account.group_account_manager",
    "sales_team.group_sale_manager", "purchase.group_purchase_manager", "stock.group_stock_manager",
    "product.group_product_manager", "hr.group_hr_manager", "mrp.group_mrp_manager",
    "point_of_sale.group_pos_manager", "project.group_project_manager", "hr_timesheet.group_timesheet_manager",
    "hr_holidays.group_hr_holidays_manager", "algharb_school_ma.group_school_manager",
]
with step("users"):
    admin = env.ref("base.user_admin")
    admin.write({"lang": "fr_FR", "name": "Administrateur", "email": "admin@demo.algharbtech.ma"})
    admin.password = PASSWORD
    user("salma@demo.algharbtech.ma", "سلمى بنعلي", "ar_001", ALL_RIGHTS)
    user("directeur@demo.algharbtech.ma", "Mehdi Tazi", "fr_FR", ALL_RIGHTS)
    if not SCHOOL:
        user("comptable@demo.algharbtech.ma", "Nadia El Fassi", "fr_FR",
             ["account.group_account_manager", "base.group_partner_manager", "hr.group_hr_manager"])
        user("ventes@demo.algharbtech.ma", "Youssef Amrani", "ar_001",
             ["sales_team.group_sale_salesman_all_leads", "stock.group_stock_user", "point_of_sale.group_pos_user",
              "base.group_partner_manager"])
        user("achats@demo.algharbtech.ma", "Karim Alaoui", "fr_FR",
             ["purchase.group_purchase_user", "stock.group_stock_user", "account.group_account_invoice"])
    user("secretariat@demo.algharbtech.ma", "Houda Lamrani", "ar_001", ["algharb_school_ma.group_school_user"])

# From here on the work is done by the director, as on the screens (authors, "taken by", etc.).
env = env(user=env["res.users"].search([("login", "=", "salma@demo.algharbtech.ma")]).id)
company = env.company
S = env["algharb.student"]
Partner = env["res.partner"]
Product = env["product.product"]

if not SCHOOL:  # the trading business: full ERP edition only
    # --- Imports: the files the person would upload ------------------------------------------
    with step("import customers and suppliers"):
        env["algharb.import"].algharb_import_apply("contacts", "clients.xlsx", xlsx("import-clients-exemple.xlsx"))
    with step("import products"):
        env["algharb.import"].algharb_import_apply("products", "produits.xlsx", xlsx("import-produits-exemple.xlsx"))
    with step("import employees"):
        env["algharb.import"].algharb_import_apply("employees", "salaries.xlsx", xlsx("import-salaries-exemple.xlsx"))
    with step("opening balances"):
        env["algharb.opening"].algharb_opening_apply(
            d(date(TODAY.year, 1, 1)),
            {"filename": "balance.xlsx", "data_b64": xlsx("balance-ouverture-exemple.xlsx")},
            {"filename": "impayes.xlsx", "data_b64": xlsx("impayes-ouverture-exemple.xlsx")})

    # --- Customers and products of the trading business ---------------------------------------
    CUSTOMERS = [
        ("Hypermarché Al Amal SA", "001122334000055", "Casablanca", "fr_FR", "achats@alamal-hyper.ma"),
        ("Souk Pro SARL", "002233445000066", "Rabat", "fr_FR", "compta@soukpro.ma"),
        ("مقاولة الأطلس للتوزيع", "003344556000077", "فاس", "ar_001", "atlas@example.ma"),
        ("Riad Fès Hospitality", "004455667000088", "Fès", "fr_FR", "riad@example.ma"),
        ("Client Lyon SAS", "", "Lyon", "fr_FR", "lyon@example.fr"),
    ]
    SUPPLIERS = [
        ("Moulins du Sebou SA", "005566778000099", "Kénitra"),
        ("Emballages du Nord SARL", "006677889000011", "Tanger"),
    ]
    with step("customers, suppliers, products"):
        cust = {}
        for name, ice, city, lang, email in CUSTOMERS:
            country = env.ref("base.fr") if city == "Lyon" else MA
            p = Partner.search([("name", "=", name)], limit=1) or Partner.create({
                "name": name, "is_company": True, "city": city, "country_id": country.id, "lang": lang, "email": email,
                "customer_rank": 1, **({"ma_ice": ice} if ice and "ma_ice" in Partner._fields else {})})
            cust[name] = p
        for name, ice, city in SUPPLIERS:
            Partner.search([("name", "=", name)], limit=1) or Partner.create({
                "name": name, "is_company": True, "city": city, "country_id": MA.id, "supplier_rank": 1,
                **({"ma_ice": ice} if "ma_ice" in Partner._fields else {})})
        sale_taxes = company.algharb_ma_sale_taxes() if hasattr(company, "algharb_ma_sale_taxes") else {}
        tax20 = env["account.tax"].search([("company_id", "=", company.id), ("type_tax_use", "=", "sale"),
                                           ("amount", "=", 20), ("active", "=", True)], limit=1)
        for code, name, price, cost, qty in [
            ("THE-500", "Thé vert Mint 500g", 45, 28, 400), ("SUC-1K", "Sucre en morceaux 1kg", 14, 10, 600),
            ("CAF-250", "Café moulu 250g", 38, 24, 250), ("EAU-6", "Eau minérale pack 6x1.5L", 30, 21, 300),
            ("HUI-1L", "Huile de table 1L", 22, 16, 350),
        ]:
            p = Product.search([("default_code", "=", code)], limit=1) or Product.create({
                "name": name, "default_code": code, "type": "consu", "is_storable": True, "list_price": price,
                "standard_price": cost, "available_in_pos": True, "sale_ok": True, "purchase_ok": True,
                "taxes_id": [(6, 0, tax20.ids)]})
            p.algharb_set_quantity(qty)

    # --- Sales, deliveries, invoices, payments -------------------------------------------------
    def sell(partner, lines, when, deliver=True, invoice=True, pay=False):
        order = env["sale.order"].create({
            "partner_id": partner.id, "date_order": fields.Datetime.to_datetime(d(when)),
            "order_line": [(0, 0, {"product_id": Product.search([("default_code", "=", c)], limit=1).id,
                                   "product_uom_qty": q}) for c, q in lines]})
        order.action_confirm()
        if deliver:
            for picking in order.picking_ids.filtered(lambda p: p.state not in ("done", "cancel")):
                for move in picking.move_ids:
                    move.quantity = move.product_uom_qty
                picking.with_context(skip_backorder=True, skip_sms=True).button_validate()
        if invoice:
            move = order._create_invoices()
            move.invoice_date = when
            move.action_post()
            if pay:
                env["account.payment.register"].with_context(active_model="account.move", active_ids=move.ids).create(
                    {"payment_date": when + timedelta(days=12)})._create_payments()
            return order, move
        return order, None


    with step("sales orders and invoices"):
        c = {n: Partner.search([("name", "=", n)], limit=1) for n, *_ in CUSTOMERS}
        sell(c["Hypermarché Al Amal SA"], [("THE-500", 60), ("SUC-1K", 100)], TODAY - timedelta(days=95), pay=True)
        sell(c["Souk Pro SARL"], [("CAF-250", 40), ("EAU-6", 50)], TODAY - timedelta(days=70), pay=True)
        sell(c["Hypermarché Al Amal SA"], [("HUI-1L", 120)], TODAY - timedelta(days=65))  # overdue: collection
        sell(c["مقاولة الأطلس للتوزيع"], [("THE-500", 30), ("CAF-250", 20)], TODAY - timedelta(days=40))
        sell(c["Riad Fès Hospitality"], [("EAU-6", 80)], TODAY - timedelta(days=20), pay=True)
        sell(c["Souk Pro SARL"], [("SUC-1K", 80), ("HUI-1L", 40)], TODAY - timedelta(days=8))
        sell(c["Riad Fès Hospitality"], [("THE-500", 10)], TODAY - timedelta(days=2), deliver=False, invoice=False)
        quote = env["sale.order"].create({"partner_id": c["مقاولة الأطلس للتوزيع"].id, "order_line": [
            (0, 0, {"product_id": Product.search([("default_code", "=", "CAF-250")], limit=1).id, "product_uom_qty": 60})]})

    with step("purchases and vendor bills"):
        vendor = Partner.search([("name", "=", "Moulins du Sebou SA")], limit=1)
        pack = Partner.search([("name", "=", "Emballages du Nord SARL")], limit=1)
        for partner, code, qty, back, bill in [(vendor, "SUC-1K", 300, 50, True), (pack, "EAU-6", 200, 25, True),
                                               (vendor, "HUI-1L", 150, 3, False)]:
            product = Product.search([("default_code", "=", code)], limit=1)
            po = env["purchase.order"].create({"partner_id": partner.id, "date_order": fields.Datetime.to_datetime(
                d(TODAY - timedelta(days=back))), "order_line": [(0, 0, {
                    "product_id": product.id, "product_qty": qty, "price_unit": product.standard_price})]})
            po.button_confirm()
            if bill:
                for picking in po.picking_ids:
                    for move in picking.move_ids:
                        move.quantity = move.product_uom_qty
                    picking.with_context(skip_backorder=True).button_validate()
                po.action_create_invoice()
                for move in po.invoice_ids:
                    move.write({"invoice_date": TODAY - timedelta(days=back - 2), "ref": f"F-{po.name}"})
                    move.action_post()

    with step("CRM pipeline"):
        Lead = env["crm.lead"]
        stages = env["crm.stage"].search([], order="sequence")
        for i, (name, comp, contact, revenue) in enumerate([
            ("Approvisionnement annuel thé", "Café Maure Rabat", "Omar Benjelloun", 120000),
            ("توريد مواد غذائية للفندق", "فندق المنارة مراكش", "سعيد الإدريسي", 85000),
            ("Contrat cantine scolaire", "Groupe Scolaire Ibn Sina", "Leila Chraibi", 240000),
            ("Distribution région Souss", "Souss Distribution SARL", "Hassan Ait Ali", 60000),
            ("Ouverture supérette", "Mini Market Agdal", "Rachid Naciri", 30000),
            ("عرض أسعار للمخابز", "مخبزة النخيل", "عبد الله", 18000),
        ]):
            lead = Lead.browse(Lead.algharb_create_opportunity(name=name, company=comp, contact=contact, revenue=revenue,
                                                              deadline=d(TODAY + timedelta(days=15 + 10 * i))))
            if len(stages) > 1:
                lead.algharb_set_stage(stages[min(i % 4, len(stages) - 1)].id)
        Lead.search([("name", "=", "Ouverture supérette")]).algharb_mark_won()

    with step("manufacturing"):
        Bom, Production = env["mrp.bom"], env["mrp.production"]
        category = env["product.category"].create({"name": "Conditionnement", "property_cost_method": "average"})
        bulk = Product.create({"name": "Thé vert vrac (kg)", "default_code": "THE-VRAC", "type": "consu",
                               "is_storable": True, "standard_price": 50, "categ_id": category.id})
        box = Product.create({"name": "Boîte métal 500g", "default_code": "BOX-500", "type": "consu",
                              "is_storable": True, "standard_price": 4, "categ_id": category.id})
        tea = Product.search([("default_code", "=", "THE-500")], limit=1)
        tea.categ_id = category
        bulk.algharb_set_quantity(200)
        box.algharb_set_quantity(500)
        bom = Bom.browse(Bom.algharb_bom_save({"product_id": tea.id, "quantity": 10, "code": "MISE-THE", "lines": [
            {"product_id": bulk.id, "qty": 5}, {"product_id": box.id, "qty": 10}]}))
        done = Production.browse(Production.algharb_production_create(bom.id, 100, extra_cost=1))
        done.algharb_production_produce(100)
        Production.algharb_production_create(bom.id, 60)

    with step("point of sale"):
        seller = env["res.users"].search([("login", "=", "salma@demo.algharbtech.ma")])
        Config = env["pos.config"].with_user(seller)
        warehouse = env["stock.warehouse"].search([("company_id", "=", company.id)], limit=1)
        config = Config.browse(Config.algharb_pos_create("Magasin Maârif", warehouse.id))
        session = env["pos.session"].with_user(seller).browse(config.algharb_pos_open(500))
        methods = {m.type: m.id for m in config._algharb_methods()}
        for code, qty, method in [("THE-500", 2, "cash"), ("CAF-250", 3, "bank"), ("EAU-6", 1, "cash")]:
            product = Product.search([("default_code", "=", code)], limit=1)
            price = session.algharb_pos_catalog(code)[0]["price"] * qty
            session.algharb_pos_sell([{"product_id": product.id, "qty": qty}], [{"method_id": methods[method], "amount": price}])

    with step("payroll"):
        Payslip = env["algharb.payslip"]
        previous = month_start(1)
        Payslip.algharb_generate_month(previous.year, previous.month)
        Payslip.algharb_validate_month(previous.year, previous.month)
        Payslip.algharb_book_month(previous.year, previous.month)
        this = month_start(0)
        Payslip.algharb_generate_month(this.year, this.month)

    with step("fixed assets"):
        cats = {c.key: c for c in env["algharb.asset.category"].search([("company_id", "=", company.id)])}
        taxes = company.algharb_ma_purchase_taxes()
        supplier = Partner.create({"name": "Atlas Informatique SARL", "is_company": True, "supplier_rank": 1,
                                   "country_id": MA.id})
        for name, key, amount, when in [("Serveur Dell PowerEdge", "computers", 48000, date(TODAY.year, 2, 10)),
                                        ("Mobilier de bureau", "furniture", 22000, date(TODAY.year, 4, 5))]:
            bill = env["account.move"].create({
                "move_type": "in_invoice", "partner_id": supplier.id, "invoice_date": when, "ref": f"AI-{when:%m%d}",
                "invoice_line_ids": [(0, 0, {
                    "name": name, "quantity": 1, "price_unit": amount, "account_id": cats[key].account_asset_id.id,
                    "algharb_asset_category_id": cats[key].id, "tax_ids": [(6, 0, [taxes["assets_20"]])]})]})
            bill.action_post()

    with step("project and timesheets"):
        Project = env["project.project"]
        customer = Partner.search([("name", "=", "Riad Fès Hospitality")], limit=1)
        project = Project.browse(Project.algharb_project_create({
            "name": "Mise en place ERP – Riad Fès", "partner_id": customer.id, "allocated_hours": 60, "rate": 450,
            "date_start": d(TODAY - timedelta(days=30)), "date": d(TODAY + timedelta(days=45))}))
        employee = env["hr.employee"].search([], limit=1)
        for task_name, hours in [("Paramétrage comptable", 8), ("Import des données", 5), ("Formation équipe", 6)]:
            task = project.algharb_task_create({"name": task_name, "allocated_hours": hours + 4})
            env["project.task"].browse(task["id"]).algharb_task_log(hours, d(TODAY - timedelta(days=hours)),
                                                                    task_name, employee_id=employee.id)

    with step("bank statement"):
        Bank = env["account.journal"].search([("type", "=", "bank"), ("company_id", "=", company.id)], limit=1)
        with open(SEED + "releve-banque-exemple.csv", "rb") as f:
            data = base64.b64encode(f.read()).decode()
        importer = getattr(Bank, "algharb_bank_import", None)
        if importer:
            importer("releve.csv", data)

# --- School ------------------------------------------------------------------------------
LEVELS = [("CP", "primary", 1700, 2500), ("CE1", "primary", 1800, 2500), ("CE2", "primary", 1900, 2500),
          ("CM1", "primary", 2000, 2500), ("CM2", "primary", 2100, 2500), ("6AP", "primary", 2200, 2500)]
CLASSES = [("CE1-A", "CE1", 25), ("CE2-A", "CE2", 25), ("CE2-B", "CE2", 25), ("CM2-A", "CM2", 28), ("6AP-A", "6AP", 28)]
school = {}
with step("school year, levels, classes"):
    company.write({"algharb_school_transport_fee": 400, "algharb_school_canteen_fee": 600,
                   "algharb_school_sibling_discount": 10})
    year = S.algharb_school_year_save({"name": YEAR_NAME, "date_start": d(YEAR_START), "date_end": d(YEAR_END)})
    school["year"] = year["id"]
    levels = {n: S.algharb_school_level_save({"name": n, "cycle": c, "tuition": t, "registration": r,
                                            "sequence": 10 * i})
              for i, (n, c, t, r) in enumerate(LEVELS, 1)}
    # Pupils move up one level a year, 6AP is the school's last level.
    names = [n for n, *_rest in LEVELS]
    S.algharb_school_next_levels_save({levels[a]["id"]: levels[b]["id"] for a, b in zip(names, names[1:])}
                                      | {levels[names[-1]]["id"]: "last"})
    school["levels"] = levels
    school["classes"] = {n: S.algharb_school_class_save({"name": n, "year_id": year["id"],
                                                         "level_id": levels[lv]["id"], "capacity": cap})
                         for n, lv, cap in CLASSES}

with step("school imports: subjects, teachers, pupils, timetable"):
    for kind, f in [("subjects", "ecole-matieres-exemple.xlsx"), ("teachers", "ecole-enseignants-exemple.xlsx"),
                    ("students", "ecole-eleves-exemple.xlsx")]:
        result = S.algharb_school_import_apply(kind, f, xlsx(f))
        print(f"[demo]      import {kind}: {result}")

with step("school subjects for every level"):
    for lv in ("CE1", "CE2", "CM2", "6AP", "CP"):
        existing = {s["name"] for s in S.algharb_school_subjects(school["levels"][lv]["id"])}
        for name, coef in [("Français", 3), ("Mathématiques", 3), ("اللغة العربية", 3), ("التربية الإسلامية", 2),
                           ("Éveil scientifique", 1)]:
            if name not in existing:
                S.algharb_school_subject_save({"name": name, "level_id": school["levels"][lv]["id"], "coefficient": coef})

with step("school import: timetable"):
    result = S.algharb_school_import_apply("timetable", "edt.xlsx", xlsx("ecole-emploi-du-temps-exemple.xlsx"))
    print(f"[demo]      import timetable: {result}")

FAMILIES = [
    ("Famille Fassi", "hassan.fassi@demo.algharbtech.ma", "0661 23 45 67", "ar_001",
     [("Adam Fassi", "CE2-A", "G130045671"), ("Lina Fassi", "CE1-A", "G130045672")]),
    ("Famille Berrada", "berrada@example.ma", "0662 11 22 33", "fr_FR",
     [("Yasmine Berrada", "CE2-A", "G130045673")]),
    ("عائلة الإدريسي", "idrissi@example.ma", "0663 44 55 66", "ar_001",
     [("يوسف الإدريسي", "CM2-A", "G130045674"), ("مريم الإدريسي", "CE2-B", "G130045675")]),
    ("Famille Chraibi", "chraibi@example.ma", "0664 77 88 99", "fr_FR",
     [("Omar Chraibi", "CE2-B", "G130045676")]),
    ("Famille Naciri", "naciri@example.ma", "0665 12 34 56", "fr_FR",
     [("Sofia Naciri", "CE1-A", "G130045677"), ("Ali Naciri", "CM2-A", "G130045678")]),
    ("عائلة العلوي", "alaoui@example.ma", "0666 98 76 54", "ar_001",
     [("زينب العلوي", "CE2-A", "G130045679")]),
]
with step("pupils and families"):
    for family, email, phone, lang, kids in FAMILIES:
        guardian_id = None
        for i, (name, cls, massar) in enumerate(kids):
            vals = {"name": name, "class_id": school["classes"][cls]["id"], "enrolment_date": d(YEAR_START),
                    "massar_code": massar, "transport": i == 0 and family != "Famille Chraibi",
                    "canteen": family in ("Famille Fassi", "عائلة الإدريسي")}
            if guardian_id:
                vals["guardian_id"] = guardian_id
            else:
                vals["guardian"] = {"name": family, "email": email, "phone": phone, "lang": lang[:2]}
            guardian_id = S.algharb_school_student_create(vals)["guardian_id"]

with step("teachers, rooms, assignments"):
    teachers = {}
    for name, email, specialty in [("Karim Idrissi", "karim.idrissi@demo.algharbtech.ma", "Mathématiques"),
                                   ("خديجة العلوي", "khadija.alaoui@demo.algharbtech.ma", "اللغة العربية")]:
        teachers[name] = S.algharb_school_teacher_save({"name": name, "email": email, "specialty": specialty})
    rooms = [S.algharb_school_room_save({"name": f"Salle {i}", "capacity": 30}) for i in (1, 2, 3)]
    for cls in ("CE2-A", "CE2-B"):
        subjects = {s["name"]: s for s in S.algharb_school_subjects(school["levels"]["CE2"]["id"])}
        S.algharb_school_assignment_save({"class_id": school["classes"][cls]["id"], "subject_id": subjects["Mathématiques"]["id"],
                                          "teacher_id": teachers["Karim Idrissi"]["id"], "hours": 5})
        S.algharb_school_assignment_save({"class_id": school["classes"][cls]["id"], "subject_id": subjects["Français"]["id"],
                                          "teacher_id": teachers["Karim Idrissi"]["id"], "hours": 6})
        S.algharb_school_assignment_save({"class_id": school["classes"][cls]["id"], "subject_id": subjects["اللغة العربية"]["id"],
                                          "teacher_id": teachers["خديجة العلوي"]["id"], "hours": 6})
    school["teachers"] = teachers
    # A week for CE2-A: mornings 08:30-10:30 and 10:45-12:15, Monday to Friday.
    subjects = {s["name"]: s for s in S.algharb_school_subjects(school["levels"]["CE2"]["id"])}
    plan = ["Mathématiques", "اللغة العربية", "Français", "Mathématiques", "اللغة العربية"]
    second = ["Français", "Français", "Mathématiques", "اللغة العربية", "Français"]
    for wd in range(5):
        for (start, end), subject in [((8.5, 10.5), plan[wd]), ((10.75, 12.25), second[wd])]:
            S.algharb_school_slot_save({"class_id": school["classes"]["CE2-A"]["id"], "subject_id": subjects[subject]["id"],
                                        "weekday": str(wd), "start": start, "end": end, "room_id": rooms[0]["id"]})

with step("teacher logins"):
    for name, t in school["teachers"].items():
        lang = "ar" if name == "خديجة العلوي" else "fr"
        S.algharb_school_teacher_invite(t["id"], lang=lang, link_base=LINK)
        set_password(t["email"])

with step("monthly billing and payments"):
    m = YEAR_START
    while m <= TODAY:
        S.algharb_school_bill(d(m), d(m))
        m = date(m.year + (m.month == 12), m.month % 12 + 1, 1)
    for family in S.algharb_school_families():
        if family["name"] in ("Famille Naciri", "Famille Bennis"):
            continue  # left unpaid: reminders and the director's dashboard show it
        balance = family["balance"]
        if balance > 0:
            amount = balance if family["name"] != "عائلة الإدريسي" else round(balance / 2)
            S.algharb_school_pay(family["id"], amount, "transfer", reference="Virement")

with step("attendance"):
    for day in schooldays(8):
        for cls in ("CE2-A", "CE2-B", "CM2-A"):
            roll = S.algharb_school_roll(school["classes"][cls]["id"], d(day))
            lines = []
            for i, pupil in enumerate(roll["pupils"]):
                status = "present"
                if (i + day.day) % 11 == 0:
                    status = "absent"
                elif (i + day.day) % 7 == 0:
                    status = "late"
                lines.append({"student_id": pupil["id"], "status": status, "justified": status == "absent" and i % 2 == 0})
            S.algharb_school_roll_save(school["classes"][cls]["id"], d(day), lines)

with step("marks for term 1 and publication"):
    for cls in ("CE2-A", "CE2-B"):
        class_id = school["classes"][cls]["id"]
        book = S.algharb_school_gradebook(class_id, "1")
        for subject in book["subjects"]:
            marks = {}
            for i, pupil in enumerate(book["pupils"]):
                base = 9 + ((i * 7 + subject["id"]) % 10)
                marks[pupil["id"]] = [base, min(base + 1.5, 20), max(base - 1, 0), base + 0.5]
            S.algharb_school_grades_save(class_id, "1", subject["id"], marks)
        S.algharb_school_publish(class_id, "1", True)

with step("diary, announcements, messages"):
    subjects = {s["name"]: s for s in S.algharb_school_subjects(school["levels"]["CE2"]["id"])}
    for i, day in enumerate(schooldays(5)):
        S.algharb_school_diary_save({"class_id": school["classes"]["CE2-A"]["id"], "subject_id": subjects["Mathématiques"]["id"],
                                     "date": d(day), "content": ["Les fractions", "Comparer des fractions", "Problèmes",
                                                                 "La division", "Révision"][i],
                                     "homework": f"Exercices {i + 1} et {i + 2} page {40 + i}",
                                     "due_date": d(day + timedelta(days=1 if day.weekday() < 4 else 3))})
    S.algharb_school_announcement_post({"title": "Réunion parents-enseignants", "audience": "school",
                                        "body": "Rencontre avec les familles samedi à 10h, salle polyvalente."}, link_base=LINK)
    S.algharb_school_announcement_post({"title": "خرجة تربوية", "audience": "school",
                                        "body": "خرجة إلى حديقة الحيوانات يوم الجمعة المقبل، المرجو إحضار الإذن."}, link_base=LINK)
    fassi = Partner.search([("name", "=", "Famille Fassi")], limit=1)
    S.algharb_school_message_send(fassi.id, "مرحبا، نذكركم بموعد الفحص الطبي يوم الخميس.", link_base=LINK)

with step("transport: buses, routes, crew"):
    bus1 = S.algharb_school_bus_save({"name": "Bus 1", "plate": "12345-A-6", "seats": 30})
    bus2 = S.algharb_school_bus_save({"name": "Bus 2", "plate": "67890-B-6", "seats": 25})
    route1 = S.algharb_school_route_save({"name": "Maârif – Racine", "bus_id": bus1["id"], "fee": 450, "stops": [
        {"name": "Twin Center", "pickup": "07:10", "dropoff": "17:20", "lat": 33.5853, "lon": -7.6328},
        {"name": "Racine", "pickup": "07:25", "dropoff": "17:35", "lat": 33.5893, "lon": -7.6420}]})
    S.algharb_school_route_save({"name": "Hay Riad – Agdal", "bus_id": bus2["id"], "stops": [
        {"name": "Hay Riad", "pickup": "07:05", "dropoff": "17:30"}, {"name": "Agdal", "pickup": "07:30", "dropoff": "17:50"}]})
    for pupil in S.search([("transport", "=", True)]) if "transport" in S._fields else []:
        S.algharb_school_transport_assign(pupil.id, route1["id"], route1["stops"][0]["id"])
    crew = S.algharb_school_crew_save({"name": "Abdellah Bennani", "role": "driver", "phone": "0661234567",
                                       "bus_id": bus1["id"]})
    crew_id = crew.get("id") or (crew.get("crew") or {}).get("id")
    S.algharb_school_crew_invite(crew_id, lang="ar", link_base=LINK)
    set_password("0661234567")

with step("transport: half days, door stops, own times"):
    # Wednesday and Saturday afternoons: the bus leaves at 12:15 (the stops move with it).
    route1 = S.algharb_school_route_save({**route1, "specials": [
        {"direction": "home", "weekdays": "25", "level_ids": [], "start": "12:15", "end": "13:00"}]})
    riders = S.search([("route_id", "=", route1["id"])], order="id")
    if riders:
        S.algharb_school_transport_assign(riders[0].id, route1["id"], "home")  # picked up at the family's door
        S.algharb_school_bus_shift(riders[-1].id, 5, -5)

with step("canteen menus and meals"):
    for i, day in enumerate(schooldays(5, TODAY + timedelta(days=4))):
        S.algharb_school_menu_save({"date": d(day), "menu": ["Couscous aux légumes", "طاجين الدجاج بالبرقوق",
                                                             "Poisson et riz", "Lentilles et salade", "Pastilla et fruits"][i]})

with step("admissions for next year"):
    nxt = S.algharb_school_year_save({"name": f"{Y0 + 1}-{Y0 + 2}", "date_start": d(date(Y0 + 1, 9, 1)),
                                      "date_end": d(date(Y0 + 2, 6, 30))})
    S.algharb_school_admission_settings_save({"year_id": nxt["id"], "note": "Inscriptions ouvertes – التسجيل مفتوح"})
    for i, (name, lv, guardian, lang, born) in enumerate([
            ("Rayan Kettani", "CP", "Famille Kettani", "fr", date(Y0 - 5, 3, 14)),
            ("آدم بنجلون", "CE1", "عائلة بنجلون", "ar", date(Y0 - 6, 7, 2)),
            ("Nour Tahiri", "CE2", "Famille Tahiri", "fr", date(Y0 - 7, 11, 23))]):
        S.algharb_school_admission_create({
            "child_name": name, "level_id": school["levels"][lv]["id"], "birth_date": d(born),
            "guardian_name": guardian, "guardian_phone": f"066700112{i}", "guardian_lang": lang,
            "guardian_email": f"{guardian.split()[-1].lower()}@example.ma", "city": "Casablanca"})

with step("parent login"):
    fassi = Partner.search([("name", "=", "Famille Fassi")], limit=1)
    S.algharb_school_parent_invite(fassi.id, email="hassan.fassi@demo.algharbtech.ma", lang="ar", link_base=LINK)
    set_password("hassan.fassi@demo.algharbtech.ma")

with step("no outgoing mail on the demo"):
    # Invitations and reminders stay in the queue: the demo must never email real addresses.
    env["mail.mail"].search([("state", "=", "outgoing")]).write({"state": "cancel"})
    env["ir.config_parameter"].set_param("mail.catchall.domain", "demo.algharbtech.ma")

env["ir.config_parameter"].sudo().set_param("algharb_demo.seeded", fields.Datetime.to_string(fields.Datetime.now()))
env.cr.commit()
print("\n[demo] summary")
for state, name, error in REPORT:
    print(f"[demo] {state:4} {name} {error}")
