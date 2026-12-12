import * as http from 'http';
import { Socket } from 'net';
import { WebSocket, WebSocketListener, acceptKey } from './webSocket';

/**
 * Tiny HTTP/1.1 server built on Node's built-in `http` module (no framework)
 * with WebSocket upgrade support. Handles GET/HEAD with keep-alive; that is all
 * a static game site plus a socket endpoint needs. A faithful port of the Java
 * HttpServer: same routes, same response shape and the same security headers.
 */

export interface HttpRequest {
  readonly method: string;
  readonly path: string;
  readonly query: string;
  readonly headers: http.IncomingHttpHeaders;
  header(name: string): string | undefined;
}

export class HttpResponse {
  status = 200;
  headers: Record<string, string> = {};
  body: Buffer = Buffer.alloc(0);

  static of(status: number, type: string, body: Buffer): HttpResponse {
    const r = new HttpResponse();
    r.status = status;
    r.headers['Content-Type'] = type;
    r.body = body;
    return r;
  }

  static text(status: number, type: string, body: string): HttpResponse {
    return HttpResponse.of(status, type, Buffer.from(body, 'utf8'));
  }

  static redirect(location: string): HttpResponse {
    const r = HttpResponse.text(301, 'text/plain; charset=utf-8', 'Moved');
    r.headers['Location'] = location;
    return r;
  }
}

export type Handler = (req: HttpRequest) => HttpResponse;

export class HttpServer {
  private readonly sockets = new Map<string, WebSocketListener>();

  constructor(
    private readonly port: number,
    private readonly handler: Handler,
  ) {}

  webSocket(path: string, listener: WebSocketListener): void {
    this.sockets.set(path, listener);
  }

  start(): void {
    const server = http.createServer((req, res) => this.serve(req, res));
    server.on('upgrade', (req, socket, head) => this.upgrade(req, socket as Socket, head));
    server.on('clientError', (_err, socket) => {
      try {
        (socket as Socket).destroy();
      } catch {
        // ignore
      }
    });
    server.keepAliveTimeout = 20_000;
    server.headersTimeout = 22_000;
    server.requestTimeout = 0;
    server.listen(this.port, () => {
      console.log(`Listening on port ${this.port}`);
    });
  }

  private serve(req: http.IncomingMessage, res: http.ServerResponse): void {
    req.resume(); // drain any request body (we only serve GET/HEAD)
    const method = (req.method ?? 'GET').toUpperCase();
    const { path, query } = splitTarget(req.url ?? '/');
    const head = method === 'HEAD';

    let response: HttpResponse;
    if (method !== 'GET' && !head) {
      response = HttpResponse.text(405, 'text/plain; charset=utf-8', 'Method not allowed');
      response.headers['Allow'] = 'GET, HEAD';
    } else {
      const info: HttpRequest = {
        method,
        path,
        query,
        headers: req.headers,
        header(name: string): string | undefined {
          const v = req.headers[name.toLowerCase()];
          return Array.isArray(v) ? v[0] : v;
        },
      };
      try {
        response = this.handler(info);
      } catch (e) {
        console.warn(`handler error on ${path}: ${String(e)}`);
        response = HttpResponse.text(500, 'text/plain; charset=utf-8', 'Server error');
      }
    }

    const headers: Record<string, string> = {
      'Content-Length': String(response.body.length),
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      ...response.headers,
    };
    res.writeHead(response.status, headers);
    if (head) res.end();
    else res.end(response.body);
  }

  private upgrade(req: http.IncomingMessage, socket: Socket, head: Buffer): void {
    const { path } = splitTarget(req.url ?? '/');
    const listener = this.sockets.get(path);
    const upgradeHeader = String(req.headers['upgrade'] ?? '');
    if (!listener || upgradeHeader.toLowerCase() !== 'websocket') {
      socket.destroy();
      return;
    }
    const keyHeader = req.headers['sec-websocket-key'];
    const key = Array.isArray(keyHeader) ? keyHeader[0] : keyHeader;
    if (!key) {
      socket.write('HTTP/1.1 400 Bad Request\r\nContent-Length: 11\r\nConnection: close\r\n\r\nMissing key');
      socket.destroy();
      return;
    }
    let accept: string;
    try {
      accept = acceptKey(key);
    } catch {
      socket.destroy();
      return;
    }
    const handshake =
      'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      'Sec-WebSocket-Accept: ' +
      accept +
      '\r\n\r\n';
    socket.write(handshake);
    new WebSocket(socket, listener, head);
  }
}

function splitTarget(target: string): { path: string; query: string } {
  let path = target;
  let query = '';
  const q = target.indexOf('?');
  if (q >= 0) {
    path = target.substring(0, q);
    query = target.substring(q + 1);
  }
  try {
    // keep '+' literal (matches the Java URLDecoder trick), percent-decode the rest
    path = decodeURIComponent(path);
  } catch {
    path = '/';
  }
  return { path, query };
}
