import { Socket } from 'net';
import { createHash } from 'crypto';

/**
 * Minimal RFC 6455 WebSocket connection (server side): text frames, ping/pong,
 * close. A faithful port of the Java WebSocket, adapted to Node's event-driven
 * sockets: incoming bytes are buffered and parsed into frames as they arrive.
 * One instance per connected browser.
 */

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_MESSAGE = 256 * 1024;

export interface WebSocketListener {
  onOpen(ws: WebSocket): void;
  onText(ws: WebSocket, text: string): void;
  onClose(ws: WebSocket): void;
}

export function acceptKey(key: string): string {
  return createHash('sha1')
    .update(key.trim() + GUID, 'ascii')
    .digest('base64');
}

export class WebSocket {
  private readonly socket: Socket;
  private readonly listener: WebSocketListener;
  private closedFlag = false;
  private closeFired = false;
  private attachmentValue: unknown = null;
  readonly remote: string;

  private buf: Buffer = Buffer.alloc(0);
  private fragments: Buffer[] = [];
  private fragmentsLen = 0;
  private fragmentOp = -1;

  constructor(socket: Socket, listener: WebSocketListener, head?: Buffer) {
    this.socket = socket;
    this.listener = listener;
    this.remote = `${socket.remoteAddress ?? '?'}:${socket.remotePort ?? 0}`;
    socket.setTimeout(45_000);
    socket.setNoDelay(true);
    socket.on('data', (d: Buffer) => this.onData(d));
    socket.on('timeout', () => this.terminate());
    socket.on('error', () => this.terminate());
    socket.on('close', () => this.fireClose());
    try {
      listener.onOpen(this);
    } catch {
      // listener error on open: keep the socket, let normal flow continue
    }
    if (head && head.length) this.onData(head);
  }

  attachment<T = unknown>(): T {
    return this.attachmentValue as T;
  }

  attach(o: unknown): void {
    this.attachmentValue = o;
  }

  isOpen(): boolean {
    return !this.closedFlag;
  }

  // ------------------------------------------------------------ reading
  private onData(chunk: Buffer): void {
    if (this.closedFlag) return;
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    try {
      this.parseFrames();
    } catch {
      this.terminate();
    }
  }

  private parseFrames(): void {
    for (;;) {
      if (this.closedFlag) return;
      const buf = this.buf;
      if (buf.length < 2) return;
      const b0 = buf[0];
      const b1 = buf[1];
      const fin = (b0 & 0x80) !== 0;
      const op = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (buf.length < offset + 2) return;
        len = buf.readUInt16BE(offset);
        offset += 2;
      } else if (len === 127) {
        if (buf.length < offset + 8) return;
        const hi = buf.readUInt32BE(offset);
        const lo = buf.readUInt32BE(offset + 4);
        len = hi * 0x1_0000_0000 + lo;
        offset += 8;
      }
      if (len > MAX_MESSAGE) {
        this.close(1009);
        return;
      }
      const need = offset + (masked ? 4 : 0) + len;
      if (buf.length < need) return;
      let mask: Buffer | null = null;
      if (masked) {
        mask = buf.subarray(offset, offset + 4);
        offset += 4;
      }
      const payload = Buffer.from(buf.subarray(offset, offset + len));
      if (mask) {
        for (let k = 0; k < payload.length; k++) payload[k] ^= mask[k & 3];
      }
      this.buf = buf.subarray(need);
      this.handleFrame(fin, op, payload);
    }
  }

  private handleFrame(fin: boolean, op: number, payload: Buffer): void {
    switch (op) {
      case 0x0: // continuation
        if (this.fragmentOp < 0) {
          this.close(1002);
          return;
        }
        this.fragments.push(payload);
        this.fragmentsLen += payload.length;
        if (this.fragmentsLen > MAX_MESSAGE) {
          this.close(1009);
          return;
        }
        if (fin) {
          const full = Buffer.concat(this.fragments, this.fragmentsLen);
          const wasText = this.fragmentOp === 0x1;
          this.fragments = [];
          this.fragmentsLen = 0;
          this.fragmentOp = -1;
          if (wasText) this.deliver(full.toString('utf8'));
        }
        break;
      case 0x1: // text
      case 0x2: // binary (ignored, but keeps framing correct)
        if (fin) {
          if (op === 0x1) this.deliver(payload.toString('utf8'));
        } else {
          this.fragmentOp = op;
          this.fragments = [payload];
          this.fragmentsLen = payload.length;
        }
        break;
      case 0x8: // close
        this.sendFrameUnchecked(0x8, payload.length >= 2 ? payload.subarray(0, 2) : Buffer.alloc(0));
        this.closedFlag = true;
        this.socket.end();
        break;
      case 0x9: // ping
        this.sendFrame(0xa, payload);
        break;
      case 0xa: // pong
        break;
      default:
        this.close(1002);
    }
  }

  private deliver(text: string): void {
    if (this.closedFlag) return;
    try {
      this.listener.onText(this, text);
    } catch {
      // a handler error must not take the connection down
    }
  }

  // ------------------------------------------------------------ writing
  send(text: string): void {
    if (this.closedFlag) return;
    try {
      this.sendFrame(0x1, Buffer.from(text, 'utf8'));
    } catch {
      this.terminate();
    }
  }

  close(code: number): void {
    if (this.closedFlag) return;
    this.closedFlag = true;
    try {
      this.sendFrameUnchecked(0x8, Buffer.from([(code >> 8) & 0xff, code & 0xff]));
    } catch {
      // ignore
    }
    try {
      this.socket.end();
    } catch {
      // ignore
    }
    this.socket.destroy();
  }

  private terminate(): void {
    this.closedFlag = true;
    try {
      this.socket.destroy();
    } catch {
      // ignore
    }
    this.fireClose();
  }

  private fireClose(): void {
    if (this.closeFired) return;
    this.closeFired = true;
    this.closedFlag = true;
    try {
      this.listener.onClose(this);
    } catch {
      // ignore
    }
  }

  private sendFrame(op: number, data: Buffer): void {
    if (this.closedFlag && op !== 0x8) return;
    this.sendFrameUnchecked(op, data);
  }

  private sendFrameUnchecked(op: number, data: Buffer): void {
    const n = data.length;
    let header: Buffer;
    if (n < 126) {
      header = Buffer.from([0x80 | op, n]);
    } else if (n < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | op;
      header[1] = 126;
      header.writeUInt16BE(n, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | op;
      header[1] = 127;
      // n is well under 2^53, so split into two 32-bit words
      header.writeUInt32BE(Math.floor(n / 0x1_0000_0000), 2);
      header.writeUInt32BE(n >>> 0, 6);
    }
    this.socket.write(header);
    if (n > 0) this.socket.write(data);
  }
}
