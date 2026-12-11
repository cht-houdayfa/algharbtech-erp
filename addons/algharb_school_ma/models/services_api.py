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
    def _algharb_bus_row(self, bus):
        return {"id": bus.id, "name": bus.name, "plate": bus.plate or "", "seats": bus.seats, "driver": bus.driver or "",
                "driver_phone": bus.driver_phone or "", "attendant": bus.attendant or "", "active": bus.active,
                "routes": [r.name for r in bus.route_ids]}

    @api.model
    def _algharb_route_row(self, route):
        riders = route.student_ids.filtered(lambda s: s.state == "enrolled")
        return {"id": route.id, "name": route.name, "bus_id": route.bus_id.id or None, "bus_name": route.bus_id.name or "",
                "seats": route.bus_id.seats or 0, "fee": route.fee, "riders": len(riders), "active": route.active,
                "driver": route.bus_id.driver or "", "driver_phone": route.bus_id.driver_phone or "",
                "stops": [{"id": s.id, "name": s.name, "pickup": format_time(s.pickup) if s.pickup else "",
                           "dropoff": format_time(s.dropoff) if s.dropoff else "",
                           "riders": len(riders.filtered(lambda r, st=s: r.stop_id == st))} for s in route.stop_ids]}

    @api.model
    def algharb_school_transport(self):
        """Buses, routes with their stops and riders, the pupils who take the bus without a route yet."""
        self._algharb_check()
        company = self.env.company
        buses = self.env["algharb.school.bus"].with_context(active_test=False).search([("company_id", "=", company.id)])
        routes = self.env["algharb.school.route"].search([("company_id", "=", company.id)])
        waiting = self.search([("company_id", "=", company.id), ("state", "=", "enrolled"), ("transport", "=", True),
                               ("route_id", "=", False)])
        return {"buses": [self._algharb_bus_row(b) for b in buses], "routes": [self._algharb_route_row(r) for r in routes],
                "waiting": [s._algharb_row() for s in waiting], "fee": company.algharb_school_transport_fee,
                "currency": company.currency_id.name,
                "riders": self.search_count([("company_id", "=", company.id), ("state", "=", "enrolled"),
                                             ("route_id", "!=", False)])}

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
            riders = max([len(r.student_ids.filtered(lambda s: s.state == "enrolled")) for r in bus.route_ids] or [0])
            if riders > data["seats"]:
                raise UserError(self.env._("A route of this bus already has %s pupils: keep enough seats.", riders))
            bus.write(data)
        else:
            bus = Bus.create({**data, "company_id": self.env.company.id})
        return self._algharb_bus_row(bus)

    @api.model
    def algharb_school_route_save(self, vals):
        """Adds or changes a route and its stops, in order: [{id?, name, pickup, dropoff}]. A stop left out is removed
        (its pupils keep the route without a stop)."""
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
        if bus and route and len(route.student_ids.filtered(lambda s: s.state == "enrolled")) > bus.seats:
            raise UserError(self.env._("The route has more pupils than the bus has seats."))
        stops = []
        for i, stop in enumerate(vals.get("stops") or []):
            stop_name = _text(stop.get("name"), 80)
            if not stop_name:
                continue
            times = {}
            labels = {"pickup": self.env._("The pick-up time")}
            labels["dropoff"] = self.env._("The drop-off time")
            for key, label in labels.items():
                raw = stop.get(key)
                value = parse_time(raw) if raw not in (None, "", False) else 0.0
                if value is None:
                    raise UserError(self.env._("%(what)s of %(stop)s is not a time (e.g. 07:15).", what=label, stop=stop_name))
                times[key] = value
            stops.append({"id": int(stop.get("id") or 0), "name": stop_name, "sequence": (i + 1) * 10, **times})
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
        removed.unlink()
        return self._algharb_route_row(route)

    @api.model
    def algharb_school_route_archive(self, route_id):
        """Archives a route; its pupils keep the transport option and wait for another route."""
        self._algharb_check()
        route = self._algharb_get("algharb.school.route", route_id)
        route.student_ids.write({"route_id": False, "stop_id": False})
        route.active = False
        return True

    @api.model
    def algharb_school_route_detail(self, route_id):
        """The riders of a route by stop, for the driver's list."""
        self._algharb_check()
        route = self.env["algharb.school.route"].with_context(active_test=False).browse(int(route_id or 0)).exists()
        if not route or route.company_id != self.env.company:
            raise UserError(self.env._("This record no longer exists."))
        riders = route.student_ids.filtered(lambda s: s.state == "enrolled").sorted(
            lambda s: (s.stop_id.sequence if s.stop_id else 10**6, s.name))
        row = self._algharb_route_row(route)
        row["bus"] = self._algharb_bus_row(route.bus_id) if route.bus_id else None
        row["pupils"] = [{**s._algharb_row(), "guardian_email": s.guardian_id.email or "",
                          "address": ", ".join(filter(None, [s.guardian_id.street, s.guardian_id.city]))} for s in riders]
        row["school"] = self.env.company.name
        row["candidates"] = [{"id": s.id, "name": s.name, "class_name": s.class_id.name or ""} for s in self.search([
            ("company_id", "=", self.env.company.id), ("state", "=", "enrolled"), ("route_id", "!=", route.id)])]
        return row

    @api.model
    def algharb_school_transport_assign(self, student_id, route_id=None, stop_id=None):
        """Puts a pupil on a route (and stop), checking the bus's seats; no route takes the pupil off the bus."""
        self._algharb_check()
        student = self._algharb_get("algharb.student", student_id)
        if not route_id:
            student.write({"route_id": False, "stop_id": False, "transport": False})
            return student._algharb_row()
        route = self._algharb_get("algharb.school.route", route_id)
        stop = route.stop_ids.filtered(lambda s: s.id == int(stop_id or 0))
        if stop_id and not stop:
            raise UserError(self.env._("The stop is not on this route."))
        riders = route.student_ids.filtered(lambda s: s.state == "enrolled") - student
        if route.bus_id and len(riders) >= route.bus_id.seats:
            raise UserError(self.env._("The bus of this route is full (%s seats).", route.bus_id.seats))
        student.write({"route_id": route.id, "stop_id": stop.id or False, "transport": True})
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
