from odoo import api, models


class AlgharbSchoolParent(models.AbstractModel):
    """The parents' area: the family fills in and checks each child's health record, and chooses whether the
    teachers and the bus crew see its alert line."""
    _inherit = "algharb.school.parent"

    @api.model
    def algharb_parent_health(self, student_id):
        child = self._algharb_child(student_id)
        row = child._algharb_health_row()
        row.pop("updated_by", None)
        return row

    @api.model
    def algharb_parent_health_save(self, student_id, vals):
        child = self._algharb_child(student_id)
        return child._algharb_health_write(vals, family=True)
