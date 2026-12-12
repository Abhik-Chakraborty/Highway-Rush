package com.highwayrush.race;

import com.highwayrush.http.WebSocket;
import com.highwayrush.json.Json;

import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import java.util.logging.Logger;

/**
 * Matchmaking and message routing for road races.
 *
 * Client -> server messages (JSON, field "t"):
 *   join {name, mode: quick|create|code, code?, map?, laps?}
 *   cfg {map?, laps?}            host only, in the lobby
 *   start                        host only
 *   s {d:[...]}                  my bike state, ~20/s
 *   ai {r:[...]}                 host only: AI rider states, ~10/s
 *   hit {to, amt, dir, k}        to = player id or "ai:N"
 *   pkg {i, ai?}                 claim package i (ai = AI rider index, host only)
 *   fin {time} / bust
 *   leave
 * Server -> client: joined, lobby, host, left, go, snap, hit, swing, pkg, fin, bust, res, error
 */
public final class RaceHub implements WebSocket.Listener {
    private static final Logger LOG = Logger.getLogger(RaceHub.class.getName());
    private static final String CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    private static final int MAX_ROOMS = 300;

    private final Map<String, Room> rooms = new ConcurrentHashMap<>();
    private final SecureRandom random = new SecureRandom();
    private final AtomicLong ids = new AtomicLong();
    private final ScheduledExecutorService ticker = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "race-tick");
        t.setDaemon(true);
        return t;
    });

    public RaceHub() {
        ticker.scheduleAtFixedRate(this::tick, 50, 50, TimeUnit.MILLISECONDS);
    }

    private void tick() {
        long now = System.currentTimeMillis();
        for (Room r : rooms.values()) {
            try {
                r.tick(now);
                synchronized (r) {
                    if (r.players.isEmpty() && now - r.lastActivity > 30_000) rooms.remove(r.code);
                }
            } catch (RuntimeException e) {
                LOG.warning("tick failed for room " + r.code + ": " + e);
            }
        }
    }

    public Map<String, Object> stats() {
        int players = 0, racing = 0;
        for (Room r : rooms.values()) {
            synchronized (r) {
                players += r.players.size();
                if (r.state != Room.State.LOBBY) racing++;
            }
        }
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("rooms", rooms.size());
        m.put("racing", racing);
        m.put("players", players);
        return m;
    }

    // ------------------------------------------------------------ socket events
    @Override
    public void onOpen(WebSocket ws) {
        Player p = new Player("p" + Long.toString(ids.incrementAndGet(), 36), ws);
        ws.attach(p);
        send(p, Map.of("t", "hello", "id", p.id));
    }

    @Override
    public void onClose(WebSocket ws) {
        if (ws.attachment() instanceof Player p) leave(p);
    }

    @Override
    public void onText(WebSocket ws, String text) {
        if (!(ws.attachment() instanceof Player p)) return;
        if (!p.allowMessage(System.currentTimeMillis())) return;
        Map<String, Object> m;
        try {
            m = Json.parseObject(text);
        } catch (IllegalArgumentException e) {
            return;
        }
        Object t = m.get("t");
        if (!(t instanceof String type)) return;
        Room room = p.room;
        switch (type) {
            case "join" -> join(p, m);
            case "leave" -> leave(p);
            case "cfg" -> { if (room != null) room.configure(p, m.get("map"), m.get("laps")); }
            case "start" -> { if (room != null) room.start(p); }
            case "s" -> {
                if (room != null && m.get("d") instanceof List<?> d) {
                    @SuppressWarnings("unchecked") List<Object> list = (List<Object>) d;
                    room.state(p, list);
                }
            }
            case "ai" -> { if (room != null) room.ai(p, m.get("r")); }
            case "hit" -> {
                if (room != null && m.get("to") instanceof String to)
                    room.hit(p, to, Room.num(m.get("amt")), Room.num(m.get("dir")), m.get("k") instanceof String k ? k : null, m.get("ai"));
            }
            case "pkg" -> { if (room != null) room.claimPackage(p, (int) Room.num(m.get("i")), m.get("ai")); }
            case "fin" -> { if (room != null) room.finish(p, Room.num(m.get("time"))); }
            case "bust" -> { if (room != null) room.busted(p); }
            default -> { }
        }
    }

    // ------------------------------------------------------------ matchmaking
    private void join(Player p, Map<String, Object> m) {
        if (p.room != null) leave(p);
        p.name = cleanName(m.get("name"));
        String mode = m.get("mode") instanceof String s ? s : "quick";
        String map = m.get("map") instanceof String s ? s : "coastal";
        int laps = (int) Room.num(m.get("laps"));
        Room room = null;
        switch (mode) {
            case "code" -> {
                String code = m.get("code") instanceof String s ? s.trim().toUpperCase() : "";
                room = rooms.get(code);
                if (room == null) { error(p, "No race with code " + code + ". Check the code and try again."); return; }
                synchronized (room) {
                    if (!room.hasSeat()) { error(p, "That race is full (9 riders)."); return; }
                    if (room.state != Room.State.LOBBY) { error(p, "That race has already started. Try again when it finishes."); return; }
                }
            }
            case "create" -> room = newRoom(true, map, laps);
            default -> {
                for (Room r : rooms.values()) {
                    synchronized (r) {
                        if (!r.isPrivate && r.state == Room.State.LOBBY && r.hasSeat() && !r.players.isEmpty()) { room = r; break; }
                    }
                }
                if (room == null) room = newRoom(false, map, laps);
            }
        }
        if (room == null) { error(p, "The server is busy. Please try again in a minute."); return; }
        synchronized (room) {
            room.add(p);
            send(p, withYou(room.lobbyMessage("joined"), p));
            room.broadcastLobby();
        }
    }

    private static Map<String, Object> withYou(Map<String, Object> m, Player p) {
        m.put("you", p.id);
        return m;
    }

    private Room newRoom(boolean isPrivate, String map, int laps) {
        if (rooms.size() >= MAX_ROOMS) return null;
        for (int attempt = 0; attempt < 20; attempt++) {
            StringBuilder c = new StringBuilder();
            for (int k = 0; k < 5; k++) c.append(CODE_CHARS.charAt(random.nextInt(CODE_CHARS.length())));
            String code = c.toString();
            Room r = new Room(code, isPrivate, map, laps);
            if (rooms.putIfAbsent(code, r) == null) return r;
        }
        return null;
    }

    private void leave(Player p) {
        Room r = p.room;
        if (r == null) return;
        r.remove(p);
    }

    private static String cleanName(Object o) {
        String n = o instanceof String s ? s : "Rider";
        n = n.replaceAll("[^\\p{L}\\p{N} _.-]", "").trim();
        if (n.isEmpty()) n = "Rider";
        return n.length() > 14 ? n.substring(0, 14) : n;
    }

    private void error(Player p, String msg) { send(p, Map.of("t", "error", "msg", msg)); }

    private static void send(Player p, Object msg) { p.ws.send(Json.write(msg)); }

    List<String> roomCodes() { return new ArrayList<>(rooms.keySet()); }
}
