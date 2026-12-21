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

    def test_trips(self):
        S, Student = self.S, self.env["algharb.student"]
        bus1 = S.algharb_school_bus_save({"name": "Bus 1", "seats": 2})
        bus2 = S.algharb_school_bus_save({"name": "Bus 2", "seats": 10})
        a = S.algharb_school_route_save({"name": "Anfa", "bus_id": bus1["id"], "fee": 450, "stops": [
            {"name": "Corniche", "pickup": "07:00", "dropoff": "16:40"}, {"name": "Ghandi", "pickup": "07:20", "dropoff": "17:00"}]})
        self.assertEqual([(t["direction"], t["start"], t["end"]) for t in a["trips"]],
                         [("to_school", "07:00", "07:35"), ("home", "16:25", "17:00")])  # from the stops
        with self.assertRaises(ValidationError):  # the bus is on Anfa's morning trip then
            S.algharb_school_route_save({"name": "Oasis", "bus_id": bus1["id"], "stops": [{"name": "Gare", "pickup": "07:10"}]})
        # A second round of the same bus once the first is over; the morning trip lent to Bus 2.
        b = S.algharb_school_route_save({"name": "Oasis", "bus_id": bus1["id"], "stops": [{"name": "Gare"}], "trips": [
            {"direction": "to_school", "start": "07:40", "end": "08:10"}, {"direction": "home", "start": "17:05", "end": "17:40"}]})
        self.assertEqual([(t["route_name"], t["start"]) for t in S.algharb_school_bus_save({**bus1, "seats": 2})["trips"]],
                         [("Anfa", "07:00"), ("Oasis", "07:40"), ("Anfa", "16:25"), ("Oasis", "17:05")])
        b = S.algharb_school_route_save({**b, "stops": [{"name": "Gare"}], "trips": [
            {"direction": "to_school", "bus_id": bus2["id"], "start": "07:00", "end": "07:30"},
            {"direction": "home", "start": "17:05", "end": "17:40"}]})
        self.assertEqual([(t["bus_name"], t["own_bus"]) for t in b["trips"]], [("Bus 2", True), ("Bus 1", False)])
        # Anas both ways on Anfa; Badr to school on Anfa and home on Oasis; Chama home on Oasis only.
        S.algharb_school_transport_assign(self.a["id"], a["id"], a["stops"][1]["id"])
        S.algharb_school_transport_assign(self.b["id"], a["id"], a["stops"][0]["id"], "to_school")
        S.algharb_school_transport_assign(self.b["id"], b["id"], b["stops"][0]["id"], "home")
        row = S.algharb_school_transport_assign(self.c["id"], b["id"], None, "home")
        self.assertEqual((row["transport"], row["route_name"], row["return_route_name"]), (True, "", "Oasis"))
        with self.assertRaises(UserError):  # Anfa's morning trip is full (2 seats)
            S.algharb_school_transport_assign(self.c["id"], a["id"], None, "to_school")
        S.algharb_school_transport_assign(self.c["id"], a["id"], None, "home")  # its afternoon trip has room
        with self.assertRaises(UserError):
            S.algharb_school_transport_assign(self.c["id"], a["id"], None, "sideways")
        with self.assertRaises(ValidationError):  # the afternoon stop must be on the afternoon route
            Student.browse(self.b["id"]).return_stop_id = a["stops"][0]["id"]
        detail = S.algharb_school_route_detail(a["id"])
        self.assertEqual([(p["name"], p["to_school"], p["home"]) for p in detail["pupils"]],
                         [("Badr", True, False), ("Anas", True, True), ("Chama", False, True)])
        self.assertEqual([t["riders"] for t in detail["trips"]], [2, 2])
        self.assertEqual([(s["riders"], s["riders_home"]) for s in detail["stops"]], [(1, 0), (1, 1)])
        # The higher fee of the two routes.
        self.assertEqual(Student.browse(self.b["id"])._algharb_transport_fee(), 450)
        # Off one trip keeps the bus; off both takes the pupil off the bus.
        S.algharb_school_transport_assign(self.b["id"], None, direction="home")
        self.assertTrue(Student.browse(self.b["id"]).transport)
        row = S.algharb_school_transport_assign(self.b["id"], None, direction="to_school")
        self.assertEqual((row["transport"], row["route_id"], row["return_route_id"]), (False, None, None))
        # Archiving a route frees its pupils in both directions.
        S.algharb_school_route_archive(a["id"])
        anas = Student.browse(self.a["id"])
        self.assertFalse(anas.route_id or anas.return_route_id)
        self.assertEqual(sorted(w["name"] for w in S.algharb_school_transport()["waiting"]), ["Anas", "Chama"])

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

    def test_bus_week(self):
        """Special trips (Wednesday's half day, a level leaving later), a pupil's own time, the family's door stop
        and the days a pupil will not ride."""
        S, Student = self.S, self.env["algharb.student"]
        level = Student.browse(self.a["id"]).level_id
        bus = S.algharb_school_bus_save({"name": "Bus W", "seats": 3})
        route = S.algharb_school_route_save({"name": "Hay Riad", "bus_id": bus["id"], "stops": [
            {"name": "Mahaj", "pickup": "07:10", "dropoff": "16:50"}, {"name": "Souissi", "pickup": "07:25", "dropoff": "17:05"}],
            "trips": [{"direction": "to_school", "start": "07:00", "end": "07:45"},
                      {"direction": "home", "start": "16:30", "end": "17:15"}]})
        route = S.algharb_school_route_save({**route, "specials": [
            {"direction": "home", "weekdays": "25", "level_ids": [], "start": "12:15", "end": "13:00"}]})
        special = route["specials"][0]
        self.assertEqual(special["times"], ["12:35", "12:50"])  # the stops moved with the earlier departure
        mahaj = route["stops"][0]["id"]
        S.algharb_school_transport_assign(self.a["id"], route["id"], mahaj)
        week = S.algharb_school_bus_week(self.a["id"])["week"]
        monday, wednesday = week[0], week[2]
        self.assertEqual((monday["to_school"]["time"], monday["home"]["time"]), ("07:10", "16:50"))
        self.assertEqual((wednesday["home"]["time"], wednesday["home"]["special"]), ("12:35", True))
        # A pupil's own times, typed as times: a special trip moves them as it moves the stops.
        detail = S.algharb_school_bus_times(route["id"], [{"student_id": self.a["id"], "pickup": "07:15", "dropoff": "16:40"}])
        pupil = next(p for p in detail["pupils"] if p["id"] == self.a["id"])
        self.assertEqual((pupil["pickup_time"], pupil["dropoff_time"], pupil["pickup_stop_time"], pupil["dropoff_stop_time"]),
                         ("07:15", "16:40", "07:10", "16:50"))
        week = S.algharb_school_bus_week(self.a["id"])
        self.assertEqual((week["week"][0]["to_school"]["time"], week["week"][0]["home"]["time"], week["week"][2]["home"]["time"]),
                         ("07:15", "16:40", "12:25"))
        self.assertEqual((week["pickup_time"], week["dropoff_time"]), ("07:15", "16:40"))
        with self.assertRaises(UserError):  # outside the morning trip (07:00 - 07:45)
            S.algharb_school_bus_times(route["id"], [{"student_id": self.a["id"], "pickup": "09:00"}])
        with self.assertRaises(UserError):
            S.algharb_school_bus_times(route["id"], [{"student_id": self.a["id"], "pickup": "7h99"}])
        with self.assertRaises(UserError):  # not a rider of this route
            S.algharb_school_bus_times(route["id"], [{"student_id": self.b["id"], "pickup": "07:20"}])
        # Two special trips claiming the same pupils on the same day are refused.
        with self.assertRaises(ValidationError):
            S.algharb_school_route_save({**route, "specials": [
                {**special, "level_ids": []},
                {"direction": "home", "weekdays": "2", "level_ids": [], "start": "13:30", "end": "14:00"}]})
        # A level's own trip wins over the trip for everyone.
        S.algharb_school_route_save({**route, "specials": [
            {**special, "level_ids": []},
            {"direction": "home", "weekdays": "0", "level_ids": [level.id], "start": "18:00", "end": "18:45"}]})
        week = S.algharb_school_bus_week(self.a["id"])["week"]
        self.assertEqual(week[0]["home"]["time"], "18:10")  # 16:50 + 1h30, less 10 min
        # The family's door: made once, shared by brothers and sisters.
        b = Student.browse(self.b["id"])
        b.guardian_id = Student.browse(self.c["id"]).guardian_id
        S.algharb_school_transport_assign(self.b["id"], route["id"], "home")
        S.algharb_school_transport_assign(self.c["id"], route["id"], "home")
        self.assertEqual(b.stop_id, Student.browse(self.c["id"]).stop_id)
        self.assertEqual((b.stop_id.family_id, b.stop_id.name), (b.guardian_id, b.guardian_id.name))
        # Seats are counted per trip and day: a fourth pupil does not fit the bus.
        d = S.algharb_school_student_create({"name": "Dina", "class_id": self.cls["id"], "enrolment_date": "2093-09-01",
                                             "guardian": {"name": "Famille Dina"}})
        with self.assertRaises(UserError):
            S.algharb_school_transport_assign(d["id"], route["id"], mahaj)
        # Moved to another stop: the own time of the old stop is dropped (the afternoon one stays).
        a = Student.browse(self.a["id"])
        S.algharb_school_transport_assign(a.id, route["id"], route["stops"][1]["id"], "to_school")
        self.assertEqual((a.bus_pickup_time, round(a.bus_dropoff_time, 4)), (0.0, round(16 + 40 / 60, 4)))
        # Not riding: the office any time, a removed special trip that ran is kept out of use.
        Run = self.env["algharb.school.run"]
        today = Run._algharb_today(self.env.company)
        a = Student.browse(self.a["id"])
        if a._algharb_bus_trip("home", today.weekday()):
            skips = S.algharb_school_ride_skip(a.id, str(today), "home")
            self.assertEqual([s["direction"] for s in skips], ["home"])
            trip = a._algharb_bus_trip("home", today.weekday())
            self.assertEqual(trip._skips_on(today), {a.id: "school"})
            self.assertEqual(S.algharb_school_ride_skip(a.id, str(today), "home", True), [])
        with self.assertRaises(UserError):
            S.algharb_school_ride_skip(a.id, "2001-01-01", "both")

    def test_bus_day(self):
        """One-day changes (seats of the day checked), the office's view of the day, the bus's delay and arrival time,
        and a family's door placed from their phone."""
        from datetime import timedelta
        S, Student = self.S, self.env["algharb.student"]
        Run = self.env["algharb.school.run"].sudo()
        big = S.algharb_school_bus_save({"name": "Bus D1", "seats": 3})
        small = S.algharb_school_bus_save({"name": "Bus D2", "seats": 1})
        r1 = S.algharb_school_route_save({"name": "Agdal", "bus_id": big["id"], "stops": [
            {"name": "Ibn Sina", "pickup": "07:10", "dropoff": "16:50"}, {"name": "Fal Ould Oumeir", "pickup": "07:25",
                                                                          "dropoff": "17:05"}]})
        r2 = S.algharb_school_route_save({"name": "Souissi", "bus_id": small["id"], "stops": [
            {"name": "Mohammed VI", "pickup": "07:00", "dropoff": "17:00"}]})
        self.env["algharb.school.trip"].search([]).write({"weekdays": "0123456"})  # whatever day the tests run
        S.algharb_school_transport_assign(self.a["id"], r1["id"], r1["stops"][0]["id"])
        S.algharb_school_transport_assign(self.b["id"], r2["id"], r2["stops"][0]["id"])
        today = Run._algharb_today(self.env.company)
        day = today + timedelta(days=2)
        z = r2["stops"][0]["id"]
        with self.assertRaises(UserError):  # Bus D2 has one seat, taken that day
            S.algharb_school_ride_change_save(self.a["id"], str(day), "home", r2["id"], z, "Chez sa grand-mère")
        S.algharb_school_bus_save({**small, "seats": 2})
        [change] = S.algharb_school_ride_change_save(self.a["id"], str(day), "home", r2["id"], z, "Chez sa grand-mère")
        self.assertEqual((change["state"], change["stop"], change["time"]), ("approved", "Mohammed VI", "17:00"))
        a = Student.browse(self.a["id"])
        trip1 = self.env["algharb.school.trip"].browse(r1["trips"][1]["id"])
        trip2 = self.env["algharb.school.trip"].browse(r2["trips"][1]["id"])
        self.assertNotIn(a, trip1._riders_on(day))
        self.assertIn(a, trip2._riders_on(day))
        self.assertIn(a, trip1._riders_on(day + timedelta(days=1)))  # one day only
        self.assertIn(a, self.env["algharb.school.trip"].browse(r1["trips"][0]["id"])._riders_on(day))  # morning unchanged
        view = S.algharb_school_transport_today(str(day))
        row = next(t for t in view["trips"] if t["id"] == trip2.id)
        self.assertEqual((row["riders"], row["moved_in"]), (2, 1))
        self.assertEqual([c["name"] for c in view["changes"]], ["Anas"])
        # A family's request waits for the office; refusing needs a reason.
        asked = Student.browse(self.c["id"])._algharb_ride_change_ask(
            day, "to_school", self.env["algharb.school.route"].browse(r1["id"]),
            self.env["algharb.school.stop"].browse(r1["stops"][1]["id"]), family=True)
        self.assertEqual(asked.state, "requested")
        self.assertIn(asked.id, [r["id"] for r in S.algharb_school_transport_today()["requests"]])
        with self.assertRaises(UserError):
            S.algharb_school_ride_change_decide(asked.id, False, "")
        self.assertEqual(S.algharb_school_ride_change_decide(asked.id, True)["state"], "approved")
        with self.assertRaises(UserError):  # answered once
            S.algharb_school_ride_change_decide(asked.id, False, "Complet")
        # The bus's delay at a stop it passes gives its arrival time at the next ones.
        stops = self.env["algharb.school.stop"].browse([s["id"] for s in r1["stops"]])
        stops[0].write({"latitude": 33.9900, "longitude": -6.8500})
        stops[1].write({"latitude": 33.9700, "longitude": -6.8500})
        run = Run.browse(Run._algharb_crew_start(self.env["algharb.school.bus"].browse(big["id"]), r1["trips"][0]["id"])["id"])
        minutes = run._algharb_minutes(run.started_at)
        if 30 < minutes < 23 * 60:
            stops[0].pickup = (minutes - 5) / 60.0
            stops[1].pickup = (minutes + 10) / 60.0
            run._algharb_add_points([(run.started_at, (33.9901, -6.8500, 10.0), 0.0)])
            self.assertEqual(run.delay_stop_id, stops[0])
            self.assertAlmostEqual(run.delay_min, 5, delta=1.5)
            self.assertAlmostEqual(run._algharb_eta(stops[1], stops[1].pickup), 15, delta=2)
            self.assertEqual(run._algharb_eta(stops[0], stops[0].pickup), 0)  # at the stop
        # A family's door placed from their phone waits for the office.
        S.algharb_school_transport_assign(self.c["id"], r1["id"], "home")
        door = Student.browse(self.c["id"]).stop_id
        with self.assertRaises(UserError):  # not precise enough
            door._algharb_propose_location(33.98, -6.86, 400)
        door._algharb_propose_location(33.98, -6.86, 12)
        self.assertTrue(door.location_consent_at)
        self.assertEqual([d["id"] for d in S.algharb_school_transport_today()["doors"]], [door.id])
        S.algharb_school_stop_location(door.id, True)
        self.assertEqual((round(door.latitude, 2), door.proposed_at), (33.98, False))
