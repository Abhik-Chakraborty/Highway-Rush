# Highway Rush

A free 3D bike racing and police chase game that runs in the browser, with online races for up to 9 players.

- **Game**: Three.js and TypeScript (`game/src/`), compiled to browser ES modules
- **Server**: Node.js and TypeScript (`server/src/`), no frameworks or runtime dependencies: HTTP, WebSocket, race rooms, website pages, SEO files
- **Build tool**: TypeScript (`tools/build_site.ts`), generates the website pages from the game
- **Player data**: stored in each player's browser (`localStorage`), not on the server

TypeScript is used only to build the project; the running server has **no runtime dependencies** — it uses Node's built-in modules only (`http`, `net`, `crypto`, `fs`).

## Run it locally

You need Node.js 20 or newer.

```sh
npm install
npm run build
npm start
# open http://localhost:8080
```

Or just `./run-local.sh`, which runs all three.

Open the game in two browser windows, choose **Road Race → Online**, create a private race in one window and join it with the code in the other.

## Deploy to Render

1. Push this folder to a GitHub repository.
2. In Render: **New → Blueprint**, pick the repository. Render reads `render.yaml` and builds the `Dockerfile`.
3. Wait for the first deploy. The site is live at `https://<service-name>.onrender.com`.

That's it: canonical tags, `sitemap.xml` and `robots.txt` use Render's address automatically (`RENDER_EXTERNAL_URL`).
If you add a custom domain later, add it in Render under **Settings → Custom Domains** and set the `SITE_URL` environment variable to it (for example `https://www.highwayrush.in`).

Notes for the free plan:
- The service sleeps after 15 minutes without visitors; the first visit after that takes up to a minute to wake it.
- Render supports WebSockets on all plans, so online races work on the free plan.

## Project layout

```
game/                      the game (edit here)
  index.html               the page shell: menu, HUD and touch controls markup
  src/
    game.ts                the whole game: rendering, physics, AI, police, multiplayer client
    fps.ts                 Strike Ops 5v5 mode
    three.d.ts             ambient types for the CDN-loaded three.js
  dist/                    compiled browser ES modules (game.js, fps.js) — build output
  vo/  sfx/                police voice lines and fall sounds
tools/
  build_site.ts            builds the website pages from game/ and the page text
  scripts/scores.html      the /scores page's client script
server/
  src/
    main.ts                starts the server (PORT, SITE_URL)
    http/httpServer.ts     HTTP/1.1 on Node's http module + WebSocket upgrade
    http/webSocket.ts      RFC 6455 frames, hand-rolled on raw sockets
    http/site.ts           pages, static files, sitemap.xml, robots.txt, llms.txt, /api/*, 404
    json/json.ts           tiny JSON reader/writer
    race/raceHub.ts        matchmaking: quick race, private race codes, message routing
    race/room.ts           one race: 9 seats, host, seed, packages, finish order, results
    race/player.ts         one connected browser
  resources/
    pages/                 generated HTML pages (do not edit by hand, run npm run build:site)
    public/                favicon, og-image, site.css, game assets
  dist/                    compiled server (build output)
Dockerfile  render.yaml  package.json
```

Build scripts (see `package.json`):

```sh
npm run build          # client + site pages + server
npm run build:client   # game/src -> game/dist (tsc)
npm run build:site     # regenerate server/resources/pages and copy game assets
npm run build:server   # server/src -> server/dist (tsc)
npm run typecheck      # type-check everything without emitting
```

After changing anything in `game/` or the page text in `tools/build_site.ts`, run `npm run build` (or `npm run build:client && npm run build:site`).

## How online races work

- The server owns the room: who is in it, the host, the random seed, which packages are taken, and the finishing order.
- Every browser builds the same track from the server's seed, simulates its own bike, and sends its position 20 times a second. The server relays everyone's positions 20 times a second, and each browser shows the other riders about 0.1 s behind, smoothed.
- The host's browser also drives the AI riders that fill empty seats. If the host leaves, the next player takes over.
- Punches, kicks and run-overs are sent to the server, which checks both riders are side by side before passing the hit on.
- The server rejects impossible jumps in distance and only accepts a finish from a rider who reached the line.
- Traffic, pedestrians and each rider's own police chase run locally on that rider's device.

WebSocket messages (JSON, field `t`):

| From browser | Meaning |
|---|---|
| `join {name, mode: quick/create/code, code?, map?, laps?}` | join a race |
| `cfg {map?, laps?}` / `start` | host only, in the lobby |
| `s {d:[x, s, v, lat, flags, …]}` | my bike, 20/s |
| `ai {r:[…]}` | host only, AI riders, 10/s |
| `hit {to, amt, dir, k}` | punch / kick / run-over |
| `pkg {i}` / `fin {time}` / `bust` / `leave` | |

| From server | Meaning |
|---|---|
| `joined` / `lobby` | room code, players, host, map, laps |
| `go` | race starts: seed, map, laps, grid order |
| `snap` | everyone's positions + AI riders, 20/s |
| `hit`, `pkg`, `fin`, `bust`, `host`, `left`, `res`, `error` | events |

## Website and SEO

Every page has its own title, meta description, canonical URL, Open Graph and Twitter tags, and JSON-LD (WebSite, VideoGame, FAQ, BreadcrumbList).
The server also serves `/sitemap.xml`, `/robots.txt`, `/llms.txt`, a favicon set, a web app manifest and a custom 404 page.
URLs have one form only: `/play/` and `/index.html` redirect to `/play` and `/`.

## Player scores

Scores, wins, best lap times and the last 50 runs are saved in the browser under the `hr-profile-v1` key.
They show in the game menu and on `/scores`. Clearing browser data removes them.
