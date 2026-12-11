from odoo import api, fields, models

from odoo.addons.algharb_school_ma.lib.school import format_time, month_start
from odoo.addons.algharb_school_ma.models.diary_api import week_of


def _ds(value):
    return value.isoformat() if value else None


class AlgharbSchoolParent(models.AbstractModel):
    """The parents' area: each child's school bus (route, stop and times, driver) and canteen (plan, allergies, meals
    of the month) and the canteen's menus of the week (read through sudo, limited to the user's own family)."""
    _inherit = "algharb.school.parent"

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
            route, stop, bus = child.route_id, child.stop_id, child.route_id.bus_id
            rows.append({
                "id": child.id, "name": child.name, "class_name": child.class_id.name or "",
                "transport": {"route": route.name, "stop": stop.name or "",
                              "pickup": format_time(stop.pickup) if stop.pickup else "",
                              "dropoff": format_time(stop.dropoff) if stop.dropoff else "",
                              "bus": bus.name or "", "plate": bus.plate or "", "driver": bus.driver or "",
                              "driver_phone": bus.driver_phone or "", "attendant": bus.attendant or ""}
                if route else {"waiting": True} if child.transport else None,
                "canteen": {"plan": child.canteen_plan, "meals": meals.get(child, 0)} if child.canteen else None,
                "allergies": child.allergies or "",
            })
        Student = Student.with_company(company)
        return {"week_start": _ds(monday), "week_end": _ds(saturday), "today": _ds(today),
                "menus": Student._algharb_menu_rows(monday, saturday), "children": rows,
                "meal_price": company.algharb_school_meal_price, "currency": company.currency_id.name}
