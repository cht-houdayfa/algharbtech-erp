from odoo import SUPERUSER_ID, api

from odoo.addons.algharb_school_ma.lib import bus_plan


def migrate(cr, version):
    """Bus times pupil by pupil.
    - A pupil's own time was a number of minutes added to their stop's time: it becomes the time itself.
    - A pupil's boarding kept one time (the last change): it is now when they got on and when they got off."""
    cr.execute("""
        UPDATE algharb_school_boarding
           SET boarded_at = CASE WHEN state = 'boarded' THEN at END,
               dropped_at = CASE WHEN state = 'dropped' THEN at END,
               boarded_by_id = CASE WHEN state = 'boarded' THEN user_id END,
               dropped_by_id = CASE WHEN state = 'dropped' THEN user_id END
         WHERE boarded_at IS NULL AND dropped_at IS NULL
    """)
    cr.execute("""
        SELECT column_name FROM information_schema.columns
         WHERE table_name = 'algharb_student' AND column_name IN ('bus_pickup_shift', 'bus_dropoff_shift')
    """)
    columns = {row[0] for row in cr.fetchall()}
    if columns != {"bus_pickup_shift", "bus_dropoff_shift"}:
        return
    cr.execute("""
        SELECT id, bus_pickup_shift, bus_dropoff_shift FROM algharb_student
         WHERE COALESCE(bus_pickup_shift, 0) != 0 OR COALESCE(bus_dropoff_shift, 0) != 0
    """)
    rows = cr.fetchall()
    env = api.Environment(cr, SUPERUSER_ID, {"active_test": False})
    for student_id, pickup_shift, dropoff_shift in rows:
        student = env["algharb.student"].browse(student_id)
        values = {}
        for shift, route, stop, direction, field in (
                (pickup_shift, student.route_id, student.stop_id, "to_school", "bus_pickup_time"),
                (dropoff_shift, student.return_route_id, student.return_stop_id, "home", "bus_dropoff_time")):
            if not shift or not route or not stop:
                continue
            main = route._main_trip(direction)
            hours = bus_plan.with_minutes(main._stop_time(stop) if main else None, shift)
            if hours:
                values[field] = hours
        if values:
            student.write(values)
    cr.execute("ALTER TABLE algharb_student DROP COLUMN bus_pickup_shift, DROP COLUMN bus_dropoff_shift")
