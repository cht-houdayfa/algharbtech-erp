from odoo import api, fields, models

from odoo.addons.algharb_school_ma.lib.school import format_time, month_start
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
