package ma.algharbtech.crew;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.annotation.SuppressLint;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Follows the bus during a trip, with the screen off or another app open: a foreground service (its notification
 * says the position is being shared) that keeps every position on the phone and sends them every 15 seconds.
 * Positions taken with no signal are sent when the network is back. It stops when the trip ends.
 */
public class TrackerService extends Service implements LocationListener {
    static final String ACTION_START = "ma.algharbtech.crew.START";
    static final String ACTION_STOP = "ma.algharbtech.crew.STOP";
    static final String ACTION_FLUSH = "ma.algharbtech.crew.FLUSH";
    private static final String CHANNEL = "tracking";
    private static final int NOTIFICATION = 1;
    private static final long FIX_MS = 5000;
    private static final long SEND_MS = 15000;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private ExecutorService sender;
    private LocationManager locations;
    private long run;
    private boolean sending;

    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            upload();
            handler.postDelayed(this, SEND_MS);
        }
    };

    static void command(Context context, String action, long run) {
        Intent intent = new Intent(context, TrackerService.class).setAction(action).putExtra("run", run);
        if (ACTION_START.equals(action)) ContextCompat.startForegroundService(context, intent);
        else context.startService(intent);
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        SharedPreferences prefs = SecureStore.prefs(this);
        String action = intent == null ? ACTION_START : intent.getAction();
        if (ACTION_STOP.equals(action)) {
            finish(false);
            return START_NOT_STICKY;
        }
        if (ACTION_FLUSH.equals(action)) {
            if (run != 0) upload();
            else stopSelf();
            return START_STICKY;
        }
        // Started by the app, or restarted by Android after it closed the app: resume the trip kept in prefs.
        long wanted = intent != null ? intent.getLongExtra("run", 0) : prefs.getLong("active_run", 0);
        if (wanted == 0) {
            stopSelf();
            return START_NOT_STICKY;
        }
        boolean fine = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        boolean coarse = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        if (!fine && !coarse) {
            prefs.edit().putString("last_error", "permission").apply();
            stopSelf();
            return START_NOT_STICKY;
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION, notification(prefs), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            } else {
                startForeground(NOTIFICATION, notification(prefs));
            }
        } catch (RuntimeException e) { // e.g. Android refused a location service started from the background
            prefs.edit().putString("last_error", "start").apply();
            stopSelf();
            return START_NOT_STICKY;
        }
        if (run != wanted) {
            run = wanted;
            prefs.edit().putLong("active_run", run).remove("last_error").apply();
            listen(fine);
            handler.removeCallbacks(tick);
            handler.postDelayed(tick, SEND_MS);
        }
        return START_STICKY;
    }

    private Notification notification(SharedPreferences prefs) {
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, prefs.getString("channel", "Trip"), NotificationManager.IMPORTANCE_LOW);
            channel.setShowBadge(false);
            manager.createNotificationChannel(channel);
        }
        Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent tap = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new NotificationCompat.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_bus)
                .setContentTitle(prefs.getString("title", "Algharb Bus"))
                .setContentText(prefs.getString("text", ""))
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setCategory(NotificationCompat.CATEGORY_SERVICE)
                .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
                .setContentIntent(tap)
                .build();
    }

    @SuppressLint("MissingPermission") // checked in onStartCommand
    private void listen(boolean fine) {
        if (locations == null) locations = (LocationManager) getSystemService(LOCATION_SERVICE);
        locations.removeUpdates(this);
        if (fine && locations.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
            locations.requestLocationUpdates(LocationManager.GPS_PROVIDER, FIX_MS, 0f, this, Looper.getMainLooper());
        }
        if (locations.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
            locations.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, FIX_MS * 2, 0f, this, Looper.getMainLooper());
        }
    }

    @Override
    public void onLocationChanged(Location location) {
        if (run == 0) return;
        SharedPreferences prefs = SecureStore.prefs(this);
        // A network fix is far less precise than a recent GPS one: skip it while GPS works.
        long now = System.currentTimeMillis();
        if (!LocationManager.GPS_PROVIDER.equals(location.getProvider())
                && "gps".equals(prefs.getString("fix_provider", "")) && now - prefs.getLong("fix_at", 0) < 30000) {
            return;
        }
        Float accuracy = location.hasAccuracy() ? location.getAccuracy() : null;
        Float speed = location.hasSpeed() ? location.getSpeed() : null;
        PointStore.get(this).add(run, location.getTime() > 0 ? location.getTime() : now,
                location.getLatitude(), location.getLongitude(), accuracy, speed);
        prefs.edit()
                .putLong("fix_at", now)
                .putString("fix_provider", location.getProvider())
                .putFloat("fix_lat", (float) location.getLatitude())
                .putFloat("fix_lon", (float) location.getLongitude())
                .putFloat("fix_accuracy", accuracy == null ? -1f : accuracy)
                .apply();
    }

    @Override
    public void onProviderEnabled(String provider) {
        listen(ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED);
    }

    @Override
    public void onProviderDisabled(String provider) {}

    @Override
    @SuppressWarnings("deprecation") // still abstract before Android 10: without it older phones would crash
    public void onStatusChanged(String provider, int status, android.os.Bundle extras) {}

    private void upload() {
        if (sending || run == 0) return;
        if (sender == null) sender = Executors.newSingleThreadExecutor();
        sending = true;
        final long current = run;
        sender.execute(() -> {
            Uploader.Result result = Uploader.send(this, current);
            handler.post(() -> {
                sending = false;
                SharedPreferences.Editor edit = SecureStore.prefs(this).edit();
                switch (result) {
                    case SENT:
                        edit.putLong("sent_at", System.currentTimeMillis()).remove("last_error").apply();
                        break;
                    case NOTHING:
                        edit.remove("last_error").apply();
                        break;
                    case FINISHED: // the trip was ended (on this phone, another, or by the school)
                        edit.putString("last_error", "finished").apply();
                        if (current == run) finish(false);
                        break;
                    default: // offline, signed out or server busy: positions stay on the phone
                        edit.putString("last_error", result.name().toLowerCase()).apply();
                }
            });
        });
    }

    private void finish(boolean keepRun) {
        handler.removeCallbacks(tick);
        if (locations != null) locations.removeUpdates(this);
        final long last = run;
        run = 0;
        if (!keepRun) SecureStore.prefs(this).edit().remove("active_run").apply();
        if (last != 0) {
            if (sender == null) sender = Executors.newSingleThreadExecutor();
            sender.execute(() -> Uploader.send(this, last)); // the last positions, best effort
        }
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(tick);
        if (locations != null) locations.removeUpdates(this);
        if (sender != null) sender.shutdown();
        super.onDestroy();
    }
}
