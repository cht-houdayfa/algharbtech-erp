from odoo import api, fields, models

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
        """The child's bus one way: the route, its stop and time (pick-up in the morning, drop-off in the afternoon),
        the bus of that trip and its crew."""
        route, stop = (child.route_id, child.stop_id) if direction == "to_school" else \
            (child.return_route_id, child.return_stop_id)
        if not route:
            return None
        trip = route.trip_ids.filtered(lambda t: t.direction == direction)[:1]
        bus = trip._bus() if trip else route.bus_id
        time = stop.pickup if direction == "to_school" else stop.dropoff
        return {"route": route.name, "stop": stop.name or "", "time": format_time(time) if time else "",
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
                "transport": {**trips, "waiting": False} if any(trips.values())
                else {"to_school": None, "home": None, "waiting": True} if child.transport else None,
                "canteen": {"plan": child.canteen_plan, "meals": meals.get(child, 0)} if child.canteen else None,
                "allergies": child.allergies or "",
            })
        Student = Student.with_company(company)
        return {"week_start": _ds(monday), "week_end": _ds(saturday), "today": _ds(today),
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
            for direction, route in (("to_school", child.route_id), ("home", child.return_route_id)):
                trip = route.trip_ids.filtered(lambda t, d=direction: t.direction == d)[:1]
                if not trip:
                    continue
                run = Run.search([("trip_id", "=", trip.id), ("date", "=", today)], limit=1)
                stop = Run._algharb_stop_of(child, direction)
                coords = stop._algharb_coords() if stop else None
                position = run._algharb_position() if run else None
                distance = round(geo.distance_m(position["lat"], position["lon"], *coords)) \
                    if position and coords and run.state == "running" else None
                mark = run.boarding_ids.filtered(lambda b, c=child: b.student_id == c)[:1] if run else None
                rows.append({
                    "child_id": child.id, "child_name": child.name, "direction": direction, "route": route.name,
                    "stop": stop.name if stop else "", "stop_lat": coords[0] if coords else None,
                    "stop_lon": coords[1] if coords else None,
                    "start": format_time(trip.start) if trip.end > trip.start else "",
                    "end": format_time(trip.end) if trip.end > trip.start else "",
                    "state": run.state if run else "planned", "bus": (run.bus_id if run else trip._bus()).name or "",
                    "driver_phone": (run.bus_id if run else trip._bus()).driver_phone or "",
                    "position": position if run and run.state == "running" else None,
                    "distance": distance, "approach": geo.approach(distance),
                    "mark": mark.state if mark else None, "mark_at": _iso(mark.at) if mark else None,
                    "ended_at": _iso(run.ended_at) if run and run.state == "done" else None,
                })
        return {"date": _ds(today), "trips": rows}
