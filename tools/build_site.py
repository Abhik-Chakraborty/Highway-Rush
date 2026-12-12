#!/usr/bin/env python3
"""
Builds the website pages served by the Java server.

  python3 tools/build_site.py

Reads the game from game/ and writes:
  server/src/main/resources/pages/*.html   (pages with SEO tags; {{SITE_URL}} etc. are filled in by the server)
  server/src/main/resources/public/...     (game script assets, voice lines, sounds)
Run it again after changing anything in game/ or the page text below.
"""
import json
import pathlib
import re
import shutil

ROOT = pathlib.Path(__file__).resolve().parent.parent
GAME = ROOT / "game"
RES = ROOT / "server" / "src" / "main" / "resources"
PAGES = RES / "pages"
PUBLIC = RES / "public"

SITE = "Highway Rush"
NAV = [("/", "Home"), ("/play", "Play"), ("/multiplayer", "Multiplayer"), ("/how-to-play", "How to play"), ("/scores", "My scores")]
FONTS = ('<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>'
         '<link href="https://fonts.googleapis.com/css2?family=Russo+One&family=Inter:wght@400;600;700&display=swap" rel="stylesheet">')


def head(title, desc, path, extra_ld=None, robots="index,follow"):
    """Unique <title>, meta description, canonical, Open Graph, favicon and JSON-LD for one page."""
    ld = [{
        "@context": "https://schema.org", "@type": "WebSite", "name": SITE, "url": "{{SITE_URL}}/",
    }]
    if extra_ld:
        ld += extra_ld
    ld_json = json.dumps(ld, ensure_ascii=False).replace("</", "<\\/")
    return f"""<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title}</title>
<meta name="description" content="{desc}">
<meta name="robots" content="{robots}">
<link rel="canonical" href="{{{{CANONICAL}}}}">
<meta name="theme-color" content="#0a0c10">
<meta property="og:type" content="website">
<meta property="og:site_name" content="{SITE}">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:url" content="{{{{CANONICAL}}}}">
<meta property="og:image" content="{{{{SITE_URL}}}}/og-image.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{title}">
<meta name="twitter:description" content="{desc}">
<meta name="twitter:image" content="{{{{SITE_URL}}}}/og-image.png">
<link rel="icon" href="/favicon.ico" sizes="32x32">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<script type="application/ld+json">{ld_json}</script>"""


def crumbs_ld(trail):
    return {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": i + 1, "name": name, "item": "{{SITE_URL}}" + (href if href != "/" else "/")}
        for i, (href, name) in enumerate(trail)]}


def crumbs_html(trail):
    items = []
    for i, (href, name) in enumerate(trail):
        if i == len(trail) - 1:
            items.append(f'<li><span aria-current="page">{name}</span></li>')
        else:
            items.append(f'<li><a href="{href}">{name}</a></li>')
    return f'<nav class="crumbs" aria-label="Breadcrumb"><ol>{"".join(items)}</ol></nav>'


def header(active):
    links = "".join(
        f'<a href="{h}"{" aria-current=page" if h == active else ""}{" class=cta" if h == "/play" else ""}>{n if h != "/play" else "Play now"}</a>'
        for h, n in NAV)
    return f"""<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="wrap">
 <a class="logo" href="/" aria-label="{SITE} home"><img src="/favicon.svg" alt="" width="30" height="30">Highway <span>Rush</span></a>
 <nav class="nav" aria-label="Main">{links}</nav>
</div></header>"""


FOOTER = """<footer class="foot"><div class="wrap">
 <div><b style="color:var(--ink)">Highway Rush</b><br>A free 3D bike racing and police chase game that runs in your browser.<br>© {{YEAR}} Highway Rush</div>
 <nav aria-label="Footer">
  <a href="/">Home</a><a href="/play">Play</a><a href="/multiplayer">Multiplayer</a><a href="/how-to-play">How to play</a><a href="/scores">My scores</a><a href="/sitemap.xml">Sitemap</a><a href="/llms.txt">llms.txt</a>
 </nav>
</div></footer>"""


