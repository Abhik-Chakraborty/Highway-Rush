package com.highwayrush.http;

import com.highwayrush.json.Json;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Supplier;

/**
 * Website routes: HTML pages (with absolute canonical URLs filled in), static game files,
 * sitemap.xml, robots.txt, llms.txt, a small JSON API and a custom 404 page.
 */
public final class Site implements HttpServer.Handler {

    /** path -> page template in /pages. Order = sitemap order. */
    private static final Map<String, String> PAGES = new LinkedHashMap<>();
    static {
        PAGES.put("/", "home.html");
        PAGES.put("/play", "play.html");
        PAGES.put("/multiplayer", "multiplayer.html");
        PAGES.put("/how-to-play", "how-to-play.html");
        PAGES.put("/scores", "scores.html");
    }

    private static final Map<String, String> TYPES = Map.ofEntries(
            Map.entry("html", "text/html; charset=utf-8"),
            Map.entry("js", "text/javascript; charset=utf-8"),
            Map.entry("css", "text/css; charset=utf-8"),
            Map.entry("json", "application/json; charset=utf-8"),
            Map.entry("webmanifest", "application/manifest+json; charset=utf-8"),
            Map.entry("svg", "image/svg+xml"),
            Map.entry("png", "image/png"),
            Map.entry("ico", "image/x-icon"),
            Map.entry("mp3", "audio/mpeg"),
            Map.entry("txt", "text/plain; charset=utf-8"),
            Map.entry("xml", "application/xml; charset=utf-8"));

    private final String siteUrl;
    private final String lastmod = LocalDate.now().toString();
    private final Supplier<Map<String, Object>> stats;
    private final Map<String, byte[]> cache = new ConcurrentHashMap<>();

    public Site(String siteUrl, Supplier<Map<String, Object>> stats) {
        this.siteUrl = siteUrl.endsWith("/") ? siteUrl.substring(0, siteUrl.length() - 1) : siteUrl;
        this.stats = stats;
    }

    @Override
    public HttpServer.Response handle(HttpServer.Request req) {
        String path = req.path();

        // one canonical form for every page: no trailing slash, no index.html
        if (path.length() > 1 && path.endsWith("/")) return HttpServer.Response.redirect(path.replaceAll("/+$", ""));
        if (path.equals("/index.html")) return HttpServer.Response.redirect("/");

        String page = PAGES.get(path);
        if (page != null) return html(200, page, path);

        switch (path) {
            case "/robots.txt": return cached(HttpServer.Response.text(200, TYPES.get("txt"), robots()), 3600);
            case "/sitemap.xml": return cached(HttpServer.Response.text(200, TYPES.get("xml"), sitemap()), 3600);
            case "/llms.txt": return cached(HttpServer.Response.text(200, TYPES.get("txt"), fill(load("/pages/llms.txt"), "/llms.txt")), 3600);
            case "/api/health": return noStore(HttpServer.Response.text(200, TYPES.get("json"), "{\"ok\":true}"));
            case "/api/stats": return noStore(HttpServer.Response.text(200, TYPES.get("json"), Json.write(stats.get())));
            default: break;
        }

        if (path.contains("..") || path.contains("//")) return notFound();
        byte[] body = resource("/public" + path);
        if (body == null) return notFound();
        String ext = path.substring(path.lastIndexOf('.') + 1).toLowerCase();
        HttpServer.Response r = HttpServer.Response.of(200, TYPES.getOrDefault(ext, "application/octet-stream"), body);
        r.headers.put("Cache-Control", ext.equals("js") || ext.equals("css") ? "public, max-age=600" : "public, max-age=86400");
        return r;
    }

    private HttpServer.Response html(int status, String page, String path) {
        String body = fill(load("/pages/" + page), path);
        HttpServer.Response r = HttpServer.Response.text(status, TYPES.get("html"), body);
        r.headers.put("Cache-Control", "no-cache");
        r.headers.put("Content-Security-Policy-Report-Only", "default-src 'self' https://cdn.jsdelivr.net https://fonts.googleapis.com https://fonts.gstatic.com 'unsafe-inline' data: blob: ws: wss:");
        return r;
    }

    private HttpServer.Response notFound() {
        HttpServer.Response r = html(404, "404.html", "/404");
        r.status = 404;
        return r;
    }

    private String fill(String tpl, String path) {
        return tpl.replace("{{SITE_URL}}", siteUrl)
                .replace("{{CANONICAL}}", siteUrl + (path.equals("/") ? "/" : path))
                .replace("{{YEAR}}", String.valueOf(LocalDate.now().getYear()))
                .replace("{{LASTMOD}}", lastmod);
    }

    private String robots() {
        return "# Highway Rush\n"
                + "User-agent: *\n"
                + "Allow: /\n"
                + "Disallow: /api/\n"
                + "Disallow: /ws/\n\n"
                + "Sitemap: " + siteUrl + "/sitemap.xml\n";
    }

    private String sitemap() {
        StringBuilder b = new StringBuilder("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n");
        List<String> priority = List.of("1.0", "0.9", "0.8", "0.7", "0.5");
        int k = 0;
        for (String p : PAGES.keySet()) {
            if (p.equals("/scores")) continue; // personal page, marked noindex
            b.append("  <url><loc>").append(siteUrl).append(p.equals("/") ? "/" : p).append("</loc><lastmod>").append(lastmod)
                    .append("</lastmod><priority>").append(priority.get(Math.min(k++, priority.size() - 1))).append("</priority></url>\n");
        }
        return b.append("</urlset>\n").toString();
    }

    private String load(String name) {
        byte[] b = resource(name);
        if (b == null) throw new IllegalStateException("Missing resource " + name);
        return new String(b, StandardCharsets.UTF_8);
    }

    private byte[] resource(String name) {
        byte[] hit = cache.get(name);
        if (hit != null) return hit;
        try (InputStream in = Site.class.getResourceAsStream(name)) {
            if (in == null) return null;
            byte[] b = in.readAllBytes();
            cache.put(name, b);
            return b;
        } catch (IOException e) {
            return null;
        }
    }

    private static HttpServer.Response cached(HttpServer.Response r, int seconds) {
        r.headers.put("Cache-Control", "public, max-age=" + seconds);
        return r;
    }

    private static HttpServer.Response noStore(HttpServer.Response r) {
        r.headers.put("Cache-Control", "no-store");
        return r;
    }
}
