package com.highwayrush;

import com.highwayrush.http.HttpServer;
import com.highwayrush.http.Site;
import com.highwayrush.race.RaceHub;

import java.util.logging.Logger;

/**
 * Highway Rush server.
 *  PORT      port to listen on (Render sets this), default 8080
 *  SITE_URL  public address used in canonical tags, sitemap.xml and robots.txt
 */
public final class Main {
    private static final Logger LOG = Logger.getLogger(Main.class.getName());

    public static void main(String[] args) throws Exception {
        int port = Integer.parseInt(env("PORT", "8080"));
        String siteUrl = env("SITE_URL", env("RENDER_EXTERNAL_URL", "http://localhost:" + port));

        RaceHub hub = new RaceHub();
        HttpServer server = new HttpServer(port, new Site(siteUrl, hub::stats));
        server.webSocket("/ws/race", hub);
        server.start();
        LOG.info("Highway Rush running at " + siteUrl);
    }

    private static String env(String key, String fallback) {
        String v = System.getenv(key);
        return v == null || v.isBlank() ? fallback : v.trim();
    }
}