def page(path, title, desc, body, trail=None, extra_ld=None, robots="index,follow", script=""):
    ld = list(extra_ld or [])
    if trail:
        ld.append(crumbs_ld(trail))
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
{head(title, desc, path, ld, robots)}
{FONTS}
<link rel="stylesheet" href="/assets/site.css">
</head>
<body>
{header(path)}
<main id="main" class="wrap">
{crumbs_html(trail) if trail else ""}
{body}
</main>
{FOOTER}
{script}
</body>
</html>
"""


# ------------------------------------------------------------------ pages
HOME = page("/", "Highway Rush – free 3D bike racing & police chase browser game",
    "Race 8 riders on bikes, punch rivals off their bikes, grab illegal packages and outrun the police. Play solo or online with friends, free in your browser.",
    """<section class="hero">
 <div>
  <span class="live" id="live"><i></i><span>Online races are open</span></span>
  <h1>Ride fast. Fight dirty. <span>Outrun the cops.</span></h1>
  <p class="lead">Highway Rush is a free 3D racing game that runs in your browser. Weave through two-way traffic, knock rivals off their bikes, grab illegal packages for speed, and lose the police at a junction.</p>
  <div class="btns"><a class="btn pri" href="/play">Play now – it's free</a><a class="btn" href="/multiplayer">Race your friends online</a></div>
  <p class="mut">No download, no sign-up. Works on desktop, and on phones with touch controls.</p>
 </div>
 <a class="shot" href="/play" aria-label="Play Highway Rush"><img src="/og-image.png" alt="A rider on a motorbike racing through highway traffic in Highway Rush" width="1200" height="630" loading="eager"></a>
</section>

<h2>Three ways to <span>play</span></h2>
<div class="grid">
 <div class="card"><div class="ic">🏍️</div><h3>Road Race</h3><p>3 or 5 laps against up to 8 riders. Packages make your bike faster but bring the police. <a href="/how-to-play#road-race">How it works</a></p></div>
 <div class="card"><div class="ic">🛣️</div><h3>Highway free roam</h3><p>An endless highway through countryside and towns, with jobs, junctions, police pursuits and any vehicle you can steal.</p></div>
 <div class="card"><div class="ic">🌐</div><h3>Online races</h3><p>Up to 9 real players per race, AI riders fill the empty seats. Share a 5-letter code with friends. <a href="/multiplayer">Start an online race</a></p></div>
</div>

<h2>What makes it <span>fun</span></h2>
<div class="grid">
 <div class="card"><h3>Road Rash style fights</h3><p>Punch and kick riders beside you. Too many hits and they fall off, then run back to their bike.</p></div>
 <div class="card"><h3>Police that escalate</h3><p>1–2 stars bring police bikes with batons, 3+ bring cars, up to 6 at once. Fall off near them and you're arrested.</p></div>
 <div class="card"><h3>Four maps</h3><p>Coastal, desert, city and snowy mountains, each with day, evening and night, plus rain and fog.</p></div>
 <div class="card"><h3>Your scores stay with you</h3><p>Your best scores and race history are saved in this browser. <a href="/scores">See my scores</a></p></div>
</div>

<h2>Questions</h2>
<div class="faq">
 <details><summary>Is Highway Rush free?</summary><p>Yes. It runs in any modern browser with no download or account.</p></details>
 <details><summary>How do I play with friends?</summary><p>Open <a href="/play">Play</a>, choose Road Race → Online, then create a private race and share the code. See the <a href="/multiplayer">multiplayer guide</a>.</p></details>
 <details><summary>Where are my scores saved?</summary><p>In your browser's local storage on this device. Clearing your browser data removes them. See <a href="/scores">My scores</a>.</p></details>
