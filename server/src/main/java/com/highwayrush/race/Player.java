package com.highwayrush.race;

import com.highwayrush.http.WebSocket;

import java.util.List;

/** One connected browser. Its game state is reported by the browser and relayed to the others. */
final class Player {
    final String id;
    final WebSocket ws;
    String name = "Rider";
    int color;
    Room room;

    /** Last state the browser sent: [x, s, v, lat, flags, fx, fy, fz, bx, bz, roll, rx, ry, anim]. */
    List<Object> state = List.of();
    double s;            // distance along the track (m)
    long lastStateAt;
    String status = "lobby"; // lobby | racing | finished | busted | left
    double finishTime;

    // simple flood protection
    long windowStart;
    int msgsInWindow;

    Player(String id, WebSocket ws) {
        this.id = id;
        this.ws = ws;
    }

    boolean allowMessage(long now) {
        if (now - windowStart > 1000) { windowStart = now; msgsInWindow = 0; }
        return ++msgsInWindow <= 80;
    }
}
