from odoo import api, fields, models
from odoo.exceptions import AccessError, UserError

from odoo.addons.algharb_school_ma.lib import geo
from odoo.addons.algharb_school_ma.lib.school import format_time, month_start
from odoo.addons.algharb_school_ma.models.tracking import _iso
from odoo.addons.algharb_school_ma.models.diary_api import week_of


def _ds(value):
    return value.isoformat() if value else None


class AlgharbSchoolParent(models.AbstractModel):
    """The parents' area: each child's school bus each way (route, stop and time, bus and driver) and canteen (plan, allergies, meals
    of the month) and the canteen's menus of the week (read through sudo, limited to the user's own family)."""
    _inherit = "algharb.school.parent"

    @api.model
    def _algharb_trip_block(self, child, direction):
        """The child's bus one way: the route, its stop and time (pick-up in the morning, drop-off in the afternoon)
        on its main trip, the bus of that trip and its crew. The times of each weekday are in the week."""
        route, stop = (child.route_id, child.stop_id) if direction == "to_school" else \
            (child.return_route_id, child.return_stop_id)
        if not route:
            return None
        trip = route._main_trip(direction)
        bus = trip._bus() if trip else route.bus_id
        time = trip._pupil_time(child) if trip else None
        return {"route": route.name, "stop": stop.name or "", "time": format_time(time) if time is not None else "",
                "start": format_time(trip.start) if trip and trip.end > trip.start else "",
                "end": format_time(trip.end) if trip and trip.end > trip.start else "",
                "bus": bus.name or "", "plate": bus.plate or "", "driver": bus.driver or "",
                "driver_phone": bus.driver_phone or "", "attendant": bus.attendant or ""}

    @api.model
    def algharb_parent_services(self, week=None):
        _guardian, children, company = self._algharb_parent()
        day = fields.Date.to_date(week) if week else fields.Date.context_today(self)
        monday, saturday = week_of(day)
        today = fields.Date.context_today(self)
        Student = self.env["algharb.student"].sudo()
        meals = dict(self.env["algharb.school.meal"].sudo()._read_group(
            [("student_id", "in", children.ids), ("date", ">=", month_start(today)), ("date", "<=", today)],
            ["student_id"], ["__count"]))
        rows = []
        for child in children.filtered(lambda c: c.state == "enrolled"):
            trips = {d: self._algharb_trip_block(child, d) for d in ("to_school", "home")}
            rows.append({
                "id": child.id, "name": child.name, "class_name": child.class_id.name or "",
                "transport": {**trips, "waiting": False, "week": child._algharb_bus_week(),
                              "skips": child._algharb_ride_skips(), "changes": child._algharb_ride_changes(),
                              "doors": self._algharb_doors(child)} if any(trips.values())
                else {"to_school": None, "home": None, "waiting": True} if child.transport else None,
                "canteen": {"plan": child.canteen_plan, "meals": meals.get(child, 0)} if child.canteen else None,
                "allergies": child.allergies or "",
            })
        Student = Student.with_company(company)
        return {"week_start": _ds(monday), "week_end": _ds(saturday), "today": _ds(today),
                "skip_minutes": company.algharb_school_ride_skip_minutes,
                "routes": Student._algharb_route_choices(company, _guardian),
                "menus": Student._algharb_menu_rows(monday, saturday), "children": rows,
                "meal_price": company.algharb_school_meal_price, "currency": company.currency_id.name}

    @api.model
    def algharb_parent_bus_live(self):
        """Where each child's bus is today: for each trip the child takes, whether it has started, the bus's last
        position and how far it is from the child's stop (approaching when close), and whether the child boarded or
        was dropped off. Read through sudo, limited to the user's own children."""
        _guardian, children, company = self._algharb_parent()
        Run = self.env["algharb.school.run"].sudo()
        today = Run._algharb_today(company)
        rows = []
        for child in children.filtered(lambda c: c.state == "enrolled"):
            skips = {s["direction"] for s in child._algharb_ride_skips(today) if s["date"] == _ds(today)}
            for direction in ("to_school", "home"):
                trip, stop, change = child._algharb_ride_on(direction, today)
                if not trip or not trip._riders_on(today) & child:
                    continue
                route = trip.route_id
                run = Run.search([("trip_id", "=", trip.id), ("date", "=", today)], limit=1)
                planned = trip._algharb_day_stop(child, today)[1]
                mark = run.boarding_ids.filtered(lambda b, c=child: b.student_id == c)[:1] if run else None
                coords = stop._algharb_coords() if stop else None
                position = run._algharb_position() if run else None
                distance = round(geo.distance_m(position["lat"], position["lon"], *coords)) \
                    if position and coords and run.state == "running" else None
                rows.append({
                    "child_id": child.id, "child_name": child.name, "direction": direction, "route": route.name,
                    "stop": stop.name if stop else "", "stop_lat": coords[0] if coords else None,
                    "stop_lon": coords[1] if coords else None,
                    "start": format_time(trip.start) if trip.end > trip.start else "",
                    "end": format_time(trip.end) if trip.end > trip.start else "",
                    "time": format_time(planned) if planned is not None else "",
                    "changed": bool(change),
                    "eta": run._algharb_eta(stop, planned) if run and stop and (
                        not mark or (direction == "home" and mark.state == "boarded")) else None,
                    "skip": direction in skips,
                    "state": run.state if run else "planned", "bus": (run.bus_id if run else trip._bus()).name or "",
                    "driver_phone": (run.bus_id if run else trip._bus()).driver_phone or "",
                    "position": position if run and run.state == "running" else None,
                    "distance": distance, "approach": geo.approach(distance),
                    "mark": mark.state if mark else None, "mark_at": _iso(mark.at) if mark else None,
                    "boarded_at": _iso(mark.boarded_at) if mark else None,
                    "dropped_at": _iso(mark.dropped_at) if mark else None,
                    "ended_at": _iso(run.ended_at) if run and run.state == "done" else None,
                })
        return {"date": _ds(today), "trips": rows}

    @api.model
    def algharb_parent_ride_skip(self, student_id, date, direction="both", cancel=False):
        """The family says their child will not take the bus on a day (or takes it after all), until shortly before
        the trip leaves; the crew see it on their list."""
        _guardian, children, company = self._algharb_parent()
        child = children.filtered(lambda c: c.id == int(student_id or 0) and c.state == "enrolled")
        if not child:
            raise AccessError(self.env._("This child is not yours."))
        day = fields.Date.to_date(date) if date else None
        if not day:
            raise UserError(self.env._("Choose the day."))
        return child.with_company(company)._algharb_ride_skip(day, direction, cancel=bool(cancel), family=True)

    @api.model
    def _algharb_doors(self, child):
        """The stops at the family's door the child uses, whether the bus knows where they are and whether the
        family's position waits for the office."""
        stops = (child.stop_id | child.return_stop_id).filtered(lambda s: s.family_id == child.guardian_id)
        return [{"stop_id": s.id, "name": s.name, "route": s.route_id.name, "located": bool(s._algharb_coords()),
                 "proposed": bool(s.proposed_at)} for s in stops]

    @api.model
    def _algharb_own_child(self, student_id):
        _guardian, children, company = self._algharb_parent()
        child = children.filtered(lambda c: c.id == int(student_id or 0) and c.state == "enrolled")
        if not child:
            raise AccessError(self.env._("This child is not yours."))
        return child.with_company(company), company

    @api.model
    def algharb_parent_ride_change(self, student_id, date, direction, route_id, stop_id, note=None):
        """The family asks that their child takes another route or stop on a day (the office answers)."""
        child, company = self._algharb_own_child(student_id)
        day = fields.Date.to_date(date) if date else None
        if not day:
            raise UserError(self.env._("Choose the day."))
        Route = self.env["algharb.school.route"].sudo()
        route = Route.browse(int(route_id or 0)).exists()
        stop = route.stop_ids.filtered(lambda s: s.id == int(stop_id or 0)) if route else None
        if not route or route.company_id != company:
            raise UserError(self.env._("Choose the route."))
        child._algharb_ride_change_ask(day, direction, route, stop, note, family=True)
        return child._algharb_ride_changes()

    @api.model
    def algharb_parent_ride_change_cancel(self, student_id, change_id):
        child, _company = self._algharb_own_child(student_id)
        child._algharb_ride_change_cancel(change_id, family=True)
        return child._algharb_ride_changes()

    @api.model
    def algharb_parent_door_location(self, student_id, stop_id, lat=None, lon=None, accuracy=None, consent=False,
                                     clear=False):
        """The family gives the position of their door from their phone, standing there, after agreeing that the
        school keeps it for the bus; the office checks it before the bus uses it. clear: takes back a position not
        checked yet."""
        child, _company = self._algharb_own_child(student_id)
        stop = (child.stop_id | child.return_stop_id).filtered(
            lambda s: s.id == int(stop_id or 0) and s.family_id == child.guardian_id)
        if not stop:
            raise UserError(self.env._("Only a stop at your own door can be placed from your phone."))
        if clear:
            stop._algharb_clear_proposal()
        else:
            if not consent:
                raise UserError(self.env._("Please agree that the school keeps your door's position for the bus."))
            stop._algharb_propose_location(lat, lon, accuracy)
        return self._algharb_doors(child)