</div>""",
    extra_ld=[{"@context": "https://schema.org", "@type": "VideoGame", "name": SITE, "url": "{{SITE_URL}}/",
               "description": "Free 3D bike racing and police chase game in the browser, solo or online.",
               "genre": ["Racing", "Action"], "gamePlatform": "Web browser", "applicationCategory": "Game",
               "playMode": ["SinglePlayer", "MultiPlayer"], "numberOfPlayers": {"@type": "QuantitativeValue", "minValue": 1, "maxValue": 9},
               "offers": {"@type": "Offer", "price": "0", "priceCurrency": "USD"}, "image": "{{SITE_URL}}/og-image.png"},
              {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [
                  {"@type": "Question", "name": "Is Highway Rush free?", "acceptedAnswer": {"@type": "Answer", "text": "Yes. It runs in any modern browser with no download or account."}},
                  {"@type": "Question", "name": "How do I play with friends?", "acceptedAnswer": {"@type": "Answer", "text": "Open Play, choose Road Race then Online, create a private race and share the 5-letter code."}},
                  {"@type": "Question", "name": "Where are my scores saved?", "acceptedAnswer": {"@type": "Answer", "text": "In your browser's local storage on this device. Clearing browser data removes them."}}]}],
    script="""<script>fetch('/api/stats').then(r=>r.json()).then(s=>{const l=document.querySelector('#live span');if(s.players>0)l.textContent=s.players+(s.players===1?' rider':' riders')+' online now';}).catch(()=>{document.getElementById('live').hidden=true;});</script>""")

MULTI = page("/multiplayer", "Online multiplayer bike races – Highway Rush",
    "Race up to 9 real players online in Highway Rush. Quick races, private races with a 5-letter code, AI riders for empty seats, punches, packages and police.",
    """<h1>Online <span>multiplayer</span></h1>
<p class="lead">Race real people in the same Road Race: up to 9 riders per race, with AI riders filling any empty seats so every race has a full grid.</p>
<div class="btns"><a class="btn pri" href="/play">Open the game</a><a class="btn" href="/how-to-play">Controls</a></div>

<h2>Start an <span>online race</span></h2>
<div class="grid">
 <div class="card"><h3>1. Choose Online</h3><p>In the game menu pick <b>Road Race</b>, then <b>Online</b>, then <b>Find an online race</b>.</p></div>
 <div class="card"><h3>2. Quick race or private</h3><p><b>Quick race</b> puts you in any open lobby. <b>Create a private race</b> gives you a 5-letter code for friends.</p></div>
 <div class="card"><h3>3. Host starts</h3><p>The first player in the room is the host. They pick the map and 3 or 5 laps, then press <b>Start race</b>.</p></div>
</div>

<h2>What's shared <span>online</span></h2>
<div class="card"><table>
 <tr><th>Shared with everyone</th><th>Only on your screen</th></tr>
 <tr><td>The track, laps, packages, every rider's bike and position, punches, kicks, falls and run-overs, finishing order</td><td>Traffic, pedestrians and the police chasing you</td></tr>
</table></div>
<p class="mut">Each rider's own police chase runs on their own device, so the race stays smooth even on a slow connection. The host's device also drives the AI riders; if the host leaves, another player takes over.</p>

<h2>Fair play</h2>
<p class="mut">The server checks every rider's progress and only accepts a finish from a rider who reached the line. Packages go to whoever reaches them first.</p>""",
    trail=[("/", "Home"), ("/multiplayer", "Multiplayer")])

HOW = page("/how-to-play", "How to play Highway Rush – controls, police, packages",
    "Keyboard, gamepad and touch controls for Highway Rush, plus how laps, packages, police stars, fights, falling off and arrests work.",
    """<h1>How to <span>play</span></h1>
<p class="lead">Everything you need to know to win races and stay out of handcuffs.</p>

<h2>Controls</h2>
<div class="card"><table>
 <tr><th>Action</th><th>Keyboard</th><th>Touch</th></tr>
 <tr><td>Accelerate / steer</td><td><kbd>W</kbd> <kbd>A</kbd> <kbd>D</kbd> or arrow keys</td><td>GAS, ◀ ▶</td></tr>
 <tr><td>Brake, hold to reverse</td><td><kbd>S</kbd></td><td>BRK</td></tr>
 <tr><td>Nitro</td><td><kbd>Shift</kbd></td><td>NOS</td></tr>
 <tr><td>Drift</td><td><kbd>Space</kbd> + steer</td><td>–</td></tr>
 <tr><td>Punch / kick a rider beside you</td><td><kbd>X</kbd></td><td>HIT</td></tr>
 <tr><td>Get out / steal a vehicle</td><td><kbd>F</kbd></td><td>F</td></tr>
 <tr><td>Camera / rear view</td><td><kbd>V</kbd> / hold <kbd>C</kbd></td><td>VIEW / REAR</td></tr>
 <tr><td>Pause</td><td><kbd>Esc</kbd> or <kbd>P</kbd></td><td>II</td></tr>
</table></div>

<h2 id="road-race">Road Race</h2>
<p>Choose 3 or 5 laps of a 1.8 km stretch: open countryside first, then a town with zebra crossings. Every bike has the same top speed, so the race is won by skill, fights and packages.</p>

<h2>Packages and police</h2>
<div class="grid">
 <div class="card"><h3>Illegal packages</h3><p>Ride through an orange ring for +$600, +6% top speed and +1 wanted star.</p></div>
 <div class="card"><h3>Stars</h3><p>1–2 stars: police bikes ride beside you and swing batons. 3–6 stars: police cars, one per star.</p></div>
 <div class="card"><h3>Escaping</h3><p>Use traffic, drifts and junctions. Police bikes are exactly as fast as you, so nitro alone won't lose them.</p></div>
</div>

<h2>Falling off and arrests</h2>
<p>Hard crashes or too many hits knock you off. Your rider runs back and lifts the bike. If police are waiting at your bike when you get there, you're arrested. While you're down, other riders can run you over and send you flying again.</p>
<p><a class="btn pri" href="/play">Try it now</a></p>""",
    trail=[("/", "Home"), ("/how-to-play", "How to play")])

