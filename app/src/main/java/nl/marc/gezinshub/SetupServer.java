package nl.marc.gezinshub;

import android.content.Context;
import android.content.SharedPreferences;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

/**
 * Klein webadres op de TV zelf (alleen bereikbaar in het thuisnetwerk), zodat je met je telefoon
 * de agenda-links kunt plakken in plaats van ze met de afstandsbediening te typen.
 * Beveiligd met een code van 4 cijfers die op de TV staat. De links gaan nooit via internet.
 */
final class SetupServer {
    static final int PORT = 8765;

    interface Listener { void onSaved(); }

    private final Context context;
    private final Listener listener;
    private final String pin;
    private volatile ServerSocket socket;

    SetupServer(Context context, Listener listener) {
        this.context = context.getApplicationContext();
        this.listener = listener;
        this.pin = String.format("%04d", new SecureRandom().nextInt(10000));
    }

    String pin() { return pin; }

    /** Bv. "http://192.168.1.23:8765", of "" als de TV geen netwerkadres heeft. */
    static String address() {
        try {
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                for (InetAddress a : Collections.list(ni.getInetAddresses())) {
                    if (a instanceof Inet4Address && a.isSiteLocalAddress()) {
                        return "http://" + a.getHostAddress() + ":" + PORT;
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return "";
    }

    synchronized void start() {
        if (socket != null && !socket.isClosed()) return;
        final ServerSocket ss;
        try {
            ss = new ServerSocket();
            ss.setReuseAddress(true);
            ss.bind(new java.net.InetSocketAddress(PORT));
        } catch (Exception e) {
            return;
        }
        socket = ss;
        Thread t = new Thread(() -> {
            try {
                while (!ss.isClosed()) {
                    Socket s = ss.accept();
                    s.setSoTimeout(10000);
                    new Thread(() -> handle(s), "setup-client").start();
                }
            } catch (Exception ignored) {
            } finally {
                try { ss.close(); } catch (Exception ignored) { }
            }
        }, "setup-server");
        t.setDaemon(true);
        t.start();
    }

    synchronized void stop() {
        try { if (socket != null) socket.close(); } catch (Exception ignored) { }
        socket = null;
    }

    private void handle(Socket s) {
        try (Socket sock = s) {
            InputStream in = new BufferedInputStream(sock.getInputStream());
            String requestLine = readLine(in);
            if (requestLine == null) return;
            int length = 0;
            String line;
            while ((line = readLine(in)) != null && !line.isEmpty()) {
                int c = line.indexOf(':');
                if (c > 0 && line.substring(0, c).trim().equalsIgnoreCase("Content-Length")) {
                    length = Math.min(Integer.parseInt(line.substring(c + 1).trim()), 64 * 1024);
                }
            }
            // Code kan al in het adres zitten (via de QR-code op de TV): dan hoef je hem niet in te tikken.
            String codeFromUrl = "";
            int q = requestLine.indexOf("?code=");
            if (q >= 0) {
                String rest = requestLine.substring(q + 6);
                int end = 0;
                while (end < rest.length() && Character.isDigit(rest.charAt(end))) end++;
                codeFromUrl = rest.substring(0, end);
            }
            boolean knownCode = pin.equals(codeFromUrl);
            String message = "";
            if (requestLine.startsWith("POST")) {
                byte[] body = new byte[length];
                int read = 0;
                while (read < length) {
                    int n = in.read(body, read, length - read);
                    if (n < 0) break;
                    read += n;
                }
                Map<String, String> form = parseForm(new String(body, 0, read, StandardCharsets.UTF_8));
                if (!pin.equals(form.get("code"))) {
                    message = "<p class=err>Verkeerde code. Kijk op de TV welke code er staat.</p>";
                } else {
                    String cals = form.get("agendas");
                    prefs().edit().putString("calendars", cals == null ? "" : cals.trim()).apply();
                    message = "<p class=ok>Opgeslagen! Kijk maar op de TV.</p>";
                    listener.onSaved();
                }
            }
            respond(sock.getOutputStream(), page(message, knownCode));
        } catch (Exception ignored) {
        }
    }

    private SharedPreferences prefs() {
        return context.getSharedPreferences("config", Context.MODE_PRIVATE);
    }

    private String page(String message, boolean knownCode) {
        int count = 0;
        for (String l : prefs().getString("calendars", "").split("\n")) if (!l.trim().isEmpty()) count++;
        return "<!DOCTYPE html><html lang=nl><head><meta charset=utf-8>"
                + "<meta name=viewport content='width=device-width,initial-scale=1'><title>Gezinshub instellen</title>"
                + "<style>body{font-family:sans-serif;margin:20px;background:#0e2233;color:#f4f7fa}"
                + "textarea,input{width:100%;box-sizing:border-box;font-size:16px;padding:10px;border-radius:8px;border:0;margin:6px 0 16px}"
                + "textarea{height:180px}button{font-size:18px;padding:12px 24px;border:0;border-radius:8px;background:#ffc446}"
                + ".ok{background:#1e5631;padding:10px;border-radius:8px}.err{background:#6b1d24;padding:10px;border-radius:8px}"
                + "small{color:#a9bccd}</style></head><body>"
                + "<h1>Gezinshub instellen</h1>" + message
                + "<p><small>Er " + (count == 1 ? "is nu 1 agenda" : "zijn nu " + count + " agenda's") + " gekoppeld. "
                + "Wat je hier opslaat vervangt de huidige lijst.</small></p>"
                + "<form method=post>"
                + "<label>Agenda-links (geheim adres in iCal-indeling), één per regel. "
                + "Zet er eventueel een naam voor, bv. <code>Herma: https://…</code></label>"
                + "<textarea name=agendas placeholder='https://calendar.google.com/calendar/ical/…/basic.ics'></textarea>"
                + (knownCode
                    ? "<input type=hidden name=code value='" + pin + "'>"
                    : "<label>Code die op de TV staat</label>"
                        + "<input name=code inputmode=numeric autocomplete=off maxlength=4>")
                + "<button type=submit>Opslaan</button></form></body></html>";
    }

    private static void respond(OutputStream out, String html) throws Exception {
        byte[] body = html.getBytes(StandardCharsets.UTF_8);
        String head = "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: " + body.length
                + "\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n";
        out.write(head.getBytes(StandardCharsets.UTF_8));
        out.write(body);
        out.flush();
    }

    private static Map<String, String> parseForm(String body) throws Exception {
        Map<String, String> m = new HashMap<>();
        for (String pair : body.split("&")) {
            int eq = pair.indexOf('=');
            if (eq <= 0) continue;
            m.put(URLDecoder.decode(pair.substring(0, eq), "UTF-8"), URLDecoder.decode(pair.substring(eq + 1), "UTF-8"));
        }
        return m;
    }

    private static String readLine(InputStream in) throws Exception {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        int c;
        while ((c = in.read()) != -1) {
            if (c == '\n') break;
            if (c != '\r') b.write(c);
            if (b.size() > 8192) break;
        }
        if (c == -1 && b.size() == 0) return null;
        return new String(b.toByteArray(), StandardCharsets.UTF_8);
    }
}
