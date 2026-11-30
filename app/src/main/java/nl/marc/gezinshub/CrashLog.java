package nl.marc.gezinshub;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;

import java.io.PrintWriter;
import java.io.StringWriter;

/** Bewaart de foutmelding als de app vastloopt, zodat het dashboard die de volgende keer kan tonen. */
final class CrashLog {
    private static final String PREFS = "crashlog";
    private static boolean installed = false;

    static synchronized void install(Context context) {
        if (installed) return;
        installed = true;
        Context app = context.getApplicationContext();
        Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, error) -> {
            try {
                StringWriter sw = new StringWriter();
                error.printStackTrace(new PrintWriter(sw));
                String text = "Gezinshub " + BuildConfig.VERSION_NAME + " · Android " + Build.VERSION.RELEASE
                        + " · " + Build.MANUFACTURER + " " + Build.MODEL + "\n" + sw;
                if (text.length() > 3000) text = text.substring(0, 3000);
                app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("last", text).commit();
            } catch (Throwable ignored) {
            }
            if (previous != null) previous.uncaughtException(thread, error);
        });
    }

    static String takeLast(Context context) {
        SharedPreferences p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String text = p.getString("last", "");
        if (!text.isEmpty()) p.edit().remove("last").apply();
        return text;
    }

    private CrashLog() { }
}
