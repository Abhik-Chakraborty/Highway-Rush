import * as fs from 'fs';
import * as path from 'path';
import { HttpRequest, HttpResponse, Handler } from './httpServer';
import * as Json from '../json/json';

/**
 * Website routes: HTML pages (with absolute canonical URLs filled in), static
 * game files, sitemap.xml, robots.txt, llms.txt, a small JSON API and a custom
 * 404 page. A faithful port of the Java Site. Resources are read from disk
 * (server/resources) and cached in memory.
 */

export type StatsSupplier = () => Record<string, number>;

/** path -> page template in /pages. Order = sitemap order. */
const PAGES = new Map<string, string>([
  ['/', 'home.html'],
  ['/play', 'play.html'],
  ['/multiplayer', 'multiplayer.html'],
  ['/how-to-play', 'how-to-play.html'],
  ['/scores', 'scores.html'],
]);

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8',
  webmanifest: 'application/manifest+json; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  ico: 'image/x-icon',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  txt: 'text/plain; charset=utf-8',
  xml: 'application/xml; charset=utf-8',
};

export class Site {
  private readonly siteUrl: string;
  private readonly lastmod = new Date().toISOString().slice(0, 10);
  private readonly stats: StatsSupplier;
  private readonly resourcesDir: string;
  private readonly cache = new Map<string, Buffer | null>();

  constructor(siteUrl: string, stats: StatsSupplier, resourcesDir: string) {
    this.siteUrl = siteUrl.endsWith('/') ? siteUrl.slice(0, -1) : siteUrl;
    this.stats = stats;
    this.resourcesDir = resourcesDir;
  }

  /** The request handler, bound so it can be passed straight to HttpServer. */
  readonly handler: Handler = (req: HttpRequest): HttpResponse => this.handle(req);

  private handle(req: HttpRequest): HttpResponse {
    const reqPath = req.path;

    // one canonical form for every page: no trailing slash, no index.html
    if (reqPath.length > 1 && reqPath.endsWith('/')) {
      return HttpResponse.redirect(reqPath.replace(/\/+$/, ''));
    }
    if (reqPath === '/index.html') return HttpResponse.redirect('/');

    const page = PAGES.get(reqPath);
    if (page) return this.html(200, page, reqPath);

    switch (reqPath) {
      case '/robots.txt':
        return cached(HttpResponse.text(200, TYPES.txt, this.robots()), 3600);
      case '/sitemap.xml':
        return cached(HttpResponse.text(200, TYPES.xml, this.sitemap()), 3600);
      case '/llms.txt':
        return cached(HttpResponse.text(200, TYPES.txt, this.fill(this.load('/pages/llms.txt'), '/llms.txt')), 3600);
      case '/api/health':
        return noStore(HttpResponse.text(200, TYPES.json, '{"ok":true}'));
      case '/api/stats':
        return noStore(HttpResponse.text(200, TYPES.json, Json.write(this.stats())));
      default:
        break;
    }

    if (reqPath.includes('..') || reqPath.includes('//')) return this.notFound();
    const body = this.resource('/public' + reqPath);
    if (body === null) return this.notFound();
    const ext = reqPath.substring(reqPath.lastIndexOf('.') + 1).toLowerCase();
    const r = HttpResponse.of(200, TYPES[ext] ?? 'application/octet-stream', body);
    // Code and audio change often while the game is being built, so make the browser revalidate them every load instead of serving a stale cached copy (reused filenames like bribe-offer.mp3 otherwise play old audio for up to a day). Images/fonts rarely change, so they stay cached.
    const revalidate = ext === 'js' || ext === 'css' || ext === 'mp3' || ext === 'm4a' || ext === 'wav' || ext === 'ogg';
    r.headers['Cache-Control'] = revalidate ? 'no-cache' : 'public, max-age=86400';
    return r;
  }

  private html(status: number, page: string, reqPath: string): HttpResponse {
    const body = this.fill(this.load('/pages/' + page), reqPath);
    const r = HttpResponse.text(status, TYPES.html, body);
    r.status = status;
    r.headers['Cache-Control'] = 'no-cache';
    r.headers['Content-Security-Policy-Report-Only'] =
      "default-src 'self' https://cdn.jsdelivr.net https://fonts.googleapis.com https://fonts.gstatic.com 'unsafe-inline' data: blob: ws: wss:";
    return r;
  }

  private notFound(): HttpResponse {
    const r = this.html(404, '404.html', '/404');
    r.status = 404;
    return r;
  }

  private fill(tpl: string, reqPath: string): string {
    return tpl
      .split('{{SITE_URL}}')
      .join(this.siteUrl)
      .split('{{CANONICAL}}')
      .join(this.siteUrl + (reqPath === '/' ? '/' : reqPath))
      .split('{{YEAR}}')
      .join(String(new Date().getFullYear()))
      .split('{{LASTMOD}}')
      .join(this.lastmod);
  }

  private robots(): string {
    return (
      '# Highway Rush\n' +
      'User-agent: *\n' +
      'Allow: /\n' +
      'Disallow: /api/\n' +
      'Disallow: /ws/\n\n' +
      'Sitemap: ' +
      this.siteUrl +
      '/sitemap.xml\n'
    );
  }

  private sitemap(): string {
    let b = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
    const priority = ['1.0', '0.9', '0.8', '0.7', '0.5'];
    let k = 0;
    for (const p of PAGES.keys()) {
      if (p === '/scores') continue; // personal page, marked noindex
      b +=
        '  <url><loc>' +
        this.siteUrl +
        (p === '/' ? '/' : p) +
        '</loc><lastmod>' +
        this.lastmod +
        '</lastmod><priority>' +
        priority[Math.min(k++, priority.length - 1)] +
        '</priority></url>\n';
    }
    return b + '</urlset>\n';
  }

  private load(name: string): string {
    const b = this.resource(name);
    if (b === null) throw new Error('Missing resource ' + name);
    return b.toString('utf8');
  }

  private resource(name: string): Buffer | null {
    if (this.cache.has(name)) return this.cache.get(name) ?? null;
    // name always starts with '/'; resolve under resourcesDir and guard traversal
    const full = path.join(this.resourcesDir, name);
    const root = path.resolve(this.resourcesDir);
    if (!path.resolve(full).startsWith(root)) {
      this.cache.set(name, null);
      return null;
    }
    try {
      const b = fs.readFileSync(full);
      this.cache.set(name, b);
      return b;
    } catch {
      this.cache.set(name, null);
      return null;
    }
  }
}

function cached(r: HttpResponse, seconds: number): HttpResponse {
  r.headers['Cache-Control'] = 'public, max-age=' + seconds;
  return r;
}

function noStore(r: HttpResponse): HttpResponse {
  r.headers['Cache-Control'] = 'no-store';
  return r;
}
