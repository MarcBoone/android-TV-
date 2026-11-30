package nl.marc.gezinshub;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.app.ProgressDialog;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Kijkt online (version.json) of er een nieuwere app is en installeert die na één klik op "Bijwerken".
 */
class Updater {

    private final Activity activity;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newSingleThreadExecutor();

    private boolean busy = false;
    private boolean dialogOpen = false;

    Updater(Activity activity) {
        this.activity = activity;
    }

    /** @param manual true als iemand er zelf om vroeg: dan ook melden dat alles al up-to-date is. */
    void check(boolean manual) {
        if (busy || dialogOpen) return;
        busy = true;
        io.execute(() -> {
            try {
                String json = new String(download(BuildConfig.UPDATE_URL + "?t=" + System.currentTimeMillis()),
                        StandardCharsets.UTF_8);
                JSONObject o = new JSONObject(json);
                int latest = o.getInt("versionCode");
                String name = o.optString("versionName", String.valueOf(latest));
                String apk = new URL(new URL(BuildConfig.UPDATE_URL), o.getString("apk")).toString();
                main.post(() -> {
                    busy = false;
                    if (latest > BuildConfig.VERSION_CODE) offer(name, apk);
                    else if (manual) toast("Gezinsagenda is up-to-date (" + BuildConfig.VERSION_NAME + ")");
                });
            } catch (Exception e) {
                main.post(() -> {
                    busy = false;
                    if (manual) toast("Kon niet op updates controleren");
                });
            }
        });
    }

    void onResume() {
        // Niets te doen: Android regelt de toestemming voor installeren zelf.
    }

    private void offer(String versionName, String apkUrl) {
        if (activity.isFinishing() || dialogOpen) return;
        dialogOpen = true;
        new AlertDialog.Builder(activity)
                .setTitle("Nieuwe versie beschikbaar")
                .setMessage("Gezinsagenda " + versionName + " staat klaar. Bijwerken?")
                .setPositiveButton("Bijwerken", (d, w) -> install(apkUrl))
                .setNegativeButton("Later", null)
                .setOnDismissListener(d -> dialogOpen = false)
                .show();
    }

    private void install(String apkUrl) {
        // Geen eigen controle op "onbekende apps": als die toestemming nog ontbreekt, vraagt Android er
        // zelf om tijdens de installatie. (Het instellingenscherm openen bestaat niet op elke TV.)
        @SuppressWarnings("deprecation")
        ProgressDialog progress = new ProgressDialog(activity);
        progress.setMessage("Nieuwe versie downloaden…");
        progress.setCancelable(false);
        progress.show();

        io.execute(() -> {
            try {
                byte[] apk = download(apkUrl);
                PackageInstaller pi = activity.getPackageManager().getPackageInstaller();
                PackageInstaller.SessionParams params =
                        new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                params.setAppPackageName(activity.getPackageName());
                int id = pi.createSession(params);
                try (PackageInstaller.Session session = pi.openSession(id)) {
                    try (OutputStream out = session.openWrite("gezinshub.apk", 0, apk.length)) {
                        out.write(apk);
                        session.fsync(out);
                    }
                    Intent result = new Intent(activity, InstallResultReceiver.class);
                    int flags = PendingIntent.FLAG_UPDATE_CURRENT;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) flags |= PendingIntent.FLAG_MUTABLE;
                    PendingIntent pending = PendingIntent.getBroadcast(activity, id, result, flags);
                    session.commit(pending.getIntentSender());
                }
                main.post(progress::dismiss);
            } catch (Throwable e) {
                main.post(() -> {
                    progress.dismiss();
                    toast("Bijwerken mislukt: " + e.getMessage());
                });
            }
        });
    }

    private void toast(String msg) {
        Toast.makeText(activity, msg, Toast.LENGTH_LONG).show();
    }

    private static byte[] download(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setUseCaches(false);
        c.setInstanceFollowRedirects(true);
        try {
            if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream buf = new ByteArrayOutputStream();
                byte[] b = new byte[64 * 1024];
                int n;
                while ((n = in.read(b)) > 0) buf.write(b, 0, n);
                return buf.toByteArray();
            }
        } finally {
            c.disconnect();
        }
    }
}
