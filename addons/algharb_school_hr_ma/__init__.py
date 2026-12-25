from . import controllers
from . import models


def _algharb_link_staff(env):
    """The names already typed on buses, the teachers and the crew accounts become employees."""
    env["hr.employee"]._algharb_link_school_staff()
