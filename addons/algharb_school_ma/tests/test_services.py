from freezegun import freeze_time

from odoo.exceptions import UserError, ValidationError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestTransportAndCanteen(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env.user.group_ids = [(4, cls.env.ref("algharb_school_ma.group_school_manager").id)]
        cls.env.company.write({"algharb_school_transport_fee": 300, "algharb_school_canteen_fee": 400,
                               "algharb_school_meal_price": 25, "algharb_school_sibling_discount": 0})
        S = cls.S = cls.env["algharb.student"]
        S.algharb_school_year_save({"name": "2093-2094", "date_start": "2093-09-01", "date_end": "2094-06-30"})
        year = cls.env["algharb.school.year"].search([("name", "=", "2093-2094")])
        level = S.algharb_school_level_save({"name": "CE2-T", "cycle": "primary", "tuition": 1000})
        cls.cls = S.algharb_school_class_save({"name": "CE2-T", "year_id": year.id, "level_id": level["id"]})
        new = lambda name: S.algharb_school_student_create({  # noqa: E731
            "name": name, "class_id": cls.cls["id"], "enrolment_date": "2093-09-01", "guardian": {"name": f"Famille {name}"}})
        cls.a, cls.b, cls.c = new("Anas"), new("Badr"), new("Chama")

    def test_transport(self):
        S = self.S
        bus = S.algharb_school_bus_save({"name": "Bus 1", "plate": "12345-A-6", "seats": 2, "driver": "Hamid", "driver_phone": "0661"})
        route = S.algharb_school_route_save({"name": "Maârif", "bus_id": bus["id"], "fee": 450, "stops": [
            {"name": "Twin Center", "pickup": "07:10", "dropoff": "17:20"}, {"name": "Racine", "pickup": "7h25", "dropoff": ""}]})
        self.assertEqual([(s["name"], s["pickup"], s["dropoff"]) for s in route["stops"]],
                         [("Twin Center", "07:10", "17:20"), ("Racine", "07:25", "")])
        twin, racine = route["stops"][0]["id"], route["stops"][1]["id"]
        with self.assertRaises(UserError):
            S.algharb_school_route_save({"name": "Bad", "stops": [{"name": "X", "pickup": "25:00"}]})
        row = S.algharb_school_transport_assign(self.a["id"], route["id"], racine)
        self.assertEqual((row["transport"], row["route_name"], row["stop_name"]), (True, "Maârif", "Racine"))
        S.algharb_school_transport_assign(self.b["id"], route["id"], twin)
        with self.assertRaises(UserError):  # two seats only
            S.algharb_school_transport_assign(self.c["id"], route["id"])
        with self.assertRaises(UserError):  # cannot shrink the bus below its riders
            S.algharb_school_bus_save({**bus, "seats": 1})
        with self.assertRaises(ValidationError):  # a stop of another route
            other = S.algharb_school_route_save({"name": "Anfa", "stops": [{"name": "Corniche"}]})
            self.env["algharb.student"].browse(self.c["id"]).write({"route_id": route["id"], "stop_id": other["stops"][0]["id"]})
        detail = S.algharb_school_route_detail(route["id"])
        self.assertEqual([p["name"] for p in detail["pupils"]], ["Badr", "Anas"])  # in stop order
        # Removing a stop keeps its pupils on the route without a stop.
        S.algharb_school_route_save({"id": route["id"], "name": "Maârif", "bus_id": bus["id"], "fee": 450,
                                     "stops": [{"id": twin, "name": "Twin Center", "pickup": "07:10"}]})
        self.assertFalse(self.env["algharb.student"].browse(self.a["id"]).stop_id)
        # The route's fee is billed instead of the school's; a pupil without a route pays the school's fee.
        self.env["algharb.student"].browse(self.c["id"]).transport = True
        preview = S.algharb_school_billing("2093-09-01")
        fees = {(l["student"], l["kind"]): l["amount"] for f in preview["families"] for l in f["lines"]}
        self.assertEqual((fees[("Anas", "transport")], fees[("Chama", "transport")]), (450, 300))
        S.algharb_school_transport_assign(self.a["id"], None)
        self.assertFalse(self.env["algharb.student"].browse(self.a["id"]).transport)

    @freeze_time("2093-11-20")
    def test_canteen(self):
        S = self.S
        S.algharb_school_canteen_assign(self.a["id"], "month", "Sans arachides")
        S.algharb_school_canteen_assign(self.b["id"], "meal")
        with self.assertRaises(UserError):
            S.algharb_school_meals_save("2999-01-01", [self.a["id"]])
        S.algharb_school_meals_save("2093-09-14", [self.a["id"], self.b["id"], self.c["id"]])  # Chama is not a canteen pupil
        S.algharb_school_meals_save("2093-09-15", [self.b["id"]])
        S.algharb_school_meals_save("2093-09-16", [self.b["id"]])
        day = S.algharb_school_canteen("2093-09-16")
        self.assertEqual([(p["name"], p["ate"], p["month_meals"]) for p in day["pupils"]],
                         [("Anas", False, 1), ("Badr", True, 3)])
        self.assertEqual(day["pupils"][0]["allergies"], "Sans arachides")
        S.algharb_school_menu_save({"date": "2093-09-16", "main": "Tajine de poulet", "dessert": "Orange"})
        menus = {m["date"]: m for m in S.algharb_school_canteen("2093-09-16")["menus"]}
        self.assertEqual((menus["2093-09-16"]["main"], len(menus)), ("Tajine de poulet", 6))
        S.algharb_school_menu_save({"date": "2093-09-16"})
        self.assertFalse(self.env["algharb.school.menu"].search([("date", "=", "2093-09-16")]))
        # September: Anas pays the monthly subscription, Badr nothing yet; October: Badr's 3 September meals.
        sept = {(l["student"], l["kind"]): l for f in S.algharb_school_billing("2093-09-01")["families"] for l in f["lines"]}
        self.assertEqual(sept[("Anas", "canteen")]["amount"], 400)
        self.assertNotIn(("Badr", "canteen"), sept)
        S.algharb_school_bill("2093-09-01", "2093-09-01")
        october = {(l["student"], l["kind"]): l for f in S.algharb_school_billing("2093-10-01")["families"] for l in f["lines"]}
        self.assertEqual((october[("Badr", "canteen")]["amount"], october[("Badr", "canteen")]["meals"]), (75, 3))
        S.algharb_school_bill("2093-10-01", "2093-10-01")
        line = self.env["account.move.line"].search([("name", "like", "Badr"), ("name", "like", "09/2093"), ("name", "like", "meals"),
                                                     ("display_type", "=", "product")])
        self.assertEqual((line.quantity, line.price_unit), (3, 25))
        # Billed once: November does not bill September's meals again.
        november = {(l["student"], l["kind"]) for f in S.algharb_school_billing("2093-11-01")["families"] for l in f["lines"]}
        self.assertNotIn(("Badr", "canteen"), november)