SCORES = page("/scores", "My scores and race history – Highway Rush",
    "Your Highway Rush best scores, wins and recent races, saved in this browser on this device.",
    """<h1>My <span>scores</span></h1>
<p class="lead">Your results are saved in this browser on this device. They are not uploaded anywhere. Clearing your browser data removes them.</p>
<div id="who" class="mut"></div>
<div class="stats" id="stats"></div>
<h2>Recent runs</h2>
<div id="hist"></div>
<div class="btns"><a class="btn pri" href="/play">Play again</a><button class="btn" id="clear" type="button">Clear my history</button></div>""",
    trail=[("/", "Home"), ("/scores", "My scores")], robots="noindex,follow",
    script="""<script>
(function(){
 const KEY='hr-profile-v1';let p=null;try{p=JSON.parse(localStorage.getItem(KEY)||'null')}catch(e){}
 const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 const t=v=>v?Math.floor(v/60)+':'+(v%60).toFixed(1).padStart(4,'0'):'–';
 const st=document.getElementById('stats'),h=document.getElementById('hist');
 if(!p){st.innerHTML='';h.innerHTML='<div class="empty">No runs yet. <a href="/play">Play a race</a> and your results will appear here.</div>';document.getElementById('clear').hidden=true;return;}
 document.getElementById('who').textContent='Player: '+(p.name||'Player 1')+' · playing since '+new Date(p.created).toLocaleDateString();
 const card=(v,l)=>`<div class="stat"><b>${v}</b><span>${l}</span></div>`;
 st.innerHTML=card((p.highwayBest||0).toLocaleString(),'Best highway score')+card(p.races||0,'Races')+card(p.wins||0,'Wins')+card(p.podiums||0,'Podiums')+card(t(p.bestTimes&&p.bestTimes['3']),'Best 3-lap time')+card(t(p.bestTimes&&p.bestTimes['5']),'Best 5-lap time')+card('$'+(p.totalCash||0).toLocaleString(),'Cash earned');
 const rows=(p.history||[]).map(e=>{const d=new Date(e.date).toLocaleString();
  const res=e.mode==='race'?(e.result==='busted'?'Busted':(e.place+' of '+e.of+' · '+t(e.time))):('Score '+(e.score||0).toLocaleString()+' · '+(e.dist||0)+' km');
  return `<tr><td>${esc(d)}</td><td>${e.mode==='race'?(e.online?'Online race':'Road race')+' · '+e.laps+' laps':'Highway'}</td><td>${esc(e.map)}</td><td>${esc(res)}</td><td>$${(e.cash||0).toLocaleString()}</td></tr>`;}).join('');
 h.innerHTML=rows?`<div class="card" style="overflow-x:auto"><table><tr><th>When</th><th>Mode</th><th>Map</th><th>Result</th><th>Cash</th></tr>${rows}</table></div>`:'<div class="empty">No runs yet.</div>';
 document.getElementById('clear').onclick=()=>{if(confirm('Delete your saved scores and history on this device?')){localStorage.removeItem(KEY);location.reload();}};
})();
</script>""")

