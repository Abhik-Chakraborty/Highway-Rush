package com.highwayrush.race;

import com.highwayrush.json.Json;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ThreadLocalRandom;

/**
 * A race room: up to 9 seats. Real players take seats; AI riders fill the rest when the race starts.
 * The server owns the room state (who is in, host, seed, packages, finish order).
 * Each browser simulates its own bike and reports it; the host browser also runs the AI riders.
 */
final class Room {
    static final int SEATS = 9;
    static final List<String> MAPS = List.of("coastal", "desert", "city", "snow");
    private static final int[] COLORS = {0xffffff, 0x1e90ff, 0xff2d55, 0x00e676, 0xff9100, 0xd500f9, 0xffea00, 0x00e5ff, 0x8d6e63};

    enum State { LOBBY, COUNTDOWN, RACING }

    final String code;
    final boolean isPrivate;
    final Map<String, Player> players = new LinkedHashMap<>();
    String hostId;
    String map;
    int laps;
    State state = State.LOBBY;
    long seed;
    long startAt;
    long raceId;
    final Set<Integer> packagesTaken = new HashSet<>();
    Object aiPayload;          // last AI rider snapshot from the host
    long firstFinishAt;
    long lastActivity = System.currentTimeMillis();

    Room(String code, boolean isPrivate, String map, int laps) {
        this.code = code;
        this.isPrivate = isPrivate;
        this.map = MAPS.contains(map) ? map : "coastal";
        this.laps = laps == 5 ? 5 : 3;
    }

    synchronized boolean hasSeat() { return players.size() < SEATS; }

    synchronized void add(Player p) {
        p.room = this;
        p.color = freeColor();
        p.status = "lobby";
        players.put(p.id, p);
        if (hostId == null) hostId = p.id;
        lastActivity = System.currentTimeMillis();
    }

    private int freeColor() {
        Set<Integer> used = new HashSet<>();
        for (Player q : players.values()) used.add(q.color);
        for (int c : COLORS) if (!used.contains(c)) return c;
        return COLORS[ThreadLocalRandom.current().nextInt(COLORS.length)];
    }

    synchronized void remove(Player p) {
        players.remove(p.id);
        p.room = null;
        if (p.id.equals(hostId)) {
            hostId = players.isEmpty() ? null : players.keySet().iterator().next();
            broadcast(Map.of("t", "host", "id", hostId == null ? "" : hostId));
        }
        broadcast(Map.of("t", "left", "id", p.id));
        lastActivity = System.currentTimeMillis();
        if (state != State.LOBBY) checkRaceOver();
        else broadcastLobby();
    }

