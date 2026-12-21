def migrate(cr, version):
    """An announcement may now go to several classes or levels: the one class or level it had becomes its list."""
    cr.execute("""
        SELECT column_name FROM information_schema.columns
         WHERE table_name = 'algharb_school_announcement' AND column_name IN ('class_id', 'level_id')
    """)
    columns = {row[0] for row in cr.fetchall()}
    if "class_id" in columns:
        cr.execute("""
            INSERT INTO algharb_school_announcement_class_rel (announcement_id, class_id)
            SELECT id, class_id FROM algharb_school_announcement WHERE class_id IS NOT NULL
            ON CONFLICT DO NOTHING
        """)
        cr.execute("ALTER TABLE algharb_school_announcement DROP COLUMN class_id")
    if "level_id" in columns:
        cr.execute("""
            INSERT INTO algharb_school_announcement_level_rel (announcement_id, level_id)
            SELECT id, level_id FROM algharb_school_announcement WHERE level_id IS NOT NULL
            ON CONFLICT DO NOTHING
        """)
        cr.execute("ALTER TABLE algharb_school_announcement DROP COLUMN level_id")