NOT_FOUND = page("/404", "Page not found – Highway Rush",
    "This page doesn't exist. Head back to Highway Rush to race, or check the how-to-play guide.",
    """<section class="nf">
 <div class="code">404</div>
 <h1>You took a <span>wrong turn</span></h1>
 <p class="lead" style="margin:0 auto">This road doesn't go anywhere. The page you're looking for doesn't exist or has moved.</p>
 <div class="btns"><a class="btn pri" href="/play">Play Highway Rush</a><a class="btn" href="/">Home</a><a class="btn" href="/how-to-play">How to play</a></div>
</section>""", robots="noindex,follow")

LLMS = """# Highway Rush

> Highway Rush is a free 3D bike racing and police chase game that runs in the browser. Players race up to 8 AI riders or up to 9 real players online, punch and kick rivals off their bikes, collect illegal packages for speed (which raise their police wanted level), and escape police bikes and cars.

## Pages
- [Home]({{SITE_URL}}/): overview of the game, modes and features
- [Play]({{SITE_URL}}/play): the game itself (WebGL, runs in the browser)
- [Multiplayer]({{SITE_URL}}/multiplayer): how online races, lobbies and race codes work
- [How to play]({{SITE_URL}}/how-to-play): controls, laps, packages, police stars, falling off and arrests
- [My scores]({{SITE_URL}}/scores): the player's own scores, stored only in their browser

## Facts
- Modes: Road Race (3 or 5 laps of 1.8 km), Highway free roam, Strike Ops 5v5 arena shooter
- Maps: coastal, desert, city, snowy mountains
- Online: up to 9 players per race; AI riders fill empty seats; private races use a 5-letter code
- Player data (scores, history) is stored in the browser's local storage, not on the server
- Server: Java 21, WebSocket at /ws/race
"""


def play_page():
    """The game page: the game's own HTML with SEO head tags and a link row added."""
    src = (GAME / "index.html").read_text(encoding="utf-8")
    seo = head("Play Highway Rush – race, fight and outrun the police",
               "Play Highway Rush free in your browser: road races with up to 8 rivals, online races with friends, highway free roam and police chases.",
               "/play", [crumbs_ld([("/", "Home"), ("/play", "Play")])])
    src = re.sub(r"<meta charset=\"utf-8\">\s*", "", src, count=1)
    src = re.sub(r"<title>.*?</title>", "", src, count=1, flags=re.S)
    src = re.sub(r'<meta name="claude:search"[^>]*>\s*', "", src, count=1)
    src = src.replace("<head>", "<head>\n" + seo.replace('<meta name="viewport" content="width=device-width,initial-scale=1">\n', ""), 1)
    links = ('<nav class="gnav" aria-label="Site"><a href="/">Home</a> › <span aria-current="page">Play</span>'
             '<span class="gsep">·</span><a href="/how-to-play">How to play</a><a href="/multiplayer">Multiplayer</a><a href="/scores">My scores</a></nav>')
    style = ("<style>.gnav{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:12.5px;color:var(--mut);margin:14px 0 0;padding-top:12px;border-top:1px solid var(--line)}"
             ".gnav a{color:var(--mut);text-decoration:none}.gnav a:hover{color:var(--ink)}.gnav .gsep{opacity:.5}</style>")
    marker = '  <div class="keys">'
    assert marker in src, "menu keys row not found"
    src = src.replace(marker, links + "\n" + marker, 1).replace("</head>", style + "\n</head>", 1)
    src = src.replace("from './fps.js'", "from '/fps.js'")
    return src


def main():
    PAGES.mkdir(parents=True, exist_ok=True)
    (PAGES / "home.html").write_text(HOME, encoding="utf-8")
    (PAGES / "multiplayer.html").write_text(MULTI, encoding="utf-8")
    (PAGES / "how-to-play.html").write_text(HOW, encoding="utf-8")
    (PAGES / "scores.html").write_text(SCORES, encoding="utf-8")
    (PAGES / "404.html").write_text(NOT_FOUND, encoding="utf-8")
    (PAGES / "llms.txt").write_text(LLMS, encoding="utf-8")
    (PAGES / "play.html").write_text(play_page(), encoding="utf-8")
    shutil.copy(GAME / "fps.js", PUBLIC / "fps.js")
    for sub in ("vo", "sfx"):
        if (PUBLIC / sub).exists():
            shutil.rmtree(PUBLIC / sub)
        shutil.copytree(GAME / sub, PUBLIC / sub)
    print("Built pages:", ", ".join(sorted(p.name for p in PAGES.iterdir())))


if __name__ == "__main__":
    main()
