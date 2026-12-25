from odoo import SUPERUSER_ID, api

from odoo.addons.algharb_school_ma.lib.privacy import without


def migrate(cr, version):
    """The health details of accepted applications were copied into the pupil's note, which teachers can read: move
    them to the health record (office and family only) and keep them once."""
    env = api.Environment(cr, SUPERUSER_ID, {})
    apps = env["algharb.school.application"].search(
        [("state", "=", "accepted"), ("student_id", "!=", False), ("needs", "!=", False)])
    Health = env["algharb.school.health"]
    for app in apps:
        pupil = app.student_id
        record = Health.search([("student_id", "=", pupil.id)], limit=1)
        if record:
            record.special_needs = app.needs
        else:
            Health.create({"student_id": pupil.id, "special_needs": app.needs})
        if pupil.note:
            pupil.note = without(pupil.note, app.needs) or False
        app.needs = False
