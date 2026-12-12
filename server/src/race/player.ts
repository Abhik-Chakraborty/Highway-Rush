import type { WebSocket } from '../http/webSocket';
import type { Room } from './room';

/** One connected browser. Its game state is reported by the browser and relayed to the others. */
export class Player {
  readonly id: string;
  readonly ws: WebSocket;
  name = 'Rider';
  color = 0;
  room: Room | null = null;

  /** Last state the browser sent: [x, s, v, lat, flags, fx, fy, fz, bx, bz, roll, rx, ry, anim]. */
  state: unknown[] = [];
  s = 0; // distance along the track (m)
  lastStateAt = 0;
  status = 'lobby'; // lobby | racing | finished | busted | left
  finishTime = 0;

  // simple flood protection
  windowStart = 0;
  msgsInWindow = 0;

  constructor(id: string, ws: WebSocket) {
    this.id = id;
    this.ws = ws;
  }

  allowMessage(now: number): boolean {
    if (now - this.windowStart > 1000) {
      this.windowStart = now;
      this.msgsInWindow = 0;
    }
    return ++this.msgsInWindow <= 80;
  }
}
