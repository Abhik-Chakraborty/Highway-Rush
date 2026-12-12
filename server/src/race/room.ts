import { Player } from './player';
import * as Json from '../json/json';

/**
 * A race room: up to 9 seats. Real players take seats; AI riders fill the rest
 * when the race starts. The server owns the room state (who is in, host, seed,
 * packages, finish order). Each browser simulates its own bike and reports it;
 * the host browser also runs the AI riders. Faithful port of the Java Room —
 * the `synchronized` blocks are gone because Node runs single-threaded.
 */

export type RoomState = 'lobby' | 'countdown' | 'racing';

const SEATS = 9;
export const MAPS = ['coastal', 'desert', 'city', 'snow'];
const COLORS = [0xffffff, 0x1e90ff, 0xff2d55, 0x00e676, 0xff9100, 0xd500f9, 0xffea00, 0x00e5ff, 0x8d6e63];

export function num(o: unknown): number {
  return typeof o === 'number' ? o : 0;
}

export class Room {
  static readonly SEATS = SEATS;

  readonly code: string;
  readonly isPrivate: boolean;
  readonly players = new Map<string, Player>();
  hostId: string | null = null;
  map: string;
  laps: number;
  state: RoomState = 'lobby';
  seed = 0;
  startAt = 0;
  raceId = 0;
  readonly packagesTaken = new Set<number>();
  aiPayload: unknown = null; // last AI rider snapshot from the host
  firstFinishAt = 0;
  lastActivity = Date.now();

  constructor(code: string, isPrivate: boolean, map: string, laps: number) {
    this.code = code;
    this.isPrivate = isPrivate;
    this.map = MAPS.includes(map) ? map : 'coastal';
    this.laps = laps === 5 ? 5 : 3;
  }

  hasSeat(): boolean {
    return this.players.size < SEATS;
  }

  add(p: Player): void {
    p.room = this;
    p.color = this.freeColor();
    p.status = 'lobby';
    this.players.set(p.id, p);
    if (this.hostId === null) this.hostId = p.id;
    this.lastActivity = Date.now();
  }

  private freeColor(): number {
    const used = new Set<number>();
    for (const q of this.players.values()) used.add(q.color);
    for (const c of COLORS) if (!used.has(c)) return c;
    return COLORS[Math.floor(Math.random() * COLORS.length)];
  }

  remove(p: Player): void {
    this.players.delete(p.id);
    p.room = null;
    if (p.id === this.hostId) {
      this.hostId = this.players.size === 0 ? null : this.players.keys().next().value ?? null;
      this.broadcast({ t: 'host', id: this.hostId === null ? '' : this.hostId });
    }
    this.broadcast({ t: 'left', id: p.id });
    this.lastActivity = Date.now();
    if (this.state !== 'lobby') this.checkRaceOver();
    else this.broadcastLobby();
  }

  roster(): Record<string, unknown>[] {
    const list: Record<string, unknown>[] = [];
    for (const p of this.players.values()) {
      list.push({ id: p.id, name: p.name, color: p.color, status: p.status });
    }
    return list;
  }

  lobbyMessage(type: string): Record<string, unknown> {
    return {
      t: type,
      code: this.code,
      private: this.isPrivate,
      host: this.hostId,
      map: this.map,
      laps: this.laps,
      state: this.state,
      seats: SEATS,
      players: this.roster(),
    };
  }

  broadcastLobby(): void {
    this.broadcast(this.lobbyMessage('lobby'));
  }

  configure(by: Player, mapV: unknown, lapsV: unknown): void {
    if (by.id !== this.hostId || this.state !== 'lobby') return;
    if (typeof mapV === 'string' && MAPS.includes(mapV)) this.map = mapV;
    if (typeof lapsV === 'number') this.laps = lapsV === 5 ? 5 : 3;
    this.broadcastLobby();
  }

  /** Host pressed start: everyone gets the same seed, map, laps and grid order. */
  start(by: Player): void {
    if (by.id !== this.hostId || this.state !== 'lobby' || this.players.size === 0) return;
    this.state = 'countdown';
    this.seed = 1 + Math.floor(Math.random() * (2_000_000_000 - 1));
    this.raceId++;
    this.startAt = Date.now() + 4000;
    this.packagesTaken.clear();
    this.aiPayload = null;
    this.firstFinishAt = 0;
    const grid: string[] = [];
    for (const p of this.players.values()) {
      p.status = 'racing';
      p.s = 0;
      p.finishTime = 0;
      p.state = [];
      grid.push(p.id);
    }
    this.broadcast({
      t: 'go',
      seed: this.seed,
      race: this.raceId,
      map: this.map,
      laps: this.laps,
      host: this.hostId,
      grid,
      ai: SEATS - this.players.size,
      in: 4.0,
      players: this.roster(),
    });
  }

