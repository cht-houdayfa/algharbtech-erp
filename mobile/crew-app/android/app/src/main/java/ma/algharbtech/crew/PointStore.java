package ma.algharbtech.crew;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Positions taken during a trip, kept on the phone until the school's server confirms it has them. Each has an
 * increasing number (the time it was taken, in milliseconds), so a batch sent twice is only counted once.
 */
final class PointStore extends SQLiteOpenHelper {
    static final int BATCH = 200;                       // the server takes at most this many at once
    private static final long KEEP_MS = 2L * 24 * 3600 * 1000; // older positions are of no use to anyone

    private static PointStore instance;

    static synchronized PointStore get(Context context) {
        if (instance == null) instance = new PointStore(context.getApplicationContext());
        return instance;
    }

    private PointStore(Context context) {
        super(context, "crew_points.db", null, 1);
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE point (seq INTEGER PRIMARY KEY, run INTEGER NOT NULL, at REAL NOT NULL, "
                + "lat REAL NOT NULL, lon REAL NOT NULL, accuracy REAL, speed REAL)");
        db.execSQL("CREATE INDEX point_run ON point (run, seq)");
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {}

    /** Keeps a position; returns its number. */
    synchronized long add(long run, long atMs, double lat, double lon, Float accuracy, Float speed) {
        SQLiteDatabase db = getWritableDatabase();
        long seq = atMs;
        try (Cursor c = db.rawQuery("SELECT MAX(seq) FROM point", null)) {
            if (c.moveToFirst() && !c.isNull(0)) seq = Math.max(seq, c.getLong(0) + 1);
        }
        ContentValues v = new ContentValues();
        v.put("seq", seq);
        v.put("run", run);
        v.put("at", atMs / 1000.0);
        v.put("lat", lat);
        v.put("lon", lon);
        if (accuracy != null) v.put("accuracy", accuracy);
        if (speed != null) v.put("speed", speed);
        db.insert("point", null, v);
        db.delete("point", "at < ?", new String[]{String.valueOf((System.currentTimeMillis() - KEEP_MS) / 1000.0)});
        return seq;
    }

    /** The oldest positions of a run not yet confirmed, as the server expects them. */
    synchronized JSONArray pending(long run) throws JSONException {
        JSONArray out = new JSONArray();
        try (Cursor c = getReadableDatabase().rawQuery(
                "SELECT seq, at, lat, lon, accuracy, speed FROM point WHERE run = ? ORDER BY seq LIMIT " + BATCH,
                new String[]{String.valueOf(run)})) {
            while (c.moveToNext()) {
                JSONObject p = new JSONObject();
                p.put("seq", c.getLong(0));
                p.put("at", c.getDouble(1));
                p.put("lat", c.getDouble(2));
                p.put("lon", c.getDouble(3));
                p.put("accuracy", c.isNull(4) ? JSONObject.NULL : c.getDouble(4));
                p.put("speed", c.isNull(5) ? JSONObject.NULL : c.getDouble(5));
                out.put(p);
            }
        }
        return out;
    }

    /** The server has the run's positions up to this number. */
    synchronized void confirm(long run, long upToSeq) {
        getWritableDatabase().delete("point", "run = ? AND seq <= ?", new String[]{String.valueOf(run), String.valueOf(upToSeq)});
    }

    synchronized void forget(long run) {
        getWritableDatabase().delete("point", "run = ?", new String[]{String.valueOf(run)});
    }

    synchronized int count(long run) {
        try (Cursor c = getReadableDatabase().rawQuery("SELECT COUNT(*) FROM point WHERE run = ?", new String[]{String.valueOf(run)})) {
            return c.moveToFirst() ? c.getInt(0) : 0;
        }
    }
}
