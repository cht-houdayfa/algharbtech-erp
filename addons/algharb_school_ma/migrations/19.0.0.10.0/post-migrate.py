from odoo import SUPERUSER_ID, api
from odoo.exceptions import ValidationError


def migrate(cr, version):
    """Routes made before trips get their morning and afternoon trips (times from their stops, left empty where the bus is already on another trip then), and their pupils
    ride the same route both ways."""
    env = api.Environment(cr, SUPERUSER_ID, {})
    Trip = env["algharb.school.trip"]
    for route in env["algharb.school.route"].with_context(active_test=False).search([]):
        for direction in ("to_school", "home"):
            if not route.trip_ids.filtered(lambda t, d=direction: t.direction == d):
                trip = Trip.create({"route_id": route.id, "direction": direction})
                start, end = route._default_times(direction)
                try:
                    with cr.savepoint():
                        trip.write({"start": start, "end": end})
                except ValidationError:
                    pass  # the bus already runs another route then: the school sets this trip's bus or times

    cr.execute("""UPDATE algharb_student SET return_route_id = route_id, return_stop_id = stop_id
                   WHERE route_id IS NOT NULL AND return_route_id IS NULL""")
