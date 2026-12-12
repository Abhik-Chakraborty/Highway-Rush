import * as path from 'path';
import { HttpServer } from './http/httpServer';
import { Site } from './http/site';
import { RaceHub } from './race/raceHub';

/**
 * Highway Rush server.
 *   PORT      port to listen on (Render sets this), default 8080
 *   SITE_URL  public address used in canonical tags, sitemap.xml and robots.txt
 */
function env(key: string, fallback: string): string {
  const v = process.env[key];
  return v === undefined || v.trim() === '' ? fallback : v.trim();
}

const port = parseInt(env('PORT', '8080'), 10);
const siteUrl = env('SITE_URL', env('RENDER_EXTERNAL_URL', 'http://localhost:' + port));
// resources live next to the compiled server: server/dist/ -> server/resources/
const resourcesDir = path.resolve(__dirname, '..', 'resources');

const hub = new RaceHub();
const site = new Site(siteUrl, () => hub.stats(), resourcesDir);
const server = new HttpServer(port, site.handler);
server.webSocket('/ws/race', hub);
server.start();
console.log('Highway Rush running at ' + siteUrl);
