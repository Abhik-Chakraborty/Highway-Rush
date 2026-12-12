package com.highwayrush.http;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.logging.Logger;

/**
 * Tiny HTTP/1.1 server on plain sockets (virtual threads) with WebSocket upgrade support.
 * Handles GET/HEAD with keep-alive; that is all a static game site plus a socket endpoint needs.
 */
public final class HttpServer {
    private static final Logger LOG = Logger.getLogger(HttpServer.class.getName());

    public record Request(String method, String path, String query, Map<String, String> headers) {
        public String header(String name) { return headers.get(name.toLowerCase(Locale.ROOT)); }
    }

    public static final class Response {
        public int status = 200;
        public final Map<String, String> headers = new LinkedHashMap<>();
        public byte[] body = new byte[0];

        public static Response of(int status, String type, byte[] body) {
            Response r = new Response();
            r.status = status;
            r.headers.put("Content-Type", type);
            r.body = body;
            return r;
        }

        public static Response text(int status, String type, String body) {
            return of(status, type, body.getBytes(StandardCharsets.UTF_8));
        }

        public static Response redirect(String location) {
            Response r = text(301, "text/plain; charset=utf-8", "Moved");
            r.headers.put("Location", location);
            return r;
        }
    }

    public interface Handler {
        Response handle(Request req);
    }

    private final int port;
    private final Handler handler;
    private final Map<String, WebSocket.Listener> sockets = new LinkedHashMap<>();
    private final ExecutorService pool = Executors.newVirtualThreadPerTaskExecutor();
    private volatile boolean running = true;

    public HttpServer(int port, Handler handler) {
        this.port = port;
        this.handler = handler;
    }

    public void webSocket(String path, WebSocket.Listener listener) {
        sockets.put(path, listener);
    }

    public void start() throws IOException {
        ServerSocket ss = new ServerSocket();
        ss.setReuseAddress(true);
        ss.bind(new InetSocketAddress(port), 512);
        LOG.info("Listening on port " + port);
        Thread.ofPlatform().name("http-accept").daemon(false).start(() -> {
            while (running) {
                try {
                    Socket s = ss.accept();
                    s.setTcpNoDelay(true);
                    pool.submit(() -> serve(s));
                } catch (IOException e) {
                    if (running) LOG.warning("accept failed: " + e.getMessage());
                }
            }
        });
    }

    private void serve(Socket s) {
        try (s) {
            s.setSoTimeout(20_000);
            InputStream in = new BufferedInputStream(s.getInputStream(), 16 * 1024);
            OutputStream out = new BufferedOutputStream(s.getOutputStream(), 32 * 1024);
            while (true) {
                Request req;
                try {
                    req = readRequest(in);
                } catch (SocketTimeoutException e) {
                    return;
                }
                if (req == null) return;

                String upgrade = req.header("upgrade");
                WebSocket.Listener wl = sockets.get(req.path());
                if (wl != null && upgrade != null && upgrade.equalsIgnoreCase("websocket")) {
                    String key = req.header("sec-websocket-key");
                    if (key == null) { write(out, Response.text(400, "text/plain", "Missing key"), false, true); return; }
                    String accept;
                    try { accept = WebSocket.acceptKey(key); } catch (Exception e) { return; }
                    String hs = "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                            + "Sec-WebSocket-Accept: " + accept + "\r\n\r\n";
                    out.write(hs.getBytes(StandardCharsets.US_ASCII));
                    out.flush();
                    new WebSocket(s, in, out).run(wl);
                    return;
                }

                boolean head = req.method().equals("HEAD");
                Response res;
                if (!req.method().equals("GET") && !head) {
                    res = Response.text(405, "text/plain; charset=utf-8", "Method not allowed");
                    res.headers.put("Allow", "GET, HEAD");
                } else {
                    try {
                        res = handler.handle(req);
                    } catch (RuntimeException e) {
                        LOG.warning("handler error on " + req.path() + ": " + e);
                        res = Response.text(500, "text/plain; charset=utf-8", "Server error");
                    }
                }
                String conn = req.header("connection");
                boolean keep = conn == null || !conn.equalsIgnoreCase("close");
                write(out, res, head, !keep);
                if (!keep) return;
            }
        } catch (IOException e) {
            // connection dropped
        }
    }

    private static final DateTimeFormatter HTTP_DATE = DateTimeFormatter.RFC_1123_DATE_TIME;

    private static void write(OutputStream out, Response r, boolean head, boolean close) throws IOException {
        StringBuilder h = new StringBuilder();
        h.append("HTTP/1.1 ").append(r.status).append(' ').append(reason(r.status)).append("\r\n");
        h.append("Date: ").append(HTTP_DATE.format(ZonedDateTime.now(ZoneOffset.UTC))).append("\r\n");
        h.append("Content-Length: ").append(r.body.length).append("\r\n");
        h.append("X-Content-Type-Options: nosniff\r\n");
        h.append("Referrer-Policy: strict-origin-when-cross-origin\r\n");
        for (Map.Entry<String, String> e : r.headers.entrySet()) h.append(e.getKey()).append(": ").append(e.getValue()).append("\r\n");
        if (close) h.append("Connection: close\r\n");
        h.append("\r\n");
        out.write(h.toString().getBytes(StandardCharsets.ISO_8859_1));
        if (!head) out.write(r.body);
        out.flush();
    }

    private static Request readRequest(InputStream in) throws IOException {
        String line = readLine(in);
        if (line == null) return null;
        while (line.isEmpty()) { // tolerate stray CRLF between requests
            line = readLine(in);
            if (line == null) return null;
        }
        String[] parts = line.split(" ");
        if (parts.length < 2) return null;
        Map<String, String> headers = new LinkedHashMap<>();
        int count = 0;
        String h;
        while ((h = readLine(in)) != null && !h.isEmpty()) {
            if (++count > 100) return null;
            int c = h.indexOf(':');
            if (c > 0) headers.put(h.substring(0, c).trim().toLowerCase(Locale.ROOT), h.substring(c + 1).trim());
        }
        // skip any request body (we only serve GET/HEAD)
        String cl = headers.get("content-length");
        if (cl != null) {
            try {
                long n = Long.parseLong(cl.trim());
                while (n > 0) { long k = in.skip(n); if (k <= 0) break; n -= k; }
            } catch (NumberFormatException ignored) {}
        }
        String target = parts[1];
        String path = target, query = "";
        int q = target.indexOf('?');
        if (q >= 0) { path = target.substring(0, q); query = target.substring(q + 1); }
        try {
            path = URLDecoder.decode(path.replace("+", "%2B"), StandardCharsets.UTF_8);
        } catch (IllegalArgumentException e) {
            path = "/";
        }
        return new Request(parts[0].toUpperCase(Locale.ROOT), path, query, headers);
    }

    private static String readLine(InputStream in) throws IOException {
        StringBuilder b = new StringBuilder();
        int c;
        while ((c = in.read()) != -1) {
            if (c == '\n') break;
            if (c != '\r') b.append((char) c);
            if (b.length() > 8192) throw new IOException("Line too long");
        }
        if (c == -1 && b.length() == 0) return null;
        return b.toString();
    }

    private static String reason(int s) {
        return switch (s) {
            case 200 -> "OK";
            case 101 -> "Switching Protocols";
            case 301 -> "Moved Permanently";
            case 304 -> "Not Modified";
            case 400 -> "Bad Request";
            case 404 -> "Not Found";
            case 405 -> "Method Not Allowed";
            default -> s >= 500 ? "Server Error" : "OK";
        };
    }
}
