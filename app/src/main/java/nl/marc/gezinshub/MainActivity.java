package nl.marc.gezinshub;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Toont het online dashboard schermvullend. Alles wat je op het scherm ziet komt van de website,
 * dus wijzigingen daar staan direct op de TV. De app zelf houdt alleen zichzelf up-to-date.
 */
public class MainActivity extends Activity {

    /** Dashboard opnieuw laden als de app langer dan dit op de achtergrond stond. */
    private static final long RELOAD_AFTER_MS = 5L * 60L * 1000L;
    /** Bij geen internet: zo vaak opnieuw proberen. */
    private static final long RETRY_MS = 30L * 1000L;
    /** Zo vaak op updates controleren terwijl de app openstaat. */
    private static final long UPDATE_CHECK_MS = 6L * 60L * 60L * 1000L;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService net = Executors.newFixedThreadPool(3);
    private WebView web;
    private Updater updater;
    private SetupServer setup;
    private long lastLoad = 0;
    private boolean showingOffline = false;

    private final Runnable retry = () -> loadDashboard();
    private final Runnable periodicUpdateCheck = new Runnable() {
        @Override public void run() {
            updater.check(false);
            main.postDelayed(this, UPDATE_CHECK_MS);
        }
    };

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        CrashLog.install(this);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        updater = new Updater(this);
        setup = new SetupServer(this, () -> main.post(() ->
                web.evaluateJavascript("window.__hubConfigChanged && window.__hubConfigChanged()", null)));

        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        // Altijd de nieuwste versie van het dashboard ophalen (geen verouderde kopie uit de cache).
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        // Lettergrootte niet laten meeschalen met de systeeminstelling: het dashboard regelt de schaal zelf.
        s.setTextZoom(100);
        s.setUseWideViewPort(false);
        s.setSupportZoom(false);
        s.setUserAgentString(s.getUserAgentString() + " Gezinshub/" + BuildConfig.VERSION_NAME);
        web.addJavascriptInterface(new Bridge(), "Hub");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri url = req.getUrl();
                // Binnen het dashboard blijven; al het andere (bv. YouTube) in de juiste app openen.
                if (url.toString().startsWith(BuildConfig.DASHBOARD_URL)) return false;
                openExternal(url);
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                if (req.isForMainFrame()) showOffline();
            }
        });
        setContentView(web);

        loadDashboard();
        main.postDelayed(periodicUpdateCheck, 5000);
    }

    @Override
    protected void onResume() {
        super.onResume();
        hideSystemBars();
        web.onResume();
        if (lastLoad > 0 && SystemClock.elapsedRealtime() - lastLoad > RELOAD_AFTER_MS) loadDashboard();
        updater.onResume();
        setup.start();
    }

    @Override
    protected void onPause() {
        setup.stop();
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        main.removeCallbacksAndMessages(null);
        web.destroy();
        super.onDestroy();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK && web.canGoBack()) {
            web.goBack();
            return true;
        }
        // Menu-knop of lang OK: dashboard verversen en meteen op updates controleren.
        if (keyCode == KeyEvent.KEYCODE_MENU) {
            loadDashboard();
            updater.check(true);
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    private void loadDashboard() {
        main.removeCallbacks(retry);
        showingOffline = false;
        lastLoad = SystemClock.elapsedRealtime();
        web.loadUrl(BuildConfig.DASHBOARD_URL);
    }

    private void showOffline() {
        if (showingOffline) return;
        showingOffline = true;
        String html = "<html><body style='background:#101820;color:#fff;font-family:sans-serif;"
                + "display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;margin:0'>"
                + "<h1 style='font-size:48px;margin:0'>Geen verbinding</h1>"
                + "<p style='font-size:28px;opacity:.8'>Het dashboard kon niet geladen worden. Ik probeer het zo opnieuw.</p>"
                + "</body></html>";
        web.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
        main.postDelayed(retry, RETRY_MS);
    }

    void openExternal(Uri url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (Exception e) {
            Toast.makeText(this, "Geen app gevonden om dit te openen", Toast.LENGTH_LONG).show();
        }
    }

    private static String httpGet(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url.replaceFirst("^webcal://", "https://")).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setInstanceFollowRedirects(true);
        try {
            int code = c.getResponseCode();
            if (code != 200) throw new Exception("HTTP " + code);
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream buf = new ByteArrayOutputStream();
                byte[] b = new byte[32 * 1024];
                int n;
                while ((n = in.read(b)) > 0) {
                    buf.write(b, 0, n);
                    if (buf.size() > 8 * 1024 * 1024) throw new Exception("Bestand te groot");
                }
                return new String(buf.toByteArray(), StandardCharsets.UTF_8);
            }
        } finally {
            c.disconnect();
        }
    }

    private void hideSystemBars() {
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
    }

    /** Functies die het dashboard (JavaScript) kan aanroepen via window.Hub. */
    private class Bridge {
        @JavascriptInterface
        public String appVersion() {
            return BuildConfig.VERSION_NAME + " (" + BuildConfig.VERSION_CODE + ")";
        }

        /** Foutmelding van de vorige keer dat de app vastliep (eenmalig), of "" als er niets was. */
        @JavascriptInterface
        public String lastCrash() {
            return CrashLog.takeLast(MainActivity.this);
        }

        /** Instellingen (bv. agenda-links) veilig in de app bewaren, niet op internet. */
        @JavascriptInterface
        public String getConfig(String key) {
            return getSharedPreferences("config", MODE_PRIVATE).getString(key, "");
        }

        /** Adres en code om de app vanaf je telefoon in te stellen, als JSON. */
        @JavascriptInterface
        public String setupInfo() {
            try {
                return new JSONObject().put("url", SetupServer.address()).put("code", setup.pin()).toString();
            } catch (Exception e) {
                return "{}";
            }
        }

        @JavascriptInterface
        public void setConfig(String key, String value) {
            getSharedPreferences("config", MODE_PRIVATE).edit().putString(key, value).apply();
        }

        /**
         * Haalt een tekstbestand op (bv. een agenda in iCal-formaat) buiten de browser om, zodat
         * Google het niet blokkeert. Het resultaat gaat naar window.__hubFetchDone(id, ok, tekst).
         */
        @JavascriptInterface
        public void fetchText(String id, String url) {
            net.execute(() -> {
                boolean ok;
                String body;
                try {
                    body = httpGet(url);
                    ok = true;
                } catch (Throwable e) {
                    body = String.valueOf(e.getMessage());
                    ok = false;
                }
                String js = "window.__hubFetchDone && window.__hubFetchDone(" + JSONObject.quote(id) + ","
                        + ok + "," + JSONObject.quote(body) + ")";
                main.post(() -> web.evaluateJavascript(js, null));
            });
        }

        @JavascriptInterface
        public void checkForUpdate() {
            main.post(() -> updater.check(true));
        }

        @JavascriptInterface
        public void openUrl(String url) {
            main.post(() -> openExternal(Uri.parse(url)));
        }

        @JavascriptInterface
        public boolean openApp(String packageName) {
            Intent i = getPackageManager().getLeanbackLaunchIntentForPackage(packageName);
            if (i == null) i = getPackageManager().getLaunchIntentForPackage(packageName);
            if (i == null) return false;
            Intent launch = i;
            main.post(() -> {
                try { startActivity(launch); } catch (Exception ignored) { }
            });
            return true;
        }
    }
}
