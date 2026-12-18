def migrate(cr, version):
    """A route may now have several trips each way (special days and levels): the one-trip-each-way rule goes, and
    the trips there were become the routes' main trips, running every school day."""
    cr.execute("ALTER TABLE algharb_school_trip DROP CONSTRAINT IF EXISTS algharb_school_trip_direction_uniq")
    cr.execute("""
        SELECT 1 FROM information_schema.columns WHERE table_name = 'algharb_school_trip' AND column_name = 'is_main'
    """)
    if not cr.fetchone():
        cr.execute("ALTER TABLE algharb_school_trip ADD COLUMN is_main boolean, ADD COLUMN weekdays varchar")
    cr.execute("UPDATE algharb_school_trip SET is_main = TRUE, weekdays = '012345' WHERE is_main IS NULL")
