package ma.algharbtech.crew;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** Sends the kept positions of a run to the school's server (POST /api/bus, op "positions"), oldest first. */
final class Uploader {
    enum Result { SENT, NOTHING, OFFLINE, SESSION, FINISHED, BUSY }

    private static final int MAX_BATCHES = 5; // per round: a long time offline empties over a few rounds

    private Uploader() {}

    static Result send(Context context, long run) {
        String base = SecureStore.get(context, "base");
        String token = SecureStore.get(context, "token");
        if (base == null || token == null) return Result.SESSION;
        String lang = SecureStore.prefs(context).getString("lang", "ar");
        PointStore store = PointStore.get(context);
        Result result = Result.NOTHING;
        for (int i = 0; i < MAX_BATCHES; i++) {
            JSONArray points;
            try {
                points = store.pending(run);
            } catch (Exception e) {
                return Result.OFFLINE;
            }
            if (points.length() == 0) return result;
            long top = points.optJSONObject(points.length() - 1).optLong("seq");
            JSONObject reply;
            int status;
            try {
                JSONObject body = new JSONObject();
                body.put("op", "positions");
                body.put("lang", lang);
                body.put("run_id", run);
                body.put("points", points);
                HttpURLConnection http = (HttpURLConnection) new URL(base + "/api/bus").openConnection();
                http.setConnectTimeout(15000);
                http.setReadTimeout(20000);
                http.setRequestMethod("POST");
                http.setDoOutput(true);
                http.setRequestProperty("Content-Type", "application/json");
                http.setRequestProperty("Authorization", "Bearer " + token);
                try (OutputStream out = http.getOutputStream()) {
                    out.write(body.toString().getBytes(StandardCharsets.UTF_8));
                }
                status = http.getResponseCode();
                InputStream in = status >= 400 ? http.getErrorStream() : http.getInputStream();
                reply = in == null ? new JSONObject() : new JSONObject(read(in));
                http.disconnect();
            } catch (Exception e) {
                return Result.OFFLINE;
            }
            if (status == 401 || "session".equals(reply.optString("error"))) return Result.SESSION;
            if (status == 429) return Result.BUSY;
            if (reply.optBoolean("ok")) {
                store.confirm(run, top);
                JSONObject answer = reply.optJSONObject("result");
                if (answer != null && !"running".equals(answer.optString("state", "running"))) {
                    store.forget(run);
                    return Result.FINISHED;
                }
                result = Result.SENT;
            } else if ("refused".equals(reply.optString("error"))) {
                store.forget(run); // not this bus's trip any more: nobody can use these positions
                return Result.FINISHED;
            } else {
                return Result.OFFLINE; // server unavailable: try again later
            }
        }
        return result;
    }

    private static String read(InputStream in) throws IOException {
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        byte[] chunk = new byte[4096];
        int n;
        while ((n = in.read(chunk)) > 0) buffer.write(chunk, 0, n);
        in.close();
        return buffer.toString("UTF-8");
    }
}