    synchronized List<Map<String, Object>> roster() {
        List<Map<String, Object>> list = new ArrayList<>();
        for (Player p : players.values()) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", p.id);
            m.put("name", p.name);
            m.put("color", p.color);
            m.put("status", p.status);
            list.add(m);
        }
        return list;
    }

    synchronized Map<String, Object> lobbyMessage(String type) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("t", type);
        m.put("code", code);
        m.put("private", isPrivate);
        m.put("host", hostId);
        m.put("map", map);
        m.put("laps", laps);
        m.put("state", state.name().toLowerCase());
        m.put("seats", SEATS);
        m.put("players", roster());
        return m;
    }

    synchronized void broadcastLobby() { broadcast(lobbyMessage("lobby")); }

    synchronized void configure(Player by, Object mapV, Object lapsV) {
        if (!by.id.equals(hostId) || state != State.LOBBY) return;
        if (mapV instanceof String m && MAPS.contains(m)) map = m;
        if (lapsV instanceof Number n) laps = n.intValue() == 5 ? 5 : 3;
        broadcastLobby();
    }

    /** Host pressed start: everyone gets the same seed, map, laps and grid order. */
    synchronized void start(Player by) {
        if (!by.id.equals(hostId) || state != State.LOBBY || players.isEmpty()) return;
        state = State.COUNTDOWN;
        seed = ThreadLocalRandom.current().nextLong(1, 2_000_000_000L);
        raceId++;
        startAt = System.currentTimeMillis() + 4000;
        packagesTaken.clear();
        aiPayload = null;
        firstFinishAt = 0;
        List<String> grid = new ArrayList<>();
        for (Player p : players.values()) {
            p.status = "racing";
            p.s = 0;
            p.finishTime = 0;
            p.state = List.of();
            grid.add(p.id);
        }
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("t", "go");
        m.put("seed", seed);
        m.put("race", raceId);
        m.put("map", map);
        m.put("laps", laps);
        m.put("host", hostId);
        m.put("grid", grid);
        m.put("ai", SEATS - players.size());
        m.put("in", 4.0);
        m.put("players", roster());
        broadcast(m);
    }

    synchronized void state(Player p, List<Object> d) {
        if (state == State.LOBBY || d.size() < 5 || d.size() > 20) return;
        long now = System.currentTimeMillis();
        double s = num(d.get(1));
        // reject teleports: nobody covers more than ~160 m/s (boosted bike + nitro) between updates
        if (!p.state.isEmpty()) {
            double dt = Math.max(0.05, (now - p.lastStateAt) / 1000.0);
            if (s - p.s > 160 * dt + 30) return;
        }
        p.s = s;
        p.state = d;
        p.lastStateAt = now;
    }

    synchronized void finish(Player p, double time) {
        if (state == State.LOBBY || !"racing".equals(p.status)) return;
        double total = 1800.0 * laps;
        if (p.s < total - 60) return; // must actually be at the finish line
        p.status = "finished";
        p.finishTime = time;
        if (firstFinishAt == 0) firstFinishAt = System.currentTimeMillis();
        broadcast(Map.of("t", "fin", "id", p.id, "time", time));
        checkRaceOver();
    }

    synchronized void busted(Player p) {
        if (state == State.LOBBY || !"racing".equals(p.status)) return;
        p.status = "busted";
        broadcast(Map.of("t", "bust", "id", p.id));
        checkRaceOver();
    }

    /** First browser to claim a package gets it (a player, or an AI rider claimed by the host). */
    synchronized void claimPackage(Player p, int index, Object aiIndex) {
        if (state != State.RACING || index < 0 || index > 64) return;
        String by = p.id;
        if (aiIndex instanceof Number n) {
            if (!p.id.equals(hostId)) return;
            by = "ai:" + n.intValue();
        }
        if (!packagesTaken.add(index)) return;
        broadcast(Map.of("t", "pkg", "i", index, "by", by));
    }

    /** Punch / kick / baton: forwarded to the target browser (for AI riders: to the host). */
    synchronized void hit(Player from, String to, double amt, double dir, String kind, Object aiAttacker) {
        if (state != State.RACING) return;
        boolean byAi = aiAttacker instanceof Number && from.id.equals(hostId);
        amt = Math.max(0, Math.min(0.6, amt));
        dir = dir >= 0 ? 1 : -1;
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("t", "hit");
        m.put("from", from.id);
        m.put("to", to);
        m.put("amt", amt);
        m.put("dir", dir);
        m.put("k", kind == null ? "punch" : kind);
        if (byAi) m.put("ai", ((Number) aiAttacker).intValue());
        if (to.startsWith("ai:")) {
            Player host = players.get(hostId);
            if (host != null) host.ws.send(Json.write(m));
            return;
        }
        Player target = players.get(to);
        if (target == null) return;
        // both must be close together on the road
        if (!byAi && !from.state.isEmpty() && !target.state.isEmpty()) {
            double dx = num(from.state.get(0)) - num(target.state.get(0));
            double ds = from.s - target.s;
            if (Math.abs(dx) > 3.2 || Math.abs(ds) > 4) return;
        }
        target.ws.send(Json.write(m));
        // let everyone else see the swing
        Map<String, Object> fx = new LinkedHashMap<>(m);
        fx.put("t", "swing");
        String text = Json.write(fx);
        for (Player q : players.values()) if (q != target) q.ws.send(text);
    }

    synchronized void ai(Player p, Object payload) {
        if (state == State.LOBBY || !p.id.equals(hostId)) return;
        aiPayload = payload;
    }

    /** Called 20 times a second by the hub. */
    synchronized void tick(long now) {
        if (state == State.COUNTDOWN && now >= startAt) state = State.RACING;
        if (state == State.LOBBY) return;
        List<Object> ps = new ArrayList<>(players.size());
        for (Player p : players.values()) {
            if (p.state.isEmpty()) continue;
            List<Object> row = new ArrayList<>(p.state.size() + 1);
            row.add(p.id);
            row.addAll(p.state);
            ps.add(row);
        }
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("t", "snap");
        m.put("p", ps);
        if (aiPayload != null) m.put("ai", aiPayload);
        broadcast(m);
        // safety net: end the race 90 s after the first finisher
        if (firstFinishAt > 0 && now - firstFinishAt > 90_000) endRace();
    }

    private void checkRaceOver() {
        if (state == State.LOBBY) return;
        for (Player p : players.values()) if ("racing".equals(p.status)) return;
        endRace();
    }

    private void endRace() {
        List<Map<String, Object>> res = new ArrayList<>();
        for (Player p : players.values()) {
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("id", p.id);
            r.put("name", p.name);
            r.put("status", p.status);
            r.put("time", p.finishTime);
            r.put("s", p.s);
            res.add(r);
        }
        res.sort((a, b) -> {
            boolean fa = "finished".equals(a.get("status")), fb = "finished".equals(b.get("status"));
            if (fa && fb) return Double.compare(num(a.get("time")), num(b.get("time")));
            if (fa != fb) return fa ? -1 : 1;
            return Double.compare(num(b.get("s")), num(a.get("s")));
        });
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("t", "res");
        m.put("race", raceId);
        m.put("players", res);
        if (aiPayload != null) m.put("ai", aiPayload);
        broadcast(m);
        state = State.LOBBY;
        for (Player p : players.values()) { p.status = "lobby"; p.state = List.of(); }
        broadcastLobby();
    }

    void broadcast(Object msg) {
        String text = Json.write(msg);
        for (Player p : players.values()) p.ws.send(text);
    }

    static double num(Object o) { return o instanceof Number n ? n.doubleValue() : 0; }
}
