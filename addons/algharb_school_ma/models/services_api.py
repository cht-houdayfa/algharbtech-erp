from datetime import timedelta

from odoo import api, fields, models
from odoo.exceptions import UserError

from ..lib.school import format_time, month_start, parse_time
from .diary_api import week_of
from .school_api import _date, _ds, _num


def _text(value, limit=120):
    return str(value or "").strip()[:limit]


class AlgharbStudent(models.Model):
    """Web frontend API: school transport (buses, routes and stops, riders) and the canteen (plans, daily meals,
    menus, allergies)."""
    _inherit = "algharb.student"

    # ------------------------------------------------------------------ transport

    @api.model
    def _algharb_trip_row(self, trip):
        bus = trip._bus()
        return {"id": trip.id, "direction": trip.direction, "route_id": trip.route_id.id, "route_name": trip.route_id.name,
                "bus_id": bus.id or None, "bus_name": bus.name or "", "own_bus": bool(trip.bus_id),
                "seats": bus.seats or 0, "riders": len(trip.route_id._riders(trip.direction)),
                "start": format_time(trip.start) if trip.end > trip.start else "",
                "end": format_time(trip.end) if trip.end > trip.start else ""}

    @api.model
    def _algharb_bus_trips(self, bus):
        """The bus's day: every trip it makes (on its routes or lent to another route's trip), earliest first."""
        Trip = self.env["algharb.school.trip"]
        trips = Trip.search([("company_id", "=", bus.company_id.id),
                             "|", ("bus_id", "=", bus.id), "&", ("bus_id", "=", False), ("route_id.bus_id", "=", bus.id)])
        return trips.sorted(lambda t: (t.end <= t.start, t.start, t.route_id.name))

    @api.model
    def _algharb_bus_row(self, bus):
        trips = self._algharb_bus_trips(bus)
        return {"id": bus.id, "name": bus.name, "plate": bus.plate or "", "seats": bus.seats, "driver": bus.driver or "",
                "driver_phone": bus.driver_phone or "", "attendant": bus.attendant or "", "active": bus.active,
                "routes": list(dict.fromkeys(trips.route_id.mapped("name"))),
                "trips": [self._algharb_trip_row(t) for t in trips]}

    @api.model
    def _algharb_route_row(self, route):
        morning, home = route._riders("to_school"), route._riders("home")
        trips = {t.direction: t for t in route.trip_ids}
        return {"id": route.id, "name": route.name, "bus_id": route.bus_id.id or None, "bus_name": route.bus_id.name or "",
                "seats": route.bus_id.seats or 0, "fee": route.fee, "riders": len(morning | home), "active": route.active,
                "driver": route.bus_id.driver or "", "driver_phone": route.bus_id.driver_phone or "",
                "trips": [self._algharb_trip_row(trips[d]) for d in ("to_school", "home") if d in trips],
                "stops": [{"id": s.id, "name": s.name, "pickup": format_time(s.pickup) if s.pickup else "",
                           "dropoff": format_time(s.dropoff) if s.dropoff else "",
                           "riders": len(morning.filtered(lambda r, st=s: r.stop_id == st)),
                           "riders_home": len(home.filtered(lambda r, st=s: r.return_stop_id == st))}
                          for s in route.stop_ids]}

    @api.model
    def _algharb_check_seats(self, trip, extra=0):
        bus = trip._bus()
        riders = len(trip.route_id._riders(trip.direction)) + extra
        if bus and riders > bus.seats:
            raise UserError(self.env._("%(trip)s would carry %(riders)s pupils but %(bus)s has %(seats)s seats.",
                                       trip=trip.display_name, riders=riders, bus=bus.name, seats=bus.seats))

    @api.model
    def algharb_school_transport(self):
        """Buses with their day of trips, routes with their stops, trips and riders, the pupils who take the bus
        without a route yet."""
        self._algharb_check()
        company = self.env.company
        buses = self.env["algharb.school.bus"].with_context(active_test=False).search([("company_id", "=", company.id)])
        routes = self.env["algharb.school.route"].search([("company_id", "=", company.id)])
        enrolled = [("company_id", "=", company.id), ("state", "=", "enrolled")]
        waiting = self.search(enrolled + [("transport", "=", True), ("route_id", "=", False),
                                          ("return_route_id", "=", False)])
        return {"buses": [self._algharb_bus_row(b) for b in buses], "routes": [self._algharb_route_row(r) for r in routes],
                "waiting": [s._algharb_row() for s in waiting], "fee": company.algharb_school_transport_fee,
                "currency": company.currency_id.name,
                "riders": self.search_count(enrolled + ["|", ("route_id", "!=", False), ("return_route_id", "!=", False)])}

    @api.model
    def algharb_school_bus_save(self, vals):
        self._algharb_check()
        name = _text(vals.get("name"), 60)
        if not name:
            raise UserError(self.env._("Give the bus a name, e.g. Bus 1."))
        data = {"name": name, "plate": _text(vals.get("plate"), 20), "driver": _text(vals.get("driver"), 80),
                "driver_phone": _text(vals.get("driver_phone"), 30), "attendant": _text(vals.get("attendant"), 80),
                "seats": int(_num(self.env, vals.get("seats") or 30, self.env._("The number of seats"), 120))}
        Bus = self.env["algharb.school.bus"].with_context(active_test=False)
        if vals.get("id"):
            bus = self._algharb_get("algharb.school.bus", vals["id"])
            trips = self._algharb_bus_trips(bus)
            riders = max([len(t.route_id._riders(t.direction)) for t in trips] or [0])
            if riders > data["seats"]:
                raise UserError(self.env._("A trip of this bus already has %s pupils: keep enough seats.", riders))
            bus.write(data)
        else:
            bus = Bus.create({**data, "company_id": self.env.company.id})
        return self._algharb_bus_row(bus)

    @api.model
    def _algharb_parse_time(self, raw, label, what, trip=False):
        value = parse_time(raw) if raw not in (None, "", False) else 0.0
        if value is None and trip:
            raise UserError(self.env._("%(what)s of the trip %(trip)s is not a time (e.g. 07:15).", what=label, trip=what))
        if value is None:
            raise UserError(self.env._("%(what)s of %(stop)s is not a time (e.g. 07:15).", what=label, stop=what))
        return value

    @api.model
    def algharb_school_route_save(self, vals):
        """Adds or changes a route, its stops in order ([{id?, name, pickup, dropoff}]; a stop left out is removed and
        its pupils keep the route without a stop) and its two trips ([{direction, bus_id, start, end}]: a trip's own
        bus and times; empty times are taken from the stops)."""
        self._algharb_check()
        name = _text(vals.get("name"), 60)
        if not name:
            raise UserError(self.env._("Give the route a name, e.g. Maârif – Racine."))
        bus = self._algharb_get("algharb.school.bus", vals["bus_id"]) if vals.get("bus_id") else self.env["algharb.school.bus"]
        data = {"name": name, "bus_id": bus.id or False,
                "fee": _num(self.env, vals.get("fee") or 0, self.env._("The monthly fee"))}
        Route = self.env["algharb.school.route"]
        route = self._algharb_get("algharb.school.route", vals["id"]) if vals.get("id") else Route
        if Route.search_count([("company_id", "=", self.env.company.id), ("name", "=", name), ("id", "!=", route.id or 0)]):
            raise UserError(self.env._("This route already exists."))
        stops = []
        labels = {"pickup": self.env._("The pick-up time")}
        labels["dropoff"] = self.env._("The drop-off time")
        for i, stop in enumerate(vals.get("stops") or []):
            stop_name = _text(stop.get("name"), 80)
            if not stop_name:
                continue
            times = {key: self._algharb_parse_time(stop.get(key), label, stop_name) for key, label in labels.items()}
            stops.append({"id": int(stop.get("id") or 0), "name": stop_name, "sequence": (i + 1) * 10, **times})
        trip_vals = {}
        directions = dict(self.env["algharb.school.trip"]._fields["direction"]._description_selection(self.env))
        for trip in vals.get("trips") or []:
            direction = trip.get("direction")
            if direction not in directions:
                continue
            trip_bus = self._algharb_get("algharb.school.bus", trip["bus_id"]) if trip.get("bus_id") else None
            trip_vals[direction] = {
                "bus_id": trip_bus.id if trip_bus and trip_bus != bus else False,
                "start": self._algharb_parse_time(trip.get("start"), self.env._("The departure time"), directions[direction], True),
                "end": self._algharb_parse_time(trip.get("end"), self.env._("The arrival time"), directions[direction], True)}
        if route:
            route.write(data)
        else:
            route = Route.create({**data, "company_id": self.env.company.id})
        keep = set()
        Stop = self.env["algharb.school.stop"]
        for stop in stops:
            sid = stop.pop("id")
            record = route.stop_ids.filtered(lambda s, i=sid: s.id == i)
            if record:
                record.write(stop)
            else:
                record = Stop.create({**stop, "route_id": route.id})
            keep.add(record.id)
        removed = route.stop_ids.filtered(lambda s: s.id not in keep)
        self.search([("stop_id", "in", removed.ids)]).write({"stop_id": False})
        self.search([("return_stop_id", "in", removed.ids)]).write({"return_stop_id": False})
        removed.unlink()
        for trip in route.trip_ids:
            values = trip_vals.get(trip.direction)
            if values is None:
                values = {} if trip.end > trip.start else dict(zip(("start", "end"), route._default_times(trip.direction)))
            elif not values["start"] and not values["end"]:
                values.update(zip(("start", "end"), route._default_times(trip.direction)))
            if values:
                trip.write(values)
            self._algharb_check_seats(trip)
        return self._algharb_route_row(route)

    @api.model
    def algharb_school_route_archive(self, route_id):
        """Archives a route; its pupils keep the transport option and wait for another route."""
        self._algharb_check()
        route = self._algharb_get("algharb.school.route", route_id)
        route.student_ids.write({"route_id": False, "stop_id": False})
        route.return_student_ids.write({"return_route_id": False, "return_stop_id": False})
        route.active = False
        return True

    @api.model
    def algharb_school_route_detail(self, route_id):
        """The riders of a route by stop and direction, for the driver's lists."""
        self._algharb_check()
        route = self.env["algharb.school.route"].with_context(active_test=False).browse(int(route_id or 0)).exists()
        if not route or route.company_id != self.env.company:
            raise UserError(self.env._("This record no longer exists."))
        morning, home = route._riders("to_school"), route._riders("home")
        riders = (morning | home).sorted(lambda s: (
            (s.stop_id if s in morning else s.return_stop_id).sequence if (s.stop_id if s in morning else s.return_stop_id)
            else 10**6, s.name))
        row = self._algharb_route_row(route)
        row["bus"] = self._algharb_bus_row(route.bus_id) if route.bus_id else None
        row["pupils"] = [{**s._algharb_row(), "guardian_email": s.guardian_id.email or "",
                          "to_school": s in morning, "home": s in home,
                          "address": ", ".join(filter(None, [s.guardian_id.street, s.guardian_id.city]))} for s in riders]
        row["school"] = self.env.company.name
        row["candidates"] = [{"id": s.id, "name": s.name, "class_name": s.class_id.name or ""} for s in self.search([
            ("company_id", "=", self.env.company.id), ("state", "=", "enrolled"), ("route_id", "!=", route.id),
            ("return_route_id", "!=", route.id)])]
        return row

    @api.model
    def algharb_school_transport_assign(self, student_id, route_id=None, stop_id=None, direction="both"):
        """Puts a pupil on a route (and stop) for the morning trip, the afternoon trip or both, checking the seats of
        each trip's bus. No route takes the pupil off that trip; with neither trip left, off the bus."""
        self._algharb_check()
        student = self._algharb_get("algharb.student", student_id)
        if direction not in ("both", "to_school", "home"):
            raise UserError(self.env._("Choose the trip: morning, afternoon or both."))
        ways = ("to_school", "home") if direction == "both" else (direction,)
        fields_of = {"to_school": ("route_id", "stop_id"), "home": ("return_route_id", "return_stop_id")}
        values = {}
        if not route_id:
            for way in ways:
                values.update(dict.fromkeys(fields_of[way], False))
        else:
            route = self._algharb_get("algharb.school.route", route_id)
            stop = route.stop_ids.filtered(lambda s: s.id == int(stop_id or 0))
            if stop_id and not stop:
                raise UserError(self.env._("The stop is not on this route."))
            for way in ways:
                route_field, stop_field = fields_of[way]
                trip = route.trip_ids.filtered(lambda t, w=way: t.direction == w)
                if trip and student[route_field] != route:
                    self._algharb_check_seats(trip, 1 if student.state == "enrolled" else 0)
                values.update({route_field: route.id, stop_field: stop.id or False})
        student.write(values)
        student.transport = bool(student.route_id or student.return_route_id)
        return student._algharb_row()

    # ------------------------------------------------------------------ canteen

    @api.model
    def _algharb_menu_rows(self, start, end):
        menus = {m.date: m for m in self.env["algharb.school.menu"].search([
            ("company_id", "=", self.env.company.id), ("date", ">=", start), ("date", "<=", end)])}
        rows, day = [], start
        while day <= end:
            m = menus.get(day)
            rows.append({"date": _ds(day), "starter": m.starter or "" if m else "", "main": m.main or "" if m else "",
                         "dessert": m.dessert or "" if m else "", "note": m.note or "" if m else ""})
            day += timedelta(days=1)
        return rows

    @api.model
    def algharb_school_canteen(self, date=None):
        """The canteen on a day: its pupils (monthly subscribers and per-meal pupils) with their allergies and who
        ate; the menus of the week; this month's meals per pupil on the per-meal plan; the prices."""
        self._algharb_check()
        company = self.env.company
        day = _date(self.env, date, self.env._("The date")) if date else fields.Date.context_today(self)
        pupils = self.search([("company_id", "=", company.id), ("state", "=", "enrolled"), ("canteen", "=", True)])
        meals = self.env["algharb.school.meal"].search([("student_id", "in", pupils.ids), ("date", "=", day)])
        ate = set(meals.student_id.ids)
        first = month_start(day)
        month_meals = dict(self.env["algharb.school.meal"]._read_group(
            [("student_id", "in", pupils.ids), ("date", ">=", first), ("date", "<=", day)], ["student_id"], ["__count"]))
        monday, saturday = week_of(day)
        return {
            "date": _ds(day), "week_start": _ds(monday), "week_end": _ds(saturday),
            "pupils": [{**p._algharb_row(), "ate": p.id in ate, "month_meals": month_meals.get(p, 0)}
                       for p in pupils.sorted(lambda p: (p.class_id.name or "", p.name))],
            "taken": bool(meals), "menus": self._algharb_menu_rows(monday, saturday),
            "fee": company.algharb_school_canteen_fee, "meal_price": company.algharb_school_meal_price,
            "currency": company.currency_id.name,
            "allergies": len(pupils.filtered("allergies")),
            "candidates": [{"id": s.id, "name": s.name, "class_name": s.class_id.name or ""} for s in self.search([
                ("company_id", "=", company.id), ("state", "=", "enrolled"), ("canteen", "=", False)])],
        }

    @api.model
    def algharb_school_meals_save(self, date, student_ids):
        """Who ate at the canteen on a day (replaces that day's list). Only canteen pupils can be listed."""
        self._algharb_check()
        day = _date(self.env, date, self.env._("The date"), True)
        if day > fields.Date.context_today(self):
            raise UserError(self.env._("Meals are recorded on the day or after, not ahead."))
        off = self.env["algharb.school.calendar"]._algharb_closed_on(day, self.env["algharb.school.level"])
        if off and student_ids:
            raise UserError(self.env._("No school on that day (%s): the canteen is closed.", off))
        pupils = self.search([("company_id", "=", self.env.company.id), ("canteen", "=", True),
                              ("id", "in", [int(i) for i in student_ids or []])])
        Meal = self.env["algharb.school.meal"]
        Meal.search([("company_id", "=", self.env.company.id), ("date", "=", day)]).unlink()
        Meal.create([{"student_id": p.id, "date": day} for p in pupils])
        return {"date": _ds(day), "count": len(pupils)}

    @api.model
    def algharb_school_menu_save(self, vals):
        self._algharb_check()
        day = _date(self.env, vals.get("date"), self.env._("The date"), True)
        data = {k: _text(vals.get(k), 120) for k in ("starter", "main", "dessert", "note")}
        Menu = self.env["algharb.school.menu"]
        menu = Menu.search([("company_id", "=", self.env.company.id), ("date", "=", day)], limit=1)
        if not any(data.values()):
            menu.unlink()
            return {"date": _ds(day), "removed": True}
        if menu:
            menu.write(data)
        else:
            Menu.create({**data, "date": day, "company_id": self.env.company.id})
        return {"date": _ds(day), "removed": False}

    @api.model
    def algharb_school_canteen_assign(self, student_id, plan, allergies=None):
        """plan: none (no canteen), month (monthly subscription) or meal (billed per meal)."""
        self._algharb_check()
        student = self._algharb_get("algharb.student", student_id)
        if plan not in ("none", "month", "meal"):
            raise UserError(self.env._("Choose the canteen plan."))
        data = {"canteen": plan != "none"}
        if plan != "none":
            data["canteen_plan"] = plan
        if allergies is not None:
            data["allergies"] = _text(allergies, 200)
        student.write(data)
        return student._algharb_row()

    @api.model
    def algharb_school_canteen_settings(self, canteen_fee=None, meal_price=None):
        self._algharb_check(manager=True)
        company = self.env.company.sudo()
        if canteen_fee is not None:
            company.algharb_school_canteen_fee = _num(self.env, canteen_fee or 0, self.env._("The canteen fee"))
        if meal_price is not None:
            company.algharb_school_meal_price = _num(self.env, meal_price or 0, self.env._("The meal price"))
        return {"fee": company.algharb_school_canteen_fee, "meal_price": company.algharb_school_meal_price}
