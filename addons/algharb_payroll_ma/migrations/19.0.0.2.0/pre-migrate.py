"""The gross salary became computed from its elements: keep existing payslips'
gross by moving it to the new base salary before the module update."""


def migrate(cr, version):
    cr.execute("ALTER TABLE algharb_payslip ADD COLUMN IF NOT EXISTS base_salary numeric")
    cr.execute("UPDATE algharb_payslip SET base_salary = gross WHERE base_salary IS NULL")
