import { randomInt } from 'crypto';
import { WebSocket, WebSocketListener } from '../http/webSocket';
import * as Json from '../json/json';
import { Player } from './player';
import { Room, num } from './room';

/**
 * Matchmaking and message routing for road races. Faithful port of the Java
 * RaceHub.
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
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_ROOMS = 300;

export class RaceHub implements WebSocketListener {
  private readonly rooms = new Map<string, Room>();
  private ids = 0;

  constructor() {
    setInterval(() => this.tick(), 50).unref?.();
  }

  private tick(): void {
    const now = Date.now();
    for (const r of this.rooms.values()) {
      try {
        r.tick(now);
        if (r.players.size === 0 && now - r.lastActivity > 30_000) this.rooms.delete(r.code);
      } catch (e) {
        console.warn(`tick failed for room ${r.code}: ${String(e)}`);
      }
    }
  }

  stats(): Record<string, number> {
    let players = 0;
    let racing = 0;
    for (const r of this.rooms.values()) {
      players += r.players.size;
      if (r.state !== 'lobby') racing++;
    }
    return { rooms: this.rooms.size, racing, players };
  }

  // ------------------------------------------------------------ socket events
  onOpen(ws: WebSocket): void {
    const p = new Player('p' + (++this.ids).toString(36), ws);
    ws.attach(p);
    send(p, { t: 'hello', id: p.id });
  }

  onClose(ws: WebSocket): void {
    const p = ws.attachment<Player | null>();
    if (p instanceof Player) this.leave(p);
  }

  onText(ws: WebSocket, text: string): void {
    const p = ws.attachment<Player | null>();
    if (!(p instanceof Player)) return;
    if (!p.allowMessage(Date.now())) return;
    let m: Record<string, unknown>;
    try {
      m = Json.parseObject(text);
    } catch {
      return;
    }
    const type = m.t;
    if (typeof type !== 'string') return;
    const room = p.room;
    switch (type) {
      case 'join':
        this.join(p, m);
        break;
      case 'leave':
        this.leave(p);
        break;
      case 'cfg':
        if (room) room.configure(p, m.map, m.laps);
        break;
      case 'start':
        if (room) room.start(p);
        break;
      case 's':
        if (room && Array.isArray(m.d)) room.state_(p, m.d);
        break;
      case 'ai':
        if (room) room.ai(p, m.r);
        break;
      case 'hit':
        if (room && typeof m.to === 'string') {
          room.hit(p, m.to, num(m.amt), num(m.dir), typeof m.k === 'string' ? m.k : null, m.ai);
        }
        break;
      case 'pkg':
        if (room) room.claimPackage(p, Math.trunc(num(m.i)), m.ai);
        break;
      case 'fin':
        if (room) room.finish(p, num(m.time));
        break;
      case 'bust':
        if (room) room.busted(p);
        break;
      default:
        break;
    }
  }

  // ------------------------------------------------------------ matchmaking
  private join(p: Player, m: Record<string, unknown>): void {
    if (p.room) this.leave(p);
    p.name = cleanName(m.name);
    const mode = typeof m.mode === 'string' ? m.mode : 'quick';
    const map = typeof m.map === 'string' ? m.map : 'coastal';
    const laps = Math.trunc(num(m.laps));
    let room: Room | null = null;
    switch (mode) {
      case 'code': {
        const code = typeof m.code === 'string' ? m.code.trim().toUpperCase() : '';
        room = this.rooms.get(code) ?? null;
        if (!room) {
          error(p, 'No race with code ' + code + '. Check the code and try again.');
          return;
        }
        if (!room.hasSeat()) {
          error(p, 'That race is full (9 riders).');
          return;
        }
        if (room.state !== 'lobby') {
          error(p, 'That race has already started. Try again when it finishes.');
          return;
        }
        break;
      }
      case 'create':
        room = this.newRoom(true, map, laps);
        break;
      default:
        for (const r of this.rooms.values()) {
          if (!r.isPrivate && r.state === 'lobby' && r.hasSeat() && r.players.size !== 0) {
            room = r;
            break;
          }
        }
        if (!room) room = this.newRoom(false, map, laps);
        break;
    }
    if (!room) {
      error(p, 'The server is busy. Please try again in a minute.');
      return;
    }
    room.add(p);
    send(p, withYou(room.lobbyMessage('joined'), p));
    room.broadcastLobby();
  }

  private newRoom(isPrivate: boolean, map: string, laps: number): Room | null {
    if (this.rooms.size >= MAX_ROOMS) return null;
    for (let attempt = 0; attempt < 20; attempt++) {
      let c = '';
      for (let k = 0; k < 5; k++) c += CODE_CHARS.charAt(randomInt(CODE_CHARS.length));
      const code = c;
      if (!this.rooms.has(code)) {
        const r = new Room(code, isPrivate, map, laps);
        this.rooms.set(code, r);
        return r;
      }
    }
    return null;
  }

  private leave(p: Player): void {
    const r = p.room;
    if (!r) return;
    r.remove(p);
  }

  roomCodes(): string[] {
    return Array.from(this.rooms.keys());
  }
}

function withYou(m: Record<string, unknown>, p: Player): Record<string, unknown> {
  m.you = p.id;
  return m;
}

function cleanName(o: unknown): string {
  let n = typeof o === 'string' ? o : 'Rider';
  n = n.replace(/[^\p{L}\p{N} _.\-]/gu, '').trim();
  if (n.length === 0) n = 'Rider';
  return n.length > 14 ? n.substring(0, 14) : n;
}

function error(p: Player, msg: string): void {
  send(p, { t: 'error', msg });
}

function send(p: Player, msg: unknown): void {
  p.ws.send(Json.write(msg));
}