  state_(p: Player, d: unknown[]): void {
    if (this.state === 'lobby' || d.length < 5 || d.length > 20) return;
    const now = Date.now();
    const s = num(d[1]);
    // reject teleports: nobody covers more than ~160 m/s (boosted bike + nitro) between updates
    if (p.state.length !== 0) {
      const dt = Math.max(0.05, (now - p.lastStateAt) / 1000.0);
      if (s - p.s > 160 * dt + 30) return;
    }
    p.s = s;
    p.state = d;
    p.lastStateAt = now;
  }

  finish(p: Player, time: number): void {
    if (this.state === 'lobby' || p.status !== 'racing') return;
    const total = 1800.0 * this.laps;
    if (p.s < total - 60) return; // must actually be at the finish line
    p.status = 'finished';
    p.finishTime = time;
    if (this.firstFinishAt === 0) this.firstFinishAt = Date.now();
    this.broadcast({ t: 'fin', id: p.id, time });
    this.checkRaceOver();
  }

  busted(p: Player): void {
    if (this.state === 'lobby' || p.status !== 'racing') return;
    p.status = 'busted';
    this.broadcast({ t: 'bust', id: p.id });
    this.checkRaceOver();
  }

  /** First browser to claim a package gets it (a player, or an AI rider claimed by the host). */
  claimPackage(p: Player, index: number, aiIndex: unknown): void {
    if (this.state !== 'racing' || index < 0 || index > 64) return;
    let by = p.id;
    if (typeof aiIndex === 'number') {
      if (p.id !== this.hostId) return;
      by = 'ai:' + Math.trunc(aiIndex);
    }
    if (this.packagesTaken.has(index)) return;
    this.packagesTaken.add(index);
    this.broadcast({ t: 'pkg', i: index, by });
  }

  /** Punch / kick / baton: forwarded to the target browser (for AI riders: to the host). */
  hit(from: Player, to: string, amt: number, dir: number, kind: string | null, aiAttacker: unknown): void {
    if (this.state !== 'racing') return;
    const byAi = typeof aiAttacker === 'number' && from.id === this.hostId;
    amt = Math.max(0, Math.min(0.6, amt));
    dir = dir >= 0 ? 1 : -1;
    const m: Record<string, unknown> = {
      t: 'hit',
      from: from.id,
      to,
      amt,
      dir,
      k: kind === null ? 'punch' : kind,
    };
    if (byAi) m.ai = Math.trunc(aiAttacker as number);
    if (to.startsWith('ai:')) {
      const host = this.hostId !== null ? this.players.get(this.hostId) : undefined;
      if (host) host.ws.send(Json.write(m));
      return;
    }
    const target = this.players.get(to);
    if (!target) return;
    // both must be close together on the road
    if (!byAi && from.state.length !== 0 && target.state.length !== 0) {
      const dx = num(from.state[0]) - num(target.state[0]);
      const ds = from.s - target.s;
      if (Math.abs(dx) > 3.2 || Math.abs(ds) > 4) return;
    }
    target.ws.send(Json.write(m));
    // let everyone else see the swing
    const fx: Record<string, unknown> = { ...m, t: 'swing' };
    const text = Json.write(fx);
    for (const q of this.players.values()) if (q !== target) q.ws.send(text);
  }

  ai(p: Player, payload: unknown): void {
    if (this.state === 'lobby' || p.id !== this.hostId) return;
    this.aiPayload = payload;
  }

  /** Called 20 times a second by the hub. */
  tick(now: number): void {
    if (this.state === 'countdown' && now >= this.startAt) this.state = 'racing';
    if (this.state === 'lobby') return;
    const ps: unknown[] = [];
    for (const p of this.players.values()) {
      if (p.state.length === 0) continue;
      ps.push([p.id, ...p.state]);
    }
    const m: Record<string, unknown> = { t: 'snap', p: ps };
    if (this.aiPayload !== null) m.ai = this.aiPayload;
    this.broadcast(m);
    // safety net: end the race 90 s after the first finisher
    if (this.firstFinishAt > 0 && now - this.firstFinishAt > 90_000) this.endRace();
  }

  private checkRaceOver(): void {
    if (this.state === 'lobby') return;
    for (const p of this.players.values()) if (p.status === 'racing') return;
    this.endRace();
  }

  private endRace(): void {
    const res: Record<string, unknown>[] = [];
    for (const p of this.players.values()) {
      res.push({ id: p.id, name: p.name, status: p.status, time: p.finishTime, s: p.s });
    }
    res.sort((a, b) => {
      const fa = a.status === 'finished';
      const fb = b.status === 'finished';
      if (fa && fb) return num(a.time) - num(b.time);
      if (fa !== fb) return fa ? -1 : 1;
      return num(b.s) - num(a.s);
    });
    const m: Record<string, unknown> = { t: 'res', race: this.raceId, players: res };
    if (this.aiPayload !== null) m.ai = this.aiPayload;
    this.broadcast(m);
    this.state = 'lobby';
    for (const p of this.players.values()) {
      p.status = 'lobby';
      p.state = [];
    }
    this.broadcastLobby();
  }

  broadcast(msg: unknown): void {
    const text = Json.write(msg);
    for (const p of this.players.values()) p.ws.send(text);
  }
}
