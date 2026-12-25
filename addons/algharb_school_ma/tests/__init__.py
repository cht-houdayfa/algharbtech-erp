from . import test_ma_school
from . import test_ma_cash
from . import test_ma_school_import
from . import test_ma_geo
from . import test_ma_massar
from . import test_ma_calendar
from . import test_ma_contract
from . import test_ma_instalments
from . import test_ma_assessment
from . import test_ma_allocation

# Odoo tests need the server; plain `python3 -m unittest` only runs the helpers' tests.
if __name__.startswith("odoo.addons."):
    from . import test_school
    from . import test_year_end
    from . import test_teachers
    from . import test_admission
    from . import test_diary
    from . import test_dashboard
    from . import test_services
    from . import test_import
    from . import test_tracking
    from . import test_observations
    from . import test_competencies
    from . import test_crew_app
    from . import test_exams
    from . import test_covers
    from . import test_conduct
    from . import test_calendar
    from . import test_health
    from . import test_contract
    from . import test_instalments
    from . import test_assessment
    from . import test_allocation
    from . import test_guardians
    from . import test_insurance
    from . import test_credit_note
    from . import test_cash
