package ma.algharbtech.crew;

import android.Manifest;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/** The app's screens talk to the phone through this: the saved session, and the trip's position tracking. */
@CapacitorPlugin(
        name = "CrewTracker",
        permissions = {
                @Permission(alias = "location", strings = {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}),
                @Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS}),
        })
public class CrewTrackerPlugin extends Plugin {

    @PluginMethod
    public void getSession(PluginCall call) {
        JSObject out = new JSObject();
        out.put("base", SecureStore.get(getContext(), "base"));
        out.put("token", SecureStore.get(getContext(), "token"));
        out.put("lang", SecureStore.prefs(getContext()).getString("lang", null));
        call.resolve(out);
    }

    @PluginMethod
    public void setSession(PluginCall call) {
        if (call.hasOption("base")) SecureStore.put(getContext(), "base", call.getString("base"));
        if (call.hasOption("token")) SecureStore.put(getContext(), "token", call.getString("token"));
        if (call.hasOption("lang")) SecureStore.prefs(getContext()).edit().putString("lang", call.getString("lang")).apply();
        call.resolve();
    }

    /** Starts sharing the bus's position for a trip, asking for the location permission first if needed. */
    @PluginMethod
    public void start(PluginCall call) {
        if (!call.hasOption("runId")) {
            call.reject("runId is required");
            return;
        }
        if (getPermissionState("location") != PermissionState.GRANTED) {
            String[] aliases = Build.VERSION.SDK_INT >= 33 ? new String[]{"location", "notifications"} : new String[]{"location"};
            requestPermissionForAliases(aliases, call, "permissionsAnswered");
            return;
        }
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") == PermissionState.PROMPT) {
            requestPermissionForAlias("notifications", call, "permissionsAnswered");
            return;
        }
        begin(call);
    }

    @PermissionCallback
    private void permissionsAnswered(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) {
            JSObject out = new JSObject();
            out.put("started", false);
            out.put("reason", "permission");
            call.resolve(out);
            return;
        }
        begin(call); // without the notification permission the trip is still followed; the notice is just hidden
    }

    private void begin(PluginCall call) {
        long run = call.getLong("runId", 0L);
        SecureStore.prefs(getContext()).edit()
                .putString("title", call.getString("title", "Algharb Bus"))
                .putString("text", call.getString("text", ""))
                .putString("channel", call.getString("channel", "Trip"))
                .putLong("active_run", run)
                .remove("last_error")
                .apply();
        TrackerService.command(getContext(), TrackerService.ACTION_START, run);
        JSObject out = new JSObject();
        out.put("started", true);
        call.resolve(out);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        TrackerService.command(getContext(), TrackerService.ACTION_STOP, 0);
        call.resolve();
    }

    /** Sends the kept positions now (before ending a trip, or when the network is back). */
    @PluginMethod
    public void flush(PluginCall call) {
        long run = SecureStore.prefs(getContext()).getLong("active_run", 0);
        if (run != 0) TrackerService.command(getContext(), TrackerService.ACTION_FLUSH, run);
        call.resolve();
    }

    @PluginMethod
    public void status(PluginCall call) {
        SharedPreferences prefs = SecureStore.prefs(getContext());
        long run = prefs.getLong("active_run", 0);
        JSObject out = new JSObject();
        out.put("runId", run == 0 ? null : run);
        out.put("pending", run == 0 ? 0 : PointStore.get(getContext()).count(run));
        out.put("fixAt", prefs.getLong("fix_at", 0));
        out.put("lat", prefs.contains("fix_lat") ? (double) prefs.getFloat("fix_lat", 0) : null);
        out.put("lon", prefs.contains("fix_lon") ? (double) prefs.getFloat("fix_lon", 0) : null);
        float accuracy = prefs.getFloat("fix_accuracy", -1f);
        out.put("accuracy", accuracy < 0 ? null : Math.round(accuracy));
        out.put("sentAt", prefs.getLong("sent_at", 0));
        out.put("error", prefs.getString("last_error", null));
        out.put("permission", getPermissionState("location").toString());
        call.resolve(out);
    }

    /** Opens the app's page in the phone's settings (to allow the location after refusing it). */
    @PluginMethod
    public void openSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getContext().getPackageName(), null));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }
}
