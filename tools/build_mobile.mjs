// Assembles the static web bundle (www/) that Capacitor packages into the native iOS/Android app.
//
// Run AFTER `npm run build` (which produces server/resources/public + the page templates):
//   npm run build:mobile
//
// It copies the compiled client + assets into www/, turns the server-rendered play page into a
// standalone www/index.html, and injects window.HR_SERVER so the game's online calls (/api/health,
// /ws/race) reach the deployed server instead of the app's local webview origin. Single-player and
// saved scores (localStorage) work with no network; only online multiplayer needs HR_SERVER reachable.
//
// Set the deployed server URL with the HR_SERVER env var (no trailing slash), e.g.
//   HR_SERVER=https://highway-rush.onrender.com npm run build:mobile
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'server', 'resources', 'public');
const PAGES = path.join(ROOT, 'server', 'resources', 'pages');
const WWW = path.join(ROOT, 'www');

const SERVER = (process.env.HR_SERVER || 'https://highway-rush.onrender.com').replace(/\/+$/, '');

function main() {
  if (!fs.existsSync(path.join(PUBLIC, 'game.js'))) {
    throw new Error('server/resources/public/game.js not found — run `npm run build` first.');
  }

  // Fresh www/ from the compiled client + all static assets (game.js, fps.js, css, vo/, icons…).
  if (fs.existsSync(WWW)) fs.rmSync(WWW, { recursive: true, force: true });
  fs.mkdirSync(WWW, { recursive: true });
  fs.cpSync(PUBLIC, WWW, { recursive: true });

  // Standalone index.html from the play page: fill the server-side template placeholders and inject
  // the server URL so game.js can read it before it runs.
  let html = fs.readFileSync(path.join(PAGES, 'play.html'), 'utf8');
  html = html.split('{{SITE_URL}}').join(SERVER).split('{{CANONICAL}}').join(SERVER + '/play');

  const inject = `<script>window.HR_SERVER=${JSON.stringify(SERVER)};</script>\n`;
  if (html.includes('<script type="importmap">')) {
    html = html.replace('<script type="importmap">', inject + '<script type="importmap">');
  } else {
    html = html.replace('</head>', inject + '</head>');
  }
  fs.writeFileSync(path.join(WWW, 'index.html'), html);

  const files = fs.readdirSync(WWW).length;
  console.log(`[mobile] www/ built: ${files} top-level entries, index.html from play.html`);
  console.log(`[mobile] HR_SERVER = ${SERVER}  (override with the HR_SERVER env var)`);
}

main();
