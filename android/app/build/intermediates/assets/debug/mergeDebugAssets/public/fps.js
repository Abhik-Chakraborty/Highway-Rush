// @ts-nocheck
// Strike Ops — a 5v5 tactical first-person mode for Highway Rush.
// Attackers plant a charge at site A or B; defenders stop them or defuse it. First to 8 rounds.
// Faithful TypeScript port of the original fps.js: logic unchanged. Type-checking
// is disabled here because the loosely-typed Three.js code was preserved verbatim;
// tsc still transpiles it to the browser ES module served as fps.js.
import * as THREE from 'three';
export const FPS_MAPS = {
    coastal: [{ name: 'Harbor', seed: 1103, v: 0 }, { name: 'Lighthouse', seed: 2207, v: 1 }],
    desert: [{ name: 'Mesa Ruins', seed: 3301, v: 1 }, { name: 'Canyon Outpost', seed: 4409, v: 0 }],
    city: [{ name: 'Downtown', seed: 5501, v: 0 }, { name: 'Metro Yard', seed: 6607, v: 1 }],
    snow: [{ name: 'Ice Station', seed: 7703, v: 1 }, { name: 'Ridge Lodge', seed: 8807, v: 0 }]
};
const THEMES = {
    coastal: { floor: '#cbb88f', floor2: '#b9a57a', wall: '#e2dccd', trim: '#2d6f96', crate: '#8a6a4a', tall: ['#2d6f96', '#c0392b', '#e0a030'], ground: 0x2a6f95, sky: 0x8fc3ea, fog: 0xbfd9ea, sun: 0xffffff, sunI: 2.6, amb: 1.0, brick: false },
    desert: { floor: '#d6ad70', floor2: '#c99c5e', wall: '#c98d55', trim: '#8a4b2a', crate: '#7a5a3a', tall: ['#a0522d', '#6b4c2a', '#c27c3e'], ground: 0xc89c63, sky: 0xf0c98f, fog: 0xe9cfa3, sun: 0xffe2b8, sunI: 2.9, amb: .9, brick: false },
    city: { floor: '#55585e', floor2: '#4a4d52', wall: '#8d8f94', trim: '#9b4a3c', crate: '#7c8086', tall: ['#3a6ea5', '#2e7d4f', '#9b4a3c'], ground: 0x3a3d42, sky: 0x3b4d7a, fog: 0x5a6178, sun: 0xffb27a, sunI: 1.6, amb: .8, brick: true },
    snow: { floor: '#e8edf2', floor2: '#d6dde6', wall: '#7a6a5a', trim: '#4a5d6e', crate: '#5a4636', tall: ['#4a5d6e', '#8a3b32', '#2f5a3e'], ground: 0xe8edf2, sky: 0xc9d3de, fog: 0xdfe5ec, sun: 0xf2f4ff, sunI: 1.4, amb: 1.15, brick: false }
};
const W_ = {
    knife: { slot: 3, name: 'Knife', price: 0, dmg: 40, rate: 1.7, melee: true, speed: 5.6 },
    glock: { slot: 2, name: 'Glock-18', price: 200, dmg: 28, rate: 6.6, mag: 20, res: 120, reload: 2.2, spread: .011, move: .035, recoil: .012, arm: .47, side: 'att', kill: 300, fall: .85, speed: 5.4, snd: 'p' },
    usp: { slot: 2, name: 'USP-S', price: 200, dmg: 35, rate: 5.5, mag: 12, res: 24, reload: 2.2, spread: .007, move: .03, recoil: .016, arm: .5, side: 'def', kill: 300, fall: .85, speed: 5.4, snd: 's' },
    deagle: { slot: 2, name: 'Desert Eagle', price: 700, dmg: 63, rate: 3.6, mag: 7, res: 35, reload: 2.2, spread: .009, move: .07, recoil: .05, arm: .93, kill: 300, fall: .86, speed: 5.3, snd: 'd' },
    mp9: { slot: 1, name: 'MP9', price: 1250, dmg: 26, rate: 14, mag: 30, res: 120, reload: 2.1, spread: .016, move: .025, recoil: .009, arm: .6, kill: 600, fall: .78, speed: 5.4, snd: 'm' },
    p90: { slot: 1, name: 'P90', price: 2350, dmg: 26, rate: 14, mag: 50, res: 100, reload: 3.3, spread: .02, move: .03, recoil: .007, arm: .69, kill: 300, fall: .8, speed: 5.3, snd: 'm' },
    nova: { slot: 1, name: 'Nova', price: 1050, dmg: 26, pellets: 9, rate: 1.1, mag: 8, res: 32, reload: 2.8, spread: .065, move: .07, recoil: .06, arm: .5, kill: 900, fall: .6, speed: 5.2, snd: 'n' },
    ak: { slot: 1, name: 'AK-47', price: 2700, dmg: 36, rate: 10, mag: 30, res: 90, reload: 2.5, spread: .005, move: .09, recoil: .019, arm: .775, side: 'att', kill: 300, fall: .98, speed: 4.9, snd: 'r' },
    m4: { slot: 1, name: 'M4A1', price: 2900, dmg: 33, rate: 11, mag: 30, res: 90, reload: 3.1, spread: .0045, move: .08, recoil: .015, arm: .7, side: 'def', kill: 300, fall: .97, speed: 5.0, snd: 'r' },
    awp: { slot: 1, name: 'AWP', price: 4750, dmg: 115, rate: .7, mag: 5, res: 30, reload: 3.7, spread: .12, scoped: .0006, move: .2, recoil: .09, arm: .97, kill: 100, fall: .99, speed: 4.4, snd: 'a', scope: true },
    he: { slot: 4, name: 'HE grenade', price: 300, nade: 'he' }, flash: { slot: 4, name: 'Flashbang', price: 200, nade: 'flash' }, smoke: { slot: 4, name: 'Smoke', price: 300, nade: 'smoke' },
    kevlar: { gear: 1, name: 'Kevlar vest', price: 650 }, helmet: { gear: 2, name: 'Kevlar + helmet', price: 1000 }, kit: { gear: 3, name: 'Defuse kit', price: 400, side: 'def' }
};
const BUY = [['Pistols', ['glock', 'usp', 'deagle']], ['SMGs', ['mp9', 'p90']], ['Heavy', ['nova']], ['Rifles', ['ak', 'm4', 'awp']], ['Grenades', ['he', 'flash', 'smoke']], ['Gear', ['kevlar', 'helmet', 'kit']]];
const CS = 1.5, HT = [0, 4.6, 1.15, 2.5], WIN = 8, ROUND_T = 115, BOMB_T = 40, FREEZE = 6, BUYTIME = 20;
const NAMES = { att: ['Rook', 'Vex', 'Dagger', 'Saber', 'Kilo'], def: ['Atlas', 'Frost', 'Haven', 'Nova', 'Ward'] };
export function createFPS(ctx) {
    const { renderer, canvas } = ctx;
    const coarse = ctx.coarse;
    let running = false, G = null;
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(74, 1, .05, 600);
    const vmScene = new THREE.Scene(), vmCam = new THREE.PerspectiveCamera(60, 1, .01, 10);
    vmScene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 2.2));
    const vmSun = new THREE.DirectionalLight(0xffffff, 1.5);
    vmSun.position.set(1, 2, 1);
    vmScene.add(vmSun);
    const hemi = new THREE.HemisphereLight(0xffffff, 0x555555, 1);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffffff, 2.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(coarse ? 1024 : 2048, coarse ? 1024 : 2048);
    Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 260 });
    sun.shadow.bias = -.0005;
    sun.shadow.normalBias = .04;
    scene.add(sun, sun.target);
    function resize() { const w = innerWidth, h = innerHeight; cam.aspect = w / h; cam.updateProjectionMatrix(); vmCam.aspect = w / h; vmCam.updateProjectionMatrix(); }
    addEventListener('resize', resize);
    resize();
    /* ---------- DOM ---------- */
    const css = document.createElement('style');
    css.textContent = `
#fps{position:fixed;inset:0;pointer-events:none;font-family:Inter,system-ui,sans-serif;color:#f4f2ee;user-select:none}
#fps .tc{position:absolute;left:50%;top:10px;transform:translateX(-50%);display:flex;align-items:center;gap:10px;font-family:"Russo One",sans-serif}
#fps .sc{font-size:26px;padding:2px 12px;border-radius:8px;background:rgba(10,12,16,.6)}#fps .att{color:#f0b46a}#fps .def{color:#7cb8ff}
#fps .clock{font-size:24px;background:rgba(10,12,16,.75);padding:3px 12px;border-radius:8px;min-width:84px;text-align:center}#fps .clock.red{color:#ff5a5a}
#fps .alive{display:flex;gap:3px}#fps .alive i{width:9px;height:16px;border-radius:3px;background:currentColor;opacity:.9}#fps .alive i.d{opacity:.2}
#fps .bl{position:absolute;left:18px;bottom:16px;display:flex;gap:18px;align-items:flex-end;font-family:"Russo One",sans-serif;text-shadow:0 2px 6px #000}
#fps .big{font-size:34px}#fps .lbl{font:600 12px Inter,sans-serif;color:#c9ccd2}
#fps .money{color:#7ee081}
#fps .br{position:absolute;right:20px;bottom:16px;text-align:right;font-family:"Russo One",sans-serif;text-shadow:0 2px 6px #000}
#fps .feed{position:absolute;right:14px;top:10px;display:flex;flex-direction:column;gap:4px;align-items:flex-end;font-size:14px}
#fps .feed div{background:rgba(10,12,16,.65);padding:3px 9px;border-radius:6px;white-space:nowrap}#fps .feed .me{outline:1px solid #ff5a5a}
#fps .ch{position:absolute;left:50%;top:50%;width:0;height:0}#fps .ch i{position:absolute;background:#7dff8a;box-shadow:0 0 2px #000}
#fps .hit{position:absolute;left:50%;top:50%;width:22px;height:22px;margin:-11px;opacity:0;transition:opacity .15s}#fps .hit:before,#fps .hit:after{content:"";position:absolute;left:10px;top:-3px;width:2px;height:28px;background:#fff;transform:rotate(45deg)}#fps .hit:after{transform:rotate(-45deg)}
#fps .flash{position:absolute;inset:0;background:#fff;opacity:0}
#fps .dmg{position:absolute;inset:0;box-shadow:inset 0 0 120px rgba(255,0,0,.0)}
#fps .center{position:absolute;left:50%;top:28%;transform:translateX(-50%);text-align:center;font-family:"Russo One",sans-serif;font-size:clamp(28px,5vw,54px);text-shadow:0 3px 14px rgba(0,0,0,.7)}
#fps .center small{display:block;font:600 16px Inter,sans-serif;margin-top:6px}
#fps .prog{position:absolute;left:50%;top:62%;transform:translateX(-50%);width:240px;height:10px;border-radius:5px;background:rgba(0,0,0,.5);overflow:hidden}#fps .prog i{display:block;height:100%;background:#ffd23f;width:0}
#fps .tip{position:absolute;left:50%;bottom:22%;transform:translateX(-50%);background:rgba(10,12,16,.7);padding:5px 12px;border-radius:8px;font-size:14px;white-space:nowrap}
#fps canvas.radar{position:absolute;left:12px;top:12px;width:180px;height:140px;border-radius:10px;background:rgba(10,12,16,.55)}
#fps .scope{position:absolute;inset:0;background:radial-gradient(circle at 50% 50%,transparent 0 33%,#000 33.4%);opacity:0}#fps .scope:before,#fps .scope:after{content:"";position:absolute;background:#000}#fps .scope:before{left:0;right:0;top:50%;height:1px}#fps .scope:after{top:0;bottom:0;left:50%;width:1px}
#fps .ov{position:absolute;inset:0;display:grid;place-items:center;background:rgba(6,8,11,.55);pointer-events:auto}
#fps .card{background:rgba(11,13,17,.92);border:1px solid rgba(255,255,255,.13);border-radius:16px;padding:22px;min-width:min(520px,94vw);max-width:94vw;text-align:center}
#fps .card h2{font:400 30px "Russo One",sans-serif;margin:0 0 6px}#fps .card p{color:#b9bdc4;margin:0 0 14px}
#fps .card button,#fps .wheel button{font:700 15px Inter,sans-serif;color:#f4f2ee;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.16);border-radius:10px;padding:10px 14px;margin:4px;cursor:pointer;min-height:44px}
#fps .card button.pri{background:#ff6a1a;border-color:#ff6a1a;color:#111}
#fps table{width:100%;border-collapse:collapse;font-size:14px;margin:6px 0 12px}#fps td,#fps th{padding:4px 8px;text-align:right}#fps td:first-child,#fps th:first-child{text-align:left}#fps tr.me td{color:#ffd23f}#fps tr.dead td{opacity:.45}
#fps .wheel{position:absolute;inset:0;pointer-events:auto;background:rgba(6,8,11,.45)}
#fps .ring{position:absolute;left:50%;top:50%;width:0;height:0}
#fps .ring button{position:absolute;transform:translate(-50%,-50%);width:118px;background:rgba(11,13,17,.88);border-radius:50px;font-size:13px;line-height:1.25;padding:8px 6px}
#fps .ring button small{display:block;font-weight:600;color:#7ee081}#fps .ring button[disabled]{opacity:.35;cursor:not-allowed}
#fps .ring button.on{background:#ff6a1a;color:#111;border-color:#ff6a1a}#fps .ring button.on small{color:#111}
#fps .hub{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:150px;height:150px;border-radius:50%;background:rgba(11,13,17,.9);border:1px solid rgba(255,255,255,.16);display:grid;place-items:center;text-align:center;font:700 14px Inter,sans-serif}
#fps .hub b{display:block;font:400 22px "Russo One",sans-serif;color:#7ee081}
#fps .touch{position:absolute;inset:0;pointer-events:none}#fps .touch button{pointer-events:auto;position:absolute;width:64px;height:64px;border-radius:50%;border:1px solid rgba(255,255,255,.2);background:rgba(10,12,16,.45);color:#fff;font:700 13px Inter,sans-serif}
#fps .esc{position:absolute;right:14px;bottom:110px;font-size:12px;color:#c9ccd2;text-align:right}
@media(max-width:700px){#fps canvas.radar{width:120px;height:94px}#fps .big{font-size:24px}#fps .ring button{width:96px;font-size:12px}}`;
    document.head.append(css);
    const root = document.createElement('div');
    root.id = 'fps';
    root.hidden = true;
    root.innerHTML = `
<canvas class="radar" width="360" height="280"></canvas>
<div class="tc"><div class="alive att" data-a="att"></div><div class="sc att" data-s="att">0</div><div class="clock">1:55</div><div class="sc def" data-s="def">0</div><div class="alive def" data-a="def"></div></div>
<div class="feed"></div><div class="scope"></div><div class="dmg"></div>
<div class="ch"><i style="left:-1px;width:2px;height:8px"></i><i style="left:-1px;width:2px;height:8px"></i><i style="top:-1px;height:2px;width:8px"></i><i style="top:-1px;height:2px;width:8px"></i></div>
<div class="hit"></div>
<div class="bl"><div><div class="big" data-hp>100</div><div class="lbl">health</div></div><div><div class="big" data-ar>0</div><div class="lbl">armor</div></div><div><div class="big money" data-m>$800</div><div class="lbl" data-side>attackers</div></div></div>
<div class="br"><div class="lbl" data-wn>Glock-18</div><div class="big" data-am>20 / 120</div><div class="lbl" data-nades></div></div>
<div class="esc">B buy · E plant/defuse · R reload · 1-4 weapons · Tab scores · Esc menu</div>
<div class="center"></div><div class="prog" hidden><i></i></div><div class="tip" hidden></div><div class="flash"></div>
<div class="wheel" hidden><div class="ring"></div><div class="hub"><div><b data-wm>$0</b><span data-wt>Buy menu</span></div></div></div>
<div class="ov" data-ov hidden></div><div class="touch" hidden></div>`;
    document.body.append(root);
    const $ = q => root.querySelector(q);
    const hud = { hp: $('[data-hp]'), ar: $('[data-ar]'), m: $('[data-m]'), side: $('[data-side]'), wn: $('[data-wn]'), am: $('[data-am]'), nades: $('[data-nades]'), clock: $('.clock'), center: $('.center'), prog: $('.prog'), progI: $('.prog i'), tip: $('.tip'), flash: $('.flash'), dmg: $('.dmg'), hit: $('.hit'), feed: $('.feed'), scope: $('.scope'), ch: [...root.querySelectorAll('.ch i')], wheel: $('.wheel'), ring: $('.ring'), wm: $('[data-wm]'), wt: $('[data-wt]'), ov: $('[data-ov]'), radar: $('canvas.radar'), touch: $('.touch'), esc: $('.esc') };
    const rctx = hud.radar.getContext('2d');
    /* ---------- helpers ---------- */
    let seed = 1;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    const R = (a, b) => a + (b - a) * Math.random(), ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
    const angDiff = (a, b) => { let d = b - a; while (d > Math.PI)
        d -= 2 * Math.PI; while (d < -Math.PI)
        d += 2 * Math.PI; return d; };
    function tex(w, h, draw, rep) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = renderer.capabilities.getMaxAnisotropy(); if (rep)
        t.repeat.set(rep[0], rep[1]); return t; }
    function noise(g, w, h, a = .08, n = 5000) { for (let i = 0; i < n; i++) {
        const v = Math.random() * 255 | 0;
        g.fillStyle = `rgba(${v},${v},${v},${a})`;
        g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    } }
    /* ---------- audio ---------- */
    function aud() { return ctx.audio(); }
    function shot(kind, dist) {
        const A = aud();
        if (!A || !A.ctx || dist > 90)
            return;
        const C = A.ctx, t = C.currentTime, vol = Math.max(0, 1 - dist / 90) * (kind === 'a' || kind === 'd' ? .9 : kind === 's' ? .25 : .6), s = C.createBufferSource();
        s.buffer = A.nb;
        const f = C.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.setValueAtTime(kind === 'a' ? 2600 : kind === 's' ? 1400 : 4200, t);
        f.frequency.exponentialRampToValueAtTime(kind === 'a' ? 120 : 300, t + (kind === 'a' ? .6 : .18));
        const g = C.createGain();
        g.gain.setValueAtTime(vol * .8, t);
        g.gain.exponentialRampToValueAtTime(.001, t + (kind === 'a' ? .7 : kind === 'n' ? .35 : .2));
        s.connect(f);
        f.connect(g);
        g.connect(A.master);
        s.start(t);
        s.stop(t + .8);
    }
    function tone(fq, d, vol = .1, type = 'square') { const A = aud(); if (!A || !A.ctx)
        return; const C = A.ctx, t = C.currentTime, o = C.createOscillator(), g = C.createGain(); o.type = type; o.frequency.value = fq; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + d); o.connect(g); g.connect(A.master); o.start(t); o.stop(t + d); }
    function boom(dist) { const A = aud(); if (!A || !A.ctx)
        return; const C = A.ctx, t = C.currentTime, s = C.createBufferSource(); s.buffer = A.nb; const f = C.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(60, t + 1.2); const g = C.createGain(); g.gain.setValueAtTime(Math.max(.05, 1 - dist / 120), t); g.gain.exponentialRampToValueAtTime(.001, t + 1.4); s.connect(f); f.connect(g); g.connect(A.master); s.start(t); s.stop(t + 1.5); }
    /* ---------- map generation ---------- */
    function genMap(def) {
        seed = def.seed;
        const W = 56, H = 44, g = new Uint8Array(W * H);
        const v = def.v;
        const set = (x0, y0, x1, y1, val) => { for (let y = Math.max(0, Math.min(y0, y1)); y <= Math.min(H - 1, Math.max(y0, y1)); y++)
            for (let x = Math.max(0, Math.min(x0, x1)); x <= Math.min(W - 1, Math.max(x0, x1)); x++)
                g[y * W + x] = val; };
        const at = (x, y) => x < 0 || y < 0 || x >= W || y >= H ? 1 : g[y * W + x];
        const A = { cx: ri(9, 12), cy: v ? ri(12, 15) : ri(8, 10), r: 5 }, B = { cx: W - 1 - ri(9, 12), cy: v ? ri(8, 10) : ri(12, 15), r: 5 };
        const lx = ri(15, 18), rx = W - 1 - ri(15, 18), bt = ri(19, 22), bb = ri(31, 34);
        set(lx, bt, lx + ri(3, 5), bb, 1);
        set(rx - ri(3, 5), bt + ri(-2, 2), rx, bb + ri(-2, 1), 1);
        if (v) {
            const cy = ri(bt + 3, bb - 4);
            set(lx, cy, lx + 6, cy + 2, 0);
        }
        else {
            const cy = ri(bt + 3, bb - 4);
            set(rx - 6, cy, rx, cy + 2, 0);
        }
        const mt = ri(15, 17), mw = ri(5, 8);
        set(W / 2 - mw, mt, W / 2 + mw - 1, mt + ri(2, 3), 1);
        const gx = W / 2 + ri(-3, 2);
        set(gx - 1, mt, gx + 1, mt + 4, 0);
        // site A walls: south (long) and east (short) with entrances
        const aS = A.cy + A.r + 1, aE = A.cx + A.r + 2;
        set(1, aS, aE, aS, 1);
        const ga = ri(2, A.cx - 2);
        set(ga, aS, ga + 2, aS, 0);
        set(aE, A.cy - 1, aE, aS, 1);
        const ga2 = ri(A.cy, aS - 3);
        set(aE, ga2, aE, ga2 + 2, 0);
        const bS = B.cy + B.r + 1, bW = B.cx - B.r - 2;
        set(bW, bS, W - 2, bS, 1);
        const gb = ri(B.cx + 2, W - 5);
        set(gb, bS, gb + 2, bS, 0);
        set(bW, B.cy - 1, bW, bS, 1);
        const gb2 = ri(B.cy, bS - 3);
        set(bW, gb2, bW, gb2 + 2, 0);
        // T-side chokes
        const ty = H - 9;
        set(1, ty, lx + 2, ty, 1);
        const t1 = ri(3, lx - 3);
        set(t1, ty, t1 + 2, ty, 0);
        set(rx - 2, ty, W - 2, ty, 1);
        const t2 = ri(rx + 1, W - 6);
        set(t2, ty, t2 + 2, ty, 0);
        const my = H - ri(12, 14);
        set(lx + 6, my, rx - 6, my, 1);
        const md = W / 2 + ri(-4, 2);
        set(md, my, md + 2, my, 0);
        if (!v) {
            set(lx + 7, my - 6, lx + 9, my - 4, 1);
            set(rx - 9, my - 8, rx - 7, my - 6, 1);
        }
        else {
            set(W / 2 - 2, my - 8, W / 2 + 1, my - 6, 1);
        }
        // extra cover in lanes
        for (let k = 0, n = ri(4, 7); k < n; k++) {
            const x = ri(3, W - 6), y = ri(bt - 2, H - 12), w = ri(1, 2), h = ri(1, 2);
            if (Math.abs(x - W / 2) < 4 && y > H - 12)
                continue;
            set(x, y, x + w, y + h, rnd() < .55 ? 2 : 3);
        }
        // site cover
        for (const S of [A, B])
            for (let k = 0, n = ri(4, 6); k < n; k++) {
                const x = S.cx + ri(-S.r + 1, S.r - 2), y = S.cy + ri(-S.r + 1, S.r - 2);
                set(x, y, x + ri(0, 1), y + ri(0, 1), rnd() < .5 ? 2 : 3);
            }
        // CT spawn cover and boxes near spawn exits
        for (let k = 0; k < 3; k++) {
            const x = ri(W / 2 - 10, W / 2 + 9), y = ri(7, 11);
            set(x, y, x + 1, y, 2);
        }
        // clear spawns and site centres
        set(W / 2 - 6, H - 6, W / 2 + 5, H - 2, 0);
        set(W / 2 - 6, 1, W / 2 + 5, 5, 0);
        set(A.cx - 1, A.cy - 1, A.cx + 1, A.cy + 1, 0);
        set(B.cx - 1, B.cy - 1, B.cx + 1, B.cy + 1, 0);
        set(0, 0, W - 1, 0, 1);
        set(0, H - 1, W - 1, H - 1, 1);
        set(0, 0, 0, H - 1, 1);
        set(W - 1, 0, W - 1, H - 1, 1);
        // connectivity: carve corridors to anything T spawn can't reach
        const bfs = (sx, sy) => { const seen = new Uint8Array(W * H), q = [sx + sy * W]; seen[q[0]] = 1; for (let i = 0; i < q.length; i++) {
            const c = q[i], x = c % W, y = (c / W) | 0;
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                const n = c + dx + dy * W;
                if (!seen[n] && at(x + dx, y + dy) === 0) {
                    seen[n] = 1;
                    q.push(n);
                }
            }
        } return seen; };
        const ts = { x: W / 2, y: H - 4 }, targets = [{ x: A.cx, y: A.cy }, { x: B.cx, y: B.cy }, { x: W / 2, y: 3 }, { x: 4, y: H - 4 }, { x: W - 5, y: H - 4 }];
        for (let it = 0; it < 6; it++) {
            const seen = bfs(ts.x, ts.y);
            const miss = targets.find(t => !seen[t.x + t.y * W]);
            if (!miss)
                break;
            const x0 = ts.x, y0 = ts.y;
            for (let x = Math.min(x0, miss.x); x <= Math.max(x0, miss.x); x++)
                for (const d of [0, 1])
                    if (at(x, y0 - 6 + d) !== undefined)
                        g[(y0 - 6 + d) * W + x] = x === 0 || x === W - 1 ? 1 : 0;
            for (let y = Math.min(y0 - 6, miss.y); y <= Math.max(y0 - 6, miss.y); y++)
                for (const d of [0, 1]) {
                    const xx = miss.x + d;
                    if (xx > 0 && xx < W - 1 && y > 0 && y < H - 1)
                        g[y * W + xx] = 0;
                }
        }
        return { W, H, g, A, B, at, tsp: [W / 2 - 6, H - 6, W / 2 + 5, H - 2], csp: [W / 2 - 6, 1, W / 2 + 5, 5] };
    }
    /* ---------- map building ---------- */
    let world = null;
    function boxGeo(rects) {
        const pos = [], nor = [], uv = [];
        const S = 2.4;
        const quad = (a, b, c, d, n, ua, va, ub, vb) => { pos.push(...a, ...b, ...c, ...a, ...c, ...d); for (let i = 0; i < 6; i++)
            nor.push(...n); uv.push(ua, va, ub, va, ub, vb, ua, va, ub, vb, ua, vb); };
        for (const [x0, z0, x1, z1, h] of rects) {
            quad([x0, h, z1], [x1, h, z1], [x1, h, z0], [x0, h, z0], [0, 1, 0], x0 / S, z1 / S, x1 / S, z0 / S);
            quad([x0, 0, z1], [x1, 0, z1], [x1, h, z1], [x0, h, z1], [0, 0, 1], x0 / S, 0, x1 / S, h / S);
            quad([x1, 0, z0], [x0, 0, z0], [x0, h, z0], [x1, h, z0], [0, 0, -1], x1 / S, 0, x0 / S, h / S);
            quad([x1, 0, z1], [x1, 0, z0], [x1, h, z0], [x1, h, z1], [1, 0, 0], z1 / S, 0, z0 / S, h / S);
            quad([x0, 0, z0], [x0, 0, z1], [x0, h, z1], [x0, h, z0], [-1, 0, 0], z0 / S, 0, z1 / S, h / S);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        return geo;
    }
    function buildWorld(theme, idx) {
        if (world) {
            scene.remove(world.group);
            world.group.traverse(o => { if (o.isMesh) {
                o.geometry.dispose();
                (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.map && m.map.dispose(); m.dispose(); });
            } });
        }
        const def = FPS_MAPS[theme][idx], T = THEMES[theme], M = genMap(def), group = new THREE.Group();
        scene.add(group);
        const { W, H, g } = M;
        // greedy rectangles per cell type
        const rects = { 1: [], 2: [], 3: [] }, used = new Uint8Array(W * H);
        for (let y = 0; y < H; y++)
            for (let x = 0; x < W; x++) {
                const v = g[y * W + x];
                if (!v || used[y * W + x])
                    continue;
                let w = 1;
                while (x + w < W && g[y * W + x + w] === v && !used[y * W + x + w])
                    w++;
                let h = 1;
                outer: while (y + h < H) {
                    for (let k = 0; k < w; k++)
                        if (g[(y + h) * W + x + k] !== v || used[(y + h) * W + x + k])
                            break outer;
                    h++;
                }
                for (let yy = y; yy < y + h; yy++)
                    for (let xx = x; xx < x + w; xx++)
                        used[yy * W + xx] = 1;
                rects[v].push([x * CS, y * CS, (x + w) * CS, (y + h) * CS, HT[v]]);
            }
        const wallT = tex(256, 256, (c, w, h) => { c.fillStyle = T.wall; c.fillRect(0, 0, w, h); if (T.brick) {
            c.fillStyle = 'rgba(0,0,0,.18)';
            for (let y = 0; y < h; y += 32) {
                for (let x = (y / 32 % 2) * 32; x < w; x += 64)
                    c.fillRect(x, y, 2, 32);
                c.fillRect(0, y, w, 2);
            }
        }
        else {
            c.fillStyle = 'rgba(0,0,0,.08)';
            for (let i = 0; i < 14; i++)
                c.fillRect(Math.random() * w, Math.random() * h, 40 + Math.random() * 80, 20 + Math.random() * 40);
        } c.fillStyle = T.trim; c.fillRect(0, h - 26, w, 26); noise(c, w, h, .07, 6000); });
        const crateT = tex(128, 128, (c, w, h) => { c.fillStyle = T.crate; c.fillRect(0, 0, w, h); c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 6; c.strokeRect(3, 3, w - 6, h - 6); c.beginPath(); c.moveTo(6, 6); c.lineTo(w - 6, h - 6); c.stroke(); for (let y = 0; y < h; y += 21) {
            c.fillStyle = 'rgba(0,0,0,.12)';
            c.fillRect(0, y, w, 2);
        } noise(c, w, h, .08, 1500); });
        const tallT = tex(128, 128, (c, w, h) => { c.fillStyle = T.tall[0]; c.fillRect(0, 0, w, h); c.fillStyle = 'rgba(0,0,0,.18)'; for (let x = 0; x < w; x += 12)
            c.fillRect(x, 0, 4, h); noise(c, w, h, .07, 1500); });
        const floorT = tex(256, 256, (c, w, h) => { c.fillStyle = T.floor; c.fillRect(0, 0, w, h); c.fillStyle = T.floor2; for (let y = 0; y < h; y += 64)
            for (let x = 0; x < w; x += 64)
                if ((x + y) / 64 % 2)
                    c.fillRect(x, y, 64, 64); c.fillStyle = 'rgba(0,0,0,.12)'; for (let i = 0; i <= w; i += 64) {
            c.fillRect(i, 0, 2, h);
            c.fillRect(0, i, w, 2);
        } noise(c, w, h, .08, 9000); }, [W * CS / 6, H * CS / 6]);
        const mats = { 1: new THREE.MeshStandardMaterial({ map: wallT, roughness: .92 }), 2: new THREE.MeshStandardMaterial({ map: crateT, roughness: .85 }), 3: new THREE.MeshStandardMaterial({ map: tallT, roughness: .6, metalness: .2 }) };
        const walls = [];
        for (const v of [1, 2, 3]) {
            if (!rects[v].length)
                continue;
            const m = new THREE.Mesh(boxGeo(rects[v]), mats[v]);
            m.castShadow = m.receiveShadow = true;
            group.add(m);
            walls.push(m);
        }
        const floor = new THREE.Mesh(new THREE.PlaneGeometry(W * CS, H * CS).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: floorT, roughness: .95 }));
        floor.position.set(W * CS / 2, 0, H * CS / 2);
        floor.receiveShadow = true;
        group.add(floor);
        const out = new THREE.Mesh(new THREE.PlaneGeometry(900, 900).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: T.ground, roughness: theme === 'coastal' ? .15 : 1, metalness: theme === 'coastal' ? .3 : 0 }));
        out.position.set(W * CS / 2, -.6, H * CS / 2);
        group.add(out);
        for (const [S, L] of [[M.A, 'A'], [M.B, 'B']]) {
            const t = tex(256, 256, (c, w, h) => { c.clearRect(0, 0, w, h); c.strokeStyle = 'rgba(255,90,60,.8)'; c.lineWidth = 10; c.beginPath(); c.arc(128, 128, 118, 0, 7); c.stroke(); c.fillStyle = 'rgba(255,90,60,.85)'; c.font = '900 150px Russo One, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(L, 128, 138); });
            const d = new THREE.Mesh(new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
            d.position.set((S.cx + .5) * CS, .03, (S.cy + .5) * CS);
            group.add(d);
        }
        scene.background = new THREE.Color(T.sky);
        scene.fog = new THREE.Fog(T.fog, 60, 260);
        hemi.color.set(T.sky).lerp(new THREE.Color(0xffffff), .5);
        hemi.groundColor.set(T.ground).multiplyScalar(.5);
        hemi.intensity = T.amb * 1.1;
        sun.color.set(T.sun);
        sun.intensity = T.sunI;
        sun.position.set(W * CS / 2 + 50, 90, H * CS / 2 + 30);
        sun.target.position.set(W * CS / 2, 0, H * CS / 2);
        // radar background
        const rc = document.createElement('canvas');
        rc.width = W * 6;
        rc.height = H * 6;
        const r = rc.getContext('2d');
        r.fillStyle = 'rgba(30,34,40,.9)';
        r.fillRect(0, 0, rc.width, rc.height);
        for (let y = 0; y < H; y++)
            for (let x = 0; x < W; x++) {
                const v = g[y * W + x];
                if (v) {
                    r.fillStyle = v === 1 ? '#8a9099' : v === 2 ? '#5d636c' : '#6e7580';
                    r.fillRect(x * 6, y * 6, 6, 6);
                }
            }
        r.fillStyle = 'rgba(255,90,60,.9)';
        r.font = 'bold 34px sans-serif';
        r.textAlign = 'center';
        r.textBaseline = 'middle';
        r.fillText('A', (M.A.cx + .5) * 6, (M.A.cy + .5) * 6);
        r.fillText('B', (M.B.cx + .5) * 6, (M.B.cy + .5) * 6);
        world = { ...M, group, walls, radarBg: rc, name: def.name, theme };
    }
    const cellH = (x, z) => { const gx = Math.floor(x / CS), gz = Math.floor(z / CS); return HT[world.at(gx, gz)] || 0; };
    /* ---------- ray vs grid (walls with heights) ---------- */
    const _hitN = new THREE.Vector3();
    function rayGrid(o, d, max) {
        const tFloor = d.y < -1e-6 ? -o.y / d.y : Infinity;
        let gx = Math.floor(o.x / CS), gz = Math.floor(o.z / CS);
        const sx = d.x > 0 ? 1 : -1, sz = d.z > 0 ? 1 : -1, tdx = Math.abs(d.x) > 1e-9 ? Math.abs(CS / d.x) : Infinity, tdz = Math.abs(d.z) > 1e-9 ? Math.abs(CS / d.z) : Infinity;
        let tmx = Math.abs(d.x) > 1e-9 ? (((d.x > 0 ? gx + 1 : gx) * CS) - o.x) / d.x : Infinity, tmz = Math.abs(d.z) > 1e-9 ? (((d.z > 0 ? gz + 1 : gz) * CS) - o.z) / d.z : Infinity, t = 0, axis = -1;
        for (let n = 0; n < 400; n++) {
            const tn = Math.min(tmx, tmz, max);
            const h = HT[world.at(gx, gz)];
            if (tFloor >= t && tFloor <= tn && (!h || o.y + d.y * tFloor > h)) {
                _hitN.set(0, 1, 0);
                return { t: tFloor, n: _hitN };
            }
            if (h) {
                const yi = o.y + d.y * t, yo = o.y + d.y * tn;
                if (yi <= h) {
                    _hitN.set(axis === 0 ? -sx : 0, axis < 0 ? 1 : 0, axis === 1 ? -sz : 0);
                    return { t, n: _hitN };
                }
                if (yo <= h) {
                    _hitN.set(0, 1, 0);
                    return { t: (h - o.y) / d.y, n: _hitN };
                }
            }
            if (tn >= max)
                break;
            if (tmx < tmz) {
                gx += sx;
                t = tmx;
                tmx += tdx;
                axis = 0;
            }
            else {
                gz += sz;
                t = tmz;
                tmz += tdz;
                axis = 1;
            }
        }
        return null;
    }
    const smokes = [];
    function smokeBlocks(o, d, len) { for (const s of smokes) {
        if (s.t < 1.2)
            continue;
        const ox = s.x - o.x, oy = s.y - o.y, oz = s.z - o.z, t = clamp(ox * d.x + oy * d.y + oz * d.z, 0, len), px = o.x + d.x * t - s.x, py = o.y + d.y * t - s.y, pz = o.z + d.z * t - s.z;
        if (px * px + py * py + pz * pz < s.r * s.r)
            return true;
    } return false; }
    const _o = new THREE.Vector3(), _d = new THREE.Vector3();
    function canSee(a, tx, ty, tz) { _o.set(a.x, a.y + a.eye, a.z); _d.set(tx - _o.x, ty - _o.y, tz - _o.z); const L = _d.length(); _d.divideScalar(L); if (rayGrid(_o, _d, L - .3))
        return false; return !smokeBlocks(_o, _d, L); }
    /* ---------- navigation (A* on the grid) ---------- */
    function walk(gx, gz) { return world.at(gx, gz) === 0; }
    function findPath(x0, z0, x1, z1) {
        const { W, H } = world, sx = clamp(Math.floor(x0 / CS), 0, W - 1), sz = clamp(Math.floor(z0 / CS), 0, H - 1);
        let ex = clamp(Math.floor(x1 / CS), 0, W - 1), ez = clamp(Math.floor(z1 / CS), 0, H - 1);
        if (!walk(ex, ez)) {
            let best = null, bd = 1e9;
            for (let dz = -3; dz <= 3; dz++)
                for (let dx = -3; dx <= 3; dx++)
                    if (walk(ex + dx, ez + dz) && dx * dx + dz * dz < bd) {
                        bd = dx * dx + dz * dz;
                        best = [ex + dx, ez + dz];
                    }
            if (!best)
                return null;
            [ex, ez] = best;
        }
        const N = W * H, gS = new Float32Array(N).fill(1e9), from = new Int32Array(N).fill(-1), closed = new Uint8Array(N), heap = [];
        const s = sx + sz * W, e = ex + ez * W;
        gS[s] = 0;
        const hf = i => { const x = i % W, z = (i / W) | 0, dx = Math.abs(x - ex), dz = Math.abs(z - ez); return Math.max(dx, dz) + .414 * Math.min(dx, dz); };
        const push = (i, f) => { heap.push([f, i]); let k = heap.length - 1; while (k > 0) {
            const p = (k - 1) >> 1;
            if (heap[p][0] <= heap[k][0])
                break;
            [heap[p], heap[k]] = [heap[k], heap[p]];
            k = p;
        } };
        const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) {
            heap[0] = last;
            let k = 0;
            for (;;) {
                const l = 2 * k + 1, r = l + 1;
                let m = k;
                if (l < heap.length && heap[l][0] < heap[m][0])
                    m = l;
                if (r < heap.length && heap[r][0] < heap[m][0])
                    m = r;
                if (m === k)
                    break;
                [heap[m], heap[k]] = [heap[k], heap[m]];
                k = m;
            }
        } return top; };
        push(s, hf(s));
        let found = false;
        while (heap.length) {
            const [, c] = pop();
            if (closed[c])
                continue;
            closed[c] = 1;
            if (c === e) {
                found = true;
                break;
            }
            const x = c % W, z = (c / W) | 0;
            for (let dz = -1; dz <= 1; dz++)
                for (let dx = -1; dx <= 1; dx++) {
                    if (!dx && !dz)
                        continue;
                    const nx = x + dx, nz = z + dz;
                    if (!walk(nx, nz))
                        continue;
                    if (dx && dz && (!walk(x + dx, z) || !walk(x, z + dz)))
                        continue;
                    const n = nx + nz * W;
                    if (closed[n])
                        continue;
                    const ng = gS[c] + (dx && dz ? 1.414 : 1) + (walk(nx + 1, nz) && walk(nx - 1, nz) && walk(nx, nz + 1) && walk(nx, nz - 1) ? 0 : .35);
                    if (ng < gS[n]) {
                        gS[n] = ng;
                        from[n] = c;
                        push(n, ng + hf(n));
                    }
                }
        }
        if (!found)
            return null;
        const cells = [];
        for (let c = e; c !== -1; c = from[c])
            cells.push(c);
        cells.reverse();
        const pts = cells.map(c => ({ x: (c % W + .5) * CS, z: (((c / W) | 0) + .5) * CS }));
        // smooth: skip points while a straight line stays walkable
        const out = [pts[0]];
        let i = 0;
        while (i < pts.length - 1) {
            let j = pts.length - 1;
            for (; j > i + 1; j--)
                if (lineWalk(pts[i], pts[j]))
                    break;
            out.push(pts[j]);
            i = j;
        }
        out.push({ x: x1, z: z1 });
        return out;
    }
    function lineWalk(a, b) { const L = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(L / (CS * .35)); for (let k = 1; k < n; k++) {
        const x = a.x + (b.x - a.x) * k / n, z = a.z + (b.z - a.z) * k / n;
        for (const [ox, oz] of [[.45, 0], [-.45, 0], [0, .45], [0, -.45]])
            if (!walk(Math.floor((x + ox) / CS), Math.floor((z + oz) / CS)))
                return false;
    } return true; }
    /* ---------- characters ---------- */
    function makeBody(team) {
        const g = new THREE.Group(), jc = team === 'att' ? 0x8a6a44 : 0x2d4f7a, jm = new THREE.MeshStandardMaterial({ color: jc, roughness: .75 }), pm = new THREE.MeshStandardMaterial({ color: team === 'att' ? 0x4a3f33 : 0x1f2a38, roughness: .85 }), sk = new THREE.MeshStandardMaterial({ color: 0xc69c7c, roughness: .7 }), hm = new THREE.MeshStandardMaterial({ color: team === 'att' ? 0x2a2622 : 0x1b2733, roughness: .5 });
        const bx = (w, h, d, m, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = true; return b; };
        const torso = bx(.46, .62, .26, jm, 0, 1.22, 0);
        g.add(torso);
        g.add(bx(.48, .16, .3, jm, 0, 1.0, 0));
        const head = new THREE.Mesh(new THREE.SphereGeometry(.15, 12, 10), sk);
        head.position.y = 1.66;
        head.castShadow = true;
        g.add(head);
        const helm = new THREE.Mesh(new THREE.SphereGeometry(.165, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), hm);
        helm.position.y = 1.68;
        g.add(helm);
        const limb = (w, h, m, x, y) => { const p = new THREE.Group(); p.position.set(x, y, 0); p.add(bx(w, h, w, m, 0, -h / 2, 0)); g.add(p); return p; };
        const legs = [limb(.17, .88, pm, -.12, .9), limb(.17, .88, pm, .12, .9)], arms = [limb(.12, .56, jm, -.3, 1.48), limb(.12, .56, jm, .3, 1.48)];
        const gun = bx(.08, .1, .62, new THREE.MeshStandardMaterial({ color: 0x1b1c1f, metalness: .6, roughness: .4 }), .08, 1.22, -.42);
        g.add(gun);
        arms[0].rotation.set(-1.2, 0, .2);
        arms[1].rotation.set(-1.3, 0, -.25);
        return { g, legs, arms, torso, head };
    }
    function newAgent(team, i, isPlayer, name) {
        const a = { team, i, isPlayer, name, x: 0, y: 0, z: 0, vx: 0, vz: 0, vy: 0, yaw: 0, pitch: 0, hp: 100, armor: 0, helmet: false, kit: false, alive: true, money: 800,
            prim: null, sec: team === 'att' ? 'glock' : 'usp', nades: [], slot: 2, ammo: {}, eye: 1.62, crouch: false, kills: 0, deaths: 0, bomb: false, path: null, pi: 0, target: null, react: 0, aimErr: 0, burst: 0, next: 0, repath: 0, lastSeen: null, lastSeenT: 0, role: null, dest: null, planting: 0, defusing: 0, blind: 0, spot: 0, stuckT: 0, lx: 0, lz: 0, step: 0, shotIdx: 0, lastShot: -99, recoil: 0, reloading: 0, swap: 0, nextFire: 0 };
        if (!isPlayer) {
            a.body = makeBody(team);
            scene.add(a.body.g);
        }
        fillAmmo(a, a.sec);
        return a;
    }
    function fillAmmo(a, w) { const d = W_[w]; if (d && d.mag)
        a.ammo[w] = { mag: d.mag, res: d.res }; }
    const curW = a => a.slot === 1 && a.prim ? a.prim : a.slot === 2 ? a.sec : a.slot === 4 && a.nades.length ? a.nades[0] : 'knife';
    /* ---------- game state ---------- */
    let agents = [], player = null, bomb = null, round = null, score = { att: 0, def: 0 }, lossStreak = { att: 0, def: 0 }, opts = null, feedItems = [], ended = false, clockT = 0;
    const keys = {};
    let mouseDown = false, rightDown = false, scoped = false, showBoard = false, wheelOpen = false, wheelCat = null, locked = false;
    const tracers = [], decals = [], parts = [], nadesLive = [];
    const tracerMat = new THREE.LineBasicMaterial({ color: 0xfff0a0, transparent: true, opacity: .8 });
    const softTex = tex(64, 64, (c) => { const r = c.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = r; c.fillRect(0, 0, 64, 64); });
    const partPool = [];
    for (let i = 0; i < 120; i++) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, transparent: true, depthWrite: false }));
        s.visible = false;
        scene.add(s);
        partPool.push({ s, life: 0 });
    }
    let pi = 0;
    function part(x, y, z, vx, vy, vz, c, s0, s1, life, g = 0) { const p = partPool[pi++ % partPool.length]; p.s.position.set(x, y, z); p.v = [vx, vy, vz]; p.c = c; p.s0 = s0; p.s1 = s1; p.life = p.max = life; p.g = g; p.s.material.color.set(c); p.s.visible = true; }
    const decalGeo = new THREE.PlaneGeometry(.09, .09), decalMat = new THREE.MeshBasicMaterial({ color: 0x1a1a1a, transparent: true, opacity: .85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    function decal(p, n) { let d = decals.length > 80 ? decals.shift() : new THREE.Mesh(decalGeo, decalMat); scene.add(d); d.position.copy(p).addScaledVector(n, .01); d.lookAt(p.x + n.x, p.y + n.y, p.z + n.z); decals.push(d); }
    /* ---------- view model ---------- */
    const vm = new THREE.Group();
    vmScene.add(vm);
    let vmKick = 0, vmDip = 0;
    const flashS = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, color: 0xffd27a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    flashS.scale.setScalar(.25);
    flashS.visible = false;
    function buildVM(w) {
        vm.clear();
        vm.scale.setScalar(.62);
        const d = W_[w] || {}, mm = new THREE.MeshStandardMaterial({ color: 0x4a4f58, metalness: .15, roughness: .55 }), wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2c, roughness: .6 }), skin = new THREE.MeshStandardMaterial({ color: 0xc69c7c });
        const bx = (w_, h, l, m, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w_, h, l), m); b.position.set(x, y, z); vm.add(b); return b; };
        if (d.melee) {
            bx(.03, .06, .32, new THREE.MeshStandardMaterial({ color: 0xc4cad2, metalness: .9, roughness: .2 }), .18, -.18, -.42);
            bx(.035, .07, .12, mm, .18, -.18, -.24);
        }
        else if (d.nade) {
            const s = new THREE.Mesh(new THREE.SphereGeometry(.05, 12, 10), new THREE.MeshStandardMaterial({ color: w === 'he' ? 0x3d4a2a : w === 'flash' ? 0xd8d8d8 : 0x6a6f76 }));
            s.position.set(.17, -.17, -.32);
            vm.add(s);
        }
        else {
            const long = d.slot === 1, awp = w === 'awp';
            bx(.06, .09, long ? (awp ? .85 : .6) : .24, mm, .16, -.16, long ? -.48 : -.34);
            bx(.03, .03, long ? .35 : .1, mm, .16, -.13, long ? -.95 : -.5);
            if (long)
                bx(.05, .12, .2, w === 'ak' ? wood : mm, .16, -.13, -.16);
            bx(.05, .13, .06, mm, .16, -.24, long ? -.36 : -.3);
            if (awp)
                bx(.05, .05, .3, mm, .16, -.08, -.5);
            if (w === 'ak')
                bx(.05, .14, .05, mm, .16, -.26, -.52);
        }
        bx(.07, .07, .22, skin, .15, -.25, -.18);
        vm.add(flashS);
        flashS.position.set(.16, -.13, d.slot === 1 ? -1.12 : -.6);
    }
    /* ---------- spawning, rounds, economy ---------- */
    function spawnRect(r) { return { x: (r[0] + .5 + Math.random() * (r[2] - r[0])) * CS, z: (r[1] + .5 + Math.random() * (r[3] - r[1])) * CS }; }
    function startMatch(o) {
        opts = o;
        buildWorld(o.theme, o.map);
        for (const a of agents)
            if (a.body)
                scene.remove(a.body.g);
        agents = [];
        score = { att: 0, def: 0 };
        lossStreak = { att: 0, def: 0 };
        ended = false;
        for (const team of ['att', 'def'])
            for (let i = 0; i < 5; i++) {
                const me = team === o.team && i === 0;
                agents.push(newAgent(team, i, me, me ? o.name : NAMES[team][i]));
            }
        player = agents.find(a => a.isPlayer);
        round = { n: 0 };
        newRound();
    }
    function newRound() {
        round = { n: round.n + 1, phase: 'freeze', t: FREEZE, winner: null };
        bomb = { state: 'carried', x: 0, z: 0, t: BOMB_T, beep: 0 };
        smokes.length = 0;
        for (const n of nadesLive)
            scene.remove(n.m);
        nadesLive.length = 0;
        for (const d of decals)
            scene.remove(d);
        decals.length = 0;
        const used = new Set();
        for (const a of agents) {
            const p = spawnRect(a.team === 'att' ? world.tsp : world.csp);
            a.x = p.x;
            a.z = p.z;
            a.y = 0;
            a.vy = 0;
            a.vx = a.vz = 0;
            a.yaw = a.team === 'att' ? 0 : Math.PI;
            a.pitch = 0;
            if (!a.alive) {
                a.prim = null;
                a.sec = a.team === 'att' ? 'glock' : 'usp';
                a.nades = [];
                a.armor = 0;
                a.helmet = false;
                a.kit = false;
            }
            a.alive = true;
            a.hp = 100;
            a.bomb = false;
            a.path = null;
            a.target = null;
            a.planting = a.defusing = 0;
            a.blind = 0;
            a.reloading = 0;
            a.lastSeen = null;
            for (const w of [a.prim, a.sec])
                if (w && W_[w].mag) {
                    const s = a.ammo[w] || {};
                    a.ammo[w] = { mag: W_[w].mag, res: W_[w].res };
                }
            a.slot = a.prim ? 1 : 2;
            if (a.body) {
                a.body.g.rotation.set(0, 0, 0);
                a.body.g.visible = true;
            }
            if (!a.isPlayer)
                botBuy(a);
        }
        const atts = agents.filter(a => a.team === 'att');
        const carrier = atts.find(a => !a.isPlayer) && Math.random() < .65 ? atts.filter(a => !a.isPlayer)[Math.floor(Math.random() * 4)] : atts[Math.floor(Math.random() * 5)];
        carrier.bomb = true;
        // plan
        round.site = Math.random() < .5 ? 'A' : 'B';
        const defs = agents.filter(a => a.team === 'def' && !a.isPlayer);
        defs.forEach((a, k) => a.role = k < 2 ? 'A' : k < 4 ? 'B' : Math.random() < .5 ? 'A' : 'B');
        agents.filter(a => a.team === 'att' && !a.isPlayer).forEach((a, k) => a.role = k === 3 && Math.random() < .5 ? (round.site === 'A' ? 'B' : 'A') : round.site);
        if (player) {
            player.slot = player.prim ? 1 : 2;
            buildVM(curW(player));
            scoped = false;
            look.yaw = player.yaw;
            look.pitch = 0;
            recoilP = recoilY = 0;
        }
        center(`Round ${round.n}`, `${player.team === 'att' ? 'Attack — plant the charge at A or B' : 'Defend sites A and B'} · Press B to buy`, 2.4);
        tone(520, .15, .08);
    }
    function botBuy(a) {
        const side = a.team;
        const rifle = side === 'att' ? 'ak' : 'm4';
        let m = a.money;
        const can = c => m >= c;
        if (!a.prim) {
            if (can(3700) && Math.random() < .12 && can(5600)) {
                a.prim = 'awp';
                m -= 4750;
            }
            else if (can(3600)) {
                a.prim = rifle;
                m -= W_[rifle].price;
            }
            else if (can(2000) && round.n > 1) {
                const s = Math.random() < .6 ? 'mp9' : 'nova';
                a.prim = s;
                m -= W_[s].price;
            }
            else if (can(1400) && Math.random() < .4 && round.n > 1) {
                a.sec = 'deagle';
                m -= 700;
            }
            if (a.prim)
                fillAmmo(a, a.prim);
            if (a.sec)
                fillAmmo(a, a.sec);
        }
        if (a.armor < 50 && can(1000) && (a.prim || round.n === 1 && Math.random() < .3)) {
            if (can(1650)) {
                a.armor = 100;
                a.helmet = true;
                m -= 1000;
            }
            else {
                a.armor = 100;
                m -= 650;
            }
        }
        if (side === 'def' && !a.kit && can(400) && a.prim && Math.random() < .6) {
            a.kit = true;
            m -= 400;
        }
        if (can(300) && a.nades.length < 2 && Math.random() < .5) {
            a.nades.push(pickRand(['he', 'flash', 'smoke']));
            m -= 300;
        }
        a.money = m;
        a.slot = a.prim ? 1 : 2;
    }
    const pickRand = a => a[Math.floor(Math.random() * a.length)];
    function endRound(winner, why) {
        if (round.phase === 'end')
            return;
        round.phase = 'end';
        round.t = 5;
        round.winner = winner;
        score[winner]++;
        const loser = winner === 'att' ? 'def' : 'att';
        lossStreak[winner] = 0;
        lossStreak[loser] = Math.min(4, lossStreak[loser] + 1);
        for (const a of agents) {
            if (a.team === winner)
                a.money += 3250;
            else
                a.money += 1400 + 500 * (lossStreak[loser] - 1);
            if (a.team === 'att' && bomb.state === 'planted' && winner === 'def')
                a.money += 800;
            a.money = Math.min(16000, a.money);
        }
        const mine = winner === player.team;
        center(mine ? 'Round won' : 'Round lost', why, 4.5, mine ? '#7ee081' : '#ff6b6b');
        tone(mine ? 660 : 220, .4, .12, 'triangle');
        if (score[winner] >= WIN) {
            ended = true;
            setTimeout(() => matchOver(winner === player.team), 2600);
        }
    }
    function matchOver(won) {
        exitLock();
        showBoard = false;
        hud.ov.hidden = false;
        hud.ov.innerHTML = `<div class="card"><h2>${won ? 'Victory' : 'Defeat'}</h2><p>${world.name} · Attackers ${score.att} – ${score.def} Defenders</p>${boardHTML()}<button class="pri" data-a="again">Play again</button><button data-a="leave">${opts.from === 'highway' ? 'Back to the highway' : 'Main menu'}</button></div>`;
        hud.ov.querySelector('[data-a=again]').onclick = () => { hud.ov.hidden = true; startMatch(opts); lockPointer(); };
        hud.ov.querySelector('[data-a=leave]').onclick = () => stop(won);
    }
    function boardHTML() {
        let h = '';
        for (const team of ['att', 'def']) {
            h += `<table><tr><th class="${team}">${team === 'att' ? 'Attackers' : 'Defenders'} · ${score[team]}</th><th>K</th><th>D</th><th>$</th></tr>`;
            for (const a of agents.filter(a => a.team === team).sort((x, y) => y.kills - x.kills))
                h += `<tr class="${a.isPlayer ? 'me' : ''} ${a.alive ? '' : 'dead'}"><td>${esc(a.name)}</td><td>${a.kills}</td><td>${a.deaths}</td><td>${a.team === player.team ? '$' + a.money : '—'}</td></tr>`;
            h += '</table>';
        }
        return h;
    }
    const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    let centerT = 0;
    function center(t, sub, dur, color) { hud.center.innerHTML = `${esc(t)}${sub ? `<small>${esc(sub)}</small>` : ''}`; hud.center.style.color = color || ''; centerT = dur; }
    /* ---------- damage & shooting ---------- */
    function applyDamage(victim, dmg, zone, attacker, wname) {
        if (!victim.alive)
            return;
        const d = W_[wname] || {};
        let hp = dmg;
        const armored = victim.armor > 0 && (zone !== 'head' || victim.helmet) && zone !== 'legs';
        if (armored && d.arm) {
            hp = dmg * d.arm;
            victim.armor = Math.max(0, victim.armor - Math.round(dmg * (1 - d.arm) * .5));
        }
        victim.hp -= Math.round(hp);
        if (victim.isPlayer) {
            hud.dmg.style.boxShadow = `inset 0 0 140px rgba(255,0,0,${Math.min(.7, hp / 60)})`;
            tone(140, .12, .08, 'sawtooth');
        }
        if (!victim.isPlayer && attacker && !victim.target && canSee(victim, attacker.x, attacker.y + 1.4, attacker.z)) {
            victim.target = attacker;
            victim.react = .15;
        }
        else if (!victim.isPlayer && attacker) {
            victim.lastSeen = { x: attacker.x, z: attacker.z };
            victim.lastSeenT = 3;
        }
        if (victim.hp <= 0)
            kill(victim, attacker, wname, zone === 'head');
    }
    function kill(v, a, wname, hs) {
        v.alive = false;
        v.hp = 0;
        v.deaths++;
        v.planting = v.defusing = 0;
        if (a && a !== v && a.team !== v.team) {
            a.kills++;
            a.money = Math.min(16000, a.money + ((W_[wname] || {}).kill || 300));
        }
        if (v.bomb) {
            v.bomb = false;
            if (bomb.state === 'carried') {
                bomb.state = 'dropped';
                bomb.x = v.x;
                bomb.z = v.z;
            }
        }
        if (v.body) {
            v.body.g.rotation.set(-Math.PI / 2, v.yaw, 0, 'YXZ');
            v.body.g.position.y = .25;
        }
        addFeed(a, v, wname, hs);
        if (v.isPlayer) {
            center('You died', 'Spectating a teammate', 3, '#ff6b6b');
            exitScope();
        }
        for (let i = 0; i < 10; i++)
            part(v.x, 1.2, v.z, R(-1, 1), R(0, 2), R(-1, 1), 0x8a0000, .25, .05, .6, 6);
    }
    function addFeed(a, v, w, hs) { const d = document.createElement('div'); if ((a && a.isPlayer) || v.isPlayer)
        d.className = 'me'; d.innerHTML = `<span class="${a ? a.team : ''}">${esc(a ? a.name : 'World')}</span> [${esc((W_[w] || { name: w }).name)}${hs ? ' · HS' : ''}] <span class="${v.team}">${esc(v.name)}</span>`; hud.feed.prepend(d); setTimeout(() => d.remove(), 6000); while (hud.feed.children.length > 5)
        hud.feed.lastChild.remove(); }
    const _tv = new THREE.Vector3();
    function traceShot(sh, o, d, max) {
        const wh = rayGrid(o, d, max);
        let best = wh ? wh.t : max, hitA = null, zone = null;
        for (const a of agents) {
            if (!a.alive || a === sh || a.team === sh.team)
                continue;
            const hy = a.y + (a.crouch ? 1.2 : 1.66);
            // head sphere
            let ox = o.x - a.x, oy = o.y - hy, oz = o.z - a.z, b = ox * d.x + oy * d.y + oz * d.z, c = ox * ox + oy * oy + oz * oz - .19 * .19, disc = b * b - c;
            if (disc > 0) {
                const t = -b - Math.sqrt(disc);
                if (t > 0 && t < best) {
                    best = t;
                    hitA = a;
                    zone = 'head';
                }
            }
            // body cylinder
            const r = .34, dx = d.x, dz = d.z, A = dx * dx + dz * dz;
            ox = o.x - a.x;
            oz = o.z - a.z;
            const B = 2 * (ox * dx + oz * dz), C = ox * ox + oz * oz - r * r, D = B * B - 4 * A * C;
            if (A > 1e-9 && D > 0) {
                const t = (-B - Math.sqrt(D)) / (2 * A);
                const y = o.y + d.y * t - a.y, top = a.crouch ? 1.05 : 1.5;
                if (t > 0 && t < best && y >= 0 && y <= top) {
                    best = t;
                    hitA = a;
                    zone = y < .8 ? 'legs' : 'body';
                }
            }
        }
        return { t: best, a: hitA, zone, wall: !hitA && wh ? wh : null };
    }
    function fireWeapon(a, w, dirFn) {
        const d = W_[w], o = new THREE.Vector3(a.x, a.y + a.eye, a.z);
        const n = d.pellets || 1;
        let hitAny = false;
        for (let k = 0; k < n; k++) {
            const dir = dirFn(k);
            const r = traceShot(a, o, dir, d.melee ? 2.2 : 180);
            const hp = o.clone().addScaledVector(dir, r.t);
            if (r.a) {
                const fall = Math.pow(d.fall || .9, r.t / 10);
                const mult = r.zone === 'head' ? 4 : r.zone === 'legs' ? .75 : 1;
                applyDamage(r.a, d.dmg * mult * fall, r.zone, a, w);
                hitAny = true;
                for (let i = 0; i < 4; i++)
                    part(hp.x, hp.y, hp.z, R(-1, 1), R(0, 1.5), R(-1, 1), 0xa00000, .12, .04, .35, 5);
            }
            else if (r.wall) {
                decal(hp, r.wall.n);
                for (let i = 0; i < 3; i++)
                    part(hp.x, hp.y, hp.z, r.wall.n.x * 2 + R(-1, 1), r.wall.n.y * 2 + R(0, 1.5), r.wall.n.z * 2 + R(-1, 1), 0xd9c9a0, .08, .02, .25, 8);
            }
            if (!d.melee && k === 0 && (a.isPlayer || Math.random() < .5)) {
                const g = new THREE.BufferGeometry().setFromPoints([a.isPlayer ? _tv.set(0, 0, 0).copy(o).add(new THREE.Vector3(.12, -.14, -.3).applyEuler(cam.rotation)) : o.clone().add(new THREE.Vector3(0, -.25, 0)), hp.clone()]);
                const l = new THREE.Line(g, tracerMat);
                scene.add(l);
                tracers.push({ l, t: .05 });
            }
        }
        const dist = a.isPlayer ? 0 : Math.hypot(a.x - player.x, a.z - player.z);
        if (!d.melee)
            shot(d.snd, dist);
        else if (a.isPlayer)
            tone(300, .06, .05, 'triangle');
        if (a.isPlayer && hitAny) {
            hud.hit.style.opacity = 1;
            setTimeout(() => hud.hit.style.opacity = 0, 90);
        }
        a.lastShot = clockT;
        for (const b of agents)
            if (b !== a && b.alive && !b.isPlayer && b.team !== a.team && !b.target && Math.hypot(b.x - a.x, b.z - a.z) < 28) {
                b.lastSeen = { x: a.x, z: a.z };
                b.lastSeenT = 2.5;
            }
    }
    function spreadDir(yaw, pitch, spread, out) { const r = spread * Math.sqrt(Math.random()), th = Math.random() * Math.PI * 2; const y = yaw + r * Math.cos(th), p = pitch + r * Math.sin(th); return out.set(-Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p)).normalize(); }
    /* ---------- grenades ---------- */
    function throwNade(a, type, pitchBoost = 0) {
        const dir = new THREE.Vector3(-Math.sin(a.yaw) * Math.cos(a.pitch + pitchBoost), Math.sin(a.pitch + pitchBoost), -Math.cos(a.yaw) * Math.cos(a.pitch + pitchBoost));
        const m = new THREE.Mesh(new THREE.SphereGeometry(.07, 10, 8), new THREE.MeshStandardMaterial({ color: type === 'he' ? 0x3d4a2a : type === 'flash' ? 0xdddddd : 0x6a6f76 }));
        m.castShadow = true;
        scene.add(m);
        nadesLive.push({ type, m, p: new THREE.Vector3(a.x, a.y + a.eye - .1, a.z), v: dir.multiplyScalar(15).add(new THREE.Vector3(0, 2.5, 0)), fuse: type === 'he' ? 1.6 : type === 'flash' ? 1.5 : 1.8, by: a });
        tone(800, .05, .04);
    }
    function updateNades(dt) {
        for (let i = nadesLive.length - 1; i >= 0; i--) {
            const n = nadesLive[i];
            n.v.y -= 14 * dt;
            const np = n.p.clone().addScaledVector(n.v, dt);
            if (np.y < .07) {
                np.y = .07;
                n.v.y = -n.v.y * .35;
                n.v.x *= .7;
                n.v.z *= .7;
            }
            if (cellH(np.x, n.p.z) > np.y) {
                n.v.x = -n.v.x * .45;
                np.x = n.p.x;
            }
            if (cellH(n.p.x, np.z) > np.y) {
                n.v.z = -n.v.z * .45;
                np.z = n.p.z;
            }
            n.p.copy(np);
            n.m.position.copy(n.p);
            n.fuse -= dt;
            if (n.fuse <= 0) {
                scene.remove(n.m);
                nadesLive.splice(i, 1);
                detonate(n);
            }
        }
        for (let i = smokes.length - 1; i >= 0; i--) {
            const s = smokes[i];
            s.t += dt;
            const k = s.t < 1.2 ? s.t / 1.2 : s.t > 16 ? Math.max(0, 1 - (s.t - 16) / 2) : 1;
            s.r = 3.8 * Math.min(1, s.t / 1.2 + .2);
            for (const sp of s.sprites) {
                sp.material.opacity = .85 * k;
            }
            if (s.t > 18) {
                s.sprites.forEach(x => scene.remove(x));
                smokes.splice(i, 1);
            }
        }
    }
    function detonate(n) {
        const p = n.p;
        if (n.type === 'he') {
            boom(Math.hypot(p.x - player.x, p.z - player.z));
            for (let i = 0; i < 30; i++)
                part(p.x, p.y + .3, p.z, R(-6, 6), R(1, 7), R(-6, 6), i % 2 ? 0xffc060 : 0x555048, .6, 2.2, .7, 4);
            for (const a of agents) {
                if (!a.alive)
                    continue;
                const d = Math.hypot(a.x - p.x, a.z - p.z, (a.y + 1) - p.y);
                if (d < 7 && canSee({ x: p.x, y: p.y - 1.0, z: p.z, eye: 1 }, a.x, a.y + 1, a.z)) {
                    let dmg = 98 * (1 - d / 7);
                    if (a.armor > 0) {
                        dmg *= .57;
                        a.armor = Math.max(0, a.armor - 10);
                    }
                    applyDamage(a, dmg, 'body', n.by, 'he');
                }
            }
        }
        else if (n.type === 'flash') {
            tone(3200, .3, .05, 'sine');
            part(p.x, p.y, p.z, 0, 0, 0, 0xffffff, 1, 6, .25);
            for (const a of agents) {
                if (!a.alive)
                    continue;
                const d = Math.hypot(a.x - p.x, a.z - p.z);
                if (d > 32 || !canSee(a, p.x, p.y, p.z))
                    continue;
                const toF = Math.atan2(-(p.x - a.x), -(p.z - a.z));
                const face = Math.cos(angDiff(a.yaw, toF));
                const b = (face > 0 ? 3.2 : 1.2) * (1 - d / 36);
                if (a.isPlayer) {
                    hud.flash.style.transition = 'none';
                    hud.flash.style.opacity = Math.min(1, b);
                    void hud.flash.offsetWidth;
                    hud.flash.style.transition = `opacity ${Math.max(.5, b)}s ease-in`;
                    hud.flash.style.opacity = 0;
                }
                else
                    a.blind = Math.max(a.blind, b);
            }
        }
        else {
            const s = { x: p.x, y: 1.4, z: p.z, r: 1, t: 0, sprites: [] };
            for (let i = 0; i < 26; i++) {
                const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, color: 0xb8bcc2, transparent: true, depthWrite: false, opacity: 0 }));
                sp.position.set(p.x + R(-3, 3), R(.4, 3.2), p.z + R(-3, 3));
                sp.scale.setScalar(R(3.5, 5.5));
                scene.add(sp);
                s.sprites.push(sp);
            }
            smokes.push(s);
            tone(200, .5, .04, 'sine');
        }
    }
    /* ---------- movement & collision ---------- */
    function collide(a) {
        const r = .38;
        for (let it = 0; it < 2; it++) {
            const gx0 = Math.floor((a.x - r) / CS), gx1 = Math.floor((a.x + r) / CS), gz0 = Math.floor((a.z - r) / CS), gz1 = Math.floor((a.z + r) / CS);
            for (let gz = gz0; gz <= gz1; gz++)
                for (let gx = gx0; gx <= gx1; gx++) {
                    const h = HT[world.at(gx, gz)];
                    if (!h || a.y >= h - .05)
                        continue;
                    const nx = clamp(a.x, gx * CS, (gx + 1) * CS), nz = clamp(a.z, gz * CS, (gz + 1) * CS);
                    const dx = a.x - nx, dz = a.z - nz, d2 = dx * dx + dz * dz;
                    if (d2 < r * r) {
                        if (d2 > 1e-6) {
                            const d = Math.sqrt(d2);
                            a.x = nx + dx / d * r;
                            a.z = nz + dz / d * r;
                        }
                        else {
                            a.x += (a.x < (gx + .5) * CS ? -1 : 1) * .05;
                        }
                    }
                }
        }
    }
    function groundAt(a) { let h = 0; for (const [ox, oz] of [[.3, 0], [-.3, 0], [0, .3], [0, -.3], [0, 0]]) {
        const c = cellH(a.x + ox, a.z + oz);
        if (c <= a.y + .06 && c > h)
            h = c;
    } return h; }
    /* ---------- player ---------- */
    let look = { yaw: 0, pitch: 0 }, recoilP = 0, recoilY = 0, spreadCur = 0, sens = .0022, touchMove = { x: 0, y: 0 }, touchFire = false;
    function updatePlayer(dt) {
        const a = player;
        if (!a.alive)
            return;
        const w = curW(a), d = W_[w];
        a.yaw = look.yaw + recoilY;
        a.pitch = clamp(look.pitch + recoilP, -1.5, 1.5);
        const frozen = round.phase === 'freeze' || wheelOpen;
        let f = 0, s = 0;
        if (!frozen) {
            f = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0) - touchMove.y;
            s = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + touchMove.x;
        }
        a.crouch = !!keys.ControlLeft || !!keys.KeyC;
        const walkK = keys.ShiftLeft ? .52 : a.crouch ? .34 : 1;
        const sp = (d.speed || 5.2) * walkK * (scoped ? .6 : 1);
        const L = Math.hypot(f, s) || 1;
        const tx = (-Math.sin(a.yaw) * f + Math.cos(a.yaw) * s) / L * sp * (f || s ? 1 : 0), tz = (-Math.cos(a.yaw) * f - Math.sin(a.yaw) * s) / L * sp * (f || s ? 1 : 0);
        const onG = a.y <= groundAt(a) + .01;
        const acc = onG ? 14 : 3;
        a.vx = damp(a.vx, tx, acc, dt);
        a.vz = damp(a.vz, tz, acc, dt);
        if (onG && keys.Space && !frozen) {
            a.vy = 5;
        }
        a.vy -= 15 * dt;
        a.x += a.vx * dt;
        a.z += a.vz * dt;
        a.y += a.vy * dt;
        const gh = groundAt(a);
        if (a.y < gh) {
            a.y = gh;
            a.vy = 0;
        }
        collide(a);
        a.eye = damp(a.eye, a.crouch ? 1.18 : 1.62, 12, dt);
        // spread
        const mv = Math.hypot(a.vx, a.vz);
        const base = (d.spread || 0) * (a.crouch ? .6 : 1) * (scoped && d.scoped ? d.scoped / d.spread : 1);
        spreadCur = damp(spreadCur, base + (d.move || 0) * Math.min(1, mv / 4) * (keys.ShiftLeft ? .4 : 1) + (onG ? 0 : .08), 10, dt);
        // recoil recovery
        if (clockT - a.lastShot > .12) {
            recoilP = damp(recoilP, 0, 6, dt);
            recoilY = damp(recoilY, 0, 6, dt);
        }
        if (clockT - a.lastShot > .4)
            a.shotIdx = 0;
        // reload / swap
        if (a.reloading > 0) {
            a.reloading -= dt;
            if (a.reloading <= 0) {
                const am = a.ammo[w];
                if (am) {
                    const need = d.mag - am.mag, take = Math.min(need, am.res);
                    am.mag += take;
                    am.res -= take;
                }
            }
        }
        if (a.swap > 0)
            a.swap -= dt;
        // fire
        const trig = (mouseDown || touchFire) && !wheelOpen && round.phase !== 'freeze';
        if (trig && a.swap <= 0 && a.reloading <= 0) {
            if (d.nade) {
                if (clockT > a.nextFire) {
                    throwNade(a, w);
                    a.nades.shift();
                    a.nextFire = clockT + .6;
                    a.slot = a.nades.length ? 4 : a.prim ? 1 : 2;
                    buildVM(curW(a));
                    mouseDown = false;
                }
            }
            else if (d.melee) {
                if (clockT > a.nextFire) {
                    a.nextFire = clockT + 1 / d.rate;
                    vmKick = 1;
                    fireWeapon(a, w, () => spreadDir(a.yaw, a.pitch, 0, new THREE.Vector3()));
                }
            }
            else {
                const am = a.ammo[w];
                if (am && am.mag > 0) {
                    if (a.nextFire < clockT - 1 / d.rate)
                        a.nextFire = clockT;
                    let guard = 0;
                    while (a.nextFire <= clockT && am.mag > 0 && guard++ < 4) {
                        am.mag--;
                        a.nextFire += 1 / d.rate;
                        vmKick = 1;
                        flashS.visible = true;
                        setTimeout(() => flashS.visible = false, 40);
                        const sp_ = spreadCur + Math.min(a.shotIdx, 10) * (d.recoil || 0) * .12;
                        fireWeapon(a, w, () => spreadDir(a.yaw, a.pitch, sp_, new THREE.Vector3()));
                        recoilP += (d.recoil || 0) * (a.shotIdx < 8 ? 1 : .5);
                        recoilY += (a.shotIdx > 4 ? (Math.sin(a.shotIdx * .9) * .6) : 0) * (d.recoil || 0);
                        a.shotIdx++;
                        if (d.scope && scoped)
                            exitScope();
                        if (d.rate < 2 || w === 'deagle' || d.slot === 2)
                            mouseDown = false;
                    }
                }
                else if (am && am.mag === 0 && am.res > 0 && a.reloading <= 0)
                    startReload(a);
                else if (am && am.mag === 0 && mouseDown) {
                    tone(900, .03, .03);
                    mouseDown = false;
                }
            }
        }
        // plant / defuse
        const inSite = siteAt(a.x, a.z);
        const holdE = keys.KeyE;
        hud.prog.hidden = true;
        hud.tip.hidden = true;
        if (a.team === 'att' && a.bomb && inSite && round.phase === 'live') {
            hud.tip.hidden = false;
            hud.tip.textContent = `Hold E to plant the charge at ${inSite}`;
            if (holdE && mv < .5) {
                a.planting += dt;
                hud.prog.hidden = false;
                hud.progI.style.width = (a.planting / 3.2 * 100) + '%';
                if (a.planting >= 3.2)
                    plant(a, inSite);
            }
            else
                a.planting = 0;
        }
        else if (a.team === 'def' && bomb.state === 'planted' && Math.hypot(a.x - bomb.x, a.z - bomb.z) < 1.8) {
            const need = a.kit ? 5 : 10;
            hud.tip.hidden = false;
            hud.tip.textContent = `Hold E to defuse (${need}s)`;
            if (holdE && mv < .5) {
                a.defusing += dt;
                hud.prog.hidden = false;
                hud.progI.style.width = (a.defusing / need * 100) + '%';
                if (a.defusing >= need)
                    defuse(a);
            }
            else
                a.defusing = 0;
        }
        else if (!wheelOpen && round.phase !== 'end' && (round.phase === 'freeze' || clockT - round.liveAt < BUYTIME) && inSpawn(a)) {
            hud.tip.hidden = false;
            hud.tip.textContent = coarse ? 'Tap BUY to open the buy wheel' : 'Press B to open the buy wheel';
        }
        if (bomb.state === 'dropped' && a.team === 'att' && Math.hypot(a.x - bomb.x, a.z - bomb.z) < 1.2) {
            bomb.state = 'carried';
            a.bomb = true;
            center('You picked up the charge', '', 1.8);
        }
        // camera
        cam.position.set(a.x, a.y + a.eye, a.z);
        cam.rotation.set(a.pitch, a.yaw, 0, 'YXZ');
        const fovT = scoped ? (d.scope ? 18 : 60) : 74;
        cam.fov = damp(cam.fov, fovT, 20, dt);
        cam.updateProjectionMatrix();
        // view model sway/bob
        a.step += mv * dt * 1.6;
        vmKick = damp(vmKick, 0, 18, dt);
        vmDip = damp(vmDip, a.reloading > 0 || a.swap > 0 ? 1 : 0, 10, dt);
        vm.position.set(.05 + Math.sin(a.step) * .01 * Math.min(1, mv / 3), -Math.abs(Math.cos(a.step)) * .012 * Math.min(1, mv / 3) - vmDip * .25, vmKick * .06);
        vm.rotation.x = vmKick * .08 + vmDip * .6;
        vm.visible = !scoped;
        // crosshair
        const gap = 4 + spreadCur * innerHeight * 1.4;
        hud.ch[0].style.top = (-gap - 8) + 'px';
        hud.ch[1].style.top = gap + 'px';
        hud.ch[2].style.left = (-gap - 8) + 'px';
        hud.ch[3].style.left = gap + 'px';
        hud.scope.style.opacity = scoped && d.scope ? 1 : 0;
        root.querySelector('.ch').style.display = scoped && d.scope ? 'none' : '';
    }
    function startReload(a) { const w = curW(a), d = W_[w], am = a.ammo[w]; if (!d.mag || !am || am.mag >= d.mag || am.res <= 0 || a.reloading > 0)
        return; a.reloading = d.reload; exitScope(); if (a.isPlayer)
        tone(400, .06, .04, 'triangle'); }
    function exitScope() { scoped = false; }
    function selectSlot(a, s) { if (s === 1 && !a.prim)
        return; if (s === 4 && !a.nades.length)
        return; if (s === 4 && a.slot === 4) {
        a.nades.push(a.nades.shift());
    } if (a.slot === s && s !== 4)
        return; a.slot = s; a.reloading = 0; a.swap = .45; exitScope(); if (a.isPlayer)
        buildVM(curW(a)); }
    function siteAt(x, z) { for (const [S, L] of [[world.A, 'A'], [world.B, 'B']])
        if (Math.hypot(x - (S.cx + .5) * CS, z - (S.cy + .5) * CS) < S.r * CS)
            return L; return null; }
    function inSpawn(a) { const r = a.team === 'att' ? world.tsp : world.csp; return a.x > (r[0] - 3) * CS && a.x < (r[2] + 4) * CS && a.z > (r[1] - 3) * CS && a.z < (r[3] + 4) * CS; }
    function plant(a, site) {
        a.bomb = false;
        a.planting = 0;
        bomb.state = 'planted';
        bomb.x = a.x;
        bomb.z = a.z;
        bomb.t = BOMB_T;
        bomb.site = site;
        a.money += 300;
        round.phase = 'planted';
        const bm = bombMesh();
        bm.visible = true;
        bm.position.set(bomb.x, 0, bomb.z);
        center('Charge planted', `Site ${site}`, 2.5, '#ffb14a');
        tone(1200, .2, .08);
        for (const b of agents)
            if (!b.isPlayer && b.alive) {
                b.path = null;
                b.dest = null;
            }
    }
    let bombM = null, bombLed = null;
    function bombMesh() { if (!bombM) {
        bombM = new THREE.Group();
        const b = new THREE.Mesh(new THREE.BoxGeometry(.35, .16, .25), new THREE.MeshStandardMaterial({ color: 0x3a3a2a }));
        b.position.y = .08;
        bombM.add(b);
        bombLed = new THREE.Mesh(new THREE.SphereGeometry(.035, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2020 }));
        bombLed.position.set(0, .18, 0);
        bombM.add(bombLed);
        scene.add(bombM);
    } return bombM; }
    function defuse(a) { a.defusing = 0; bomb.state = 'defused'; endRound('def', 'The charge was defused'); tone(900, .3, .08, 'triangle'); }
    /* ---------- bots ---------- */
    function siteCenter(L) { const S = L === 'A' ? world.A : world.B; return { x: (S.cx + .5) * CS, z: (S.cy + .5) * CS }; }
    function goal(a) {
        if (round.phase === 'freeze')
            return null;
        if (bomb.state === 'planted') {
            const p = { x: bomb.x, z: bomb.z };
            if (a.team === 'def')
                return p;
            const off = a.i * 1.3;
            return { x: p.x + Math.cos(off) * 6, z: p.z + Math.sin(off) * 6 };
        }
        if (a.team === 'att') {
            if (bomb.state === 'dropped') {
                const near = agents.filter(b => b.alive && b.team === 'att' && !b.isPlayer).sort((x, y) => Math.hypot(x.x - bomb.x, x.z - bomb.z) - Math.hypot(y.x - bomb.x, y.z - bomb.z))[0];
                if (near === a)
                    return { x: bomb.x, z: bomb.z };
            }
            const c = siteCenter(a.bomb ? round.site : a.role);
            if (a.bomb)
                return c;
            const off = a.i * 1.7;
            return { x: c.x + Math.cos(off) * 4, z: c.z + Math.sin(off) * 4 };
        }
        if (a.lastSeen && a.lastSeenT > 0)
            return a.lastSeen;
        const c = siteCenter(a.role);
        const off = a.i * 2.1;
        return { x: c.x + Math.cos(off) * 4.5, z: c.z + Math.sin(off) * 4.5 };
    }
    function botThink(a, dt) {
        a.repath -= dt;
        a.lastSeenT -= dt;
        a.blind = Math.max(0, a.blind - dt);
        a.spot -= dt;
        // perception
        if (a.spot <= 0) {
            a.spot = .12;
            let best = null, bd = 1e9;
            if (a.blind <= .2)
                for (const e of agents) {
                    if (!e.alive || e.team === a.team)
                        continue;
                    const dx = e.x - a.x, dz = e.z - a.z, d = Math.hypot(dx, dz);
                    if (d > 75)
                        continue;
                    const ang = Math.abs(angDiff(a.yaw, Math.atan2(-dx, -dz)));
                    if (ang > 1.9 && !(d < 6))
                        continue;
                    if (!canSee(a, e.x, e.y + (e.crouch ? 1.1 : 1.45), e.z) && !canSee(a, e.x, e.y + (e.crouch ? 1.2 : 1.66), e.z))
                        continue;
                    if (d < bd) {
                        bd = d;
                        best = e;
                    }
                }
            if (best && best !== a.target) {
                a.target = best;
                a.react = R(.28, .5) + (a.blind > 0 ? .3 : 0);
                a.aimErr = .05 + bd * .0012;
                a.shotIdx = 0;
            }
            if (!best && a.target) {
                a.lastSeen = { x: a.target.x, z: a.target.z };
                a.lastSeenT = 3;
                a.target = null;
            }
        }
        const w = curW(a), d = W_[w];
        let moveSp = (d.speed || 5) * .95, mx = 0, mz = 0;
        if (a.reloading > 0) {
            a.reloading -= dt;
            if (a.reloading <= 0) {
                const am = a.ammo[w];
                if (am) {
                    const take = Math.min(d.mag - am.mag, am.res);
                    am.mag += take;
                    am.res -= take;
                }
            }
        }
        if (a.target && a.target.alive) {
            const e = a.target, dx = e.x - a.x, dz = e.z - a.z, dist = Math.hypot(dx, dz);
            const ty = Math.atan2(-dx, -dz), aimY = e.y + (Math.random() < .3 ? 1.62 : 1.3), tp = Math.atan2(aimY - (a.y + a.eye), dist);
            a.yaw += angDiff(a.yaw, ty) * Math.min(1, dt * 9);
            a.pitch = damp(a.pitch, tp, 9, dt);
            a.aimErr = damp(a.aimErr, .008, 1.6, dt);
            a.react -= dt;
            if (a.slot === 4 || (d.melee && dist > 2)) {
                a.slot = a.prim ? 1 : 2;
            }
            if (a.react <= 0 && a.reloading <= 0 && Math.abs(angDiff(a.yaw, ty)) < .15) {
                const am = a.ammo[curW(a)], wd = W_[curW(a)];
                if (wd.melee) {
                    if (dist < 2 && clockT > a.nextFire) {
                        a.nextFire = clockT + 1 / wd.rate;
                        fireWeapon(a, 'knife', () => spreadDir(a.yaw, a.pitch, 0, new THREE.Vector3()));
                    }
                    else {
                        mx = dx / dist;
                        mz = dz / dist;
                    }
                }
                else if (am && am.mag > 0) {
                    if (clockT >= a.nextFire) {
                        a.nextFire = clockT + 1 / wd.rate * (a.burst > 5 ? 3.2 : 1);
                        a.burst = a.burst > 5 ? 0 : a.burst + 1;
                        am.mag--;
                        const err = a.aimErr + (wd.spread || 0) + a.burst * (wd.recoil || 0) * .25;
                        const ey = a.yaw + R(-1, 1) * err, ep = a.pitch + R(-1, 1) * err * .7;
                        fireWeapon(a, curW(a), () => spreadDir(ey, ep, wd.pellets ? wd.spread : 0, new THREE.Vector3()));
                    }
                }
                else if (am && am.res > 0) {
                    a.reloading = wd.reload;
                }
                else if (a.prim && a.slot === 1) {
                    a.slot = 2;
                }
            }
            if (dist > 18 && !(W_[curW(a)].pellets))
                moveSp = 0;
            else {
                const st = Math.sin(clockT * 2.3 + a.i) * .9;
                mx = Math.cos(a.yaw) * st;
                mz = -Math.sin(a.yaw) * st;
                moveSp = 2.2;
            }
            a.dest = null;
        }
        else {
            a.target = null;
            if (a.slot === 2 && a.prim && a.reloading <= 0)
                a.slot = 1;
            const am = a.ammo[curW(a)];
            if (am && am.mag < (W_[curW(a)].mag || 0) * .4 && am.res > 0 && a.reloading <= 0)
                a.reloading = W_[curW(a)].reload;
            // objectives
            if (a.team === 'att' && a.bomb && round.phase === 'live') {
                const s = siteAt(a.x, a.z);
                if (s && Math.hypot(a.x - siteCenter(s).x, a.z - siteCenter(s).z) < 3.2) {
                    a.planting += dt;
                    moveSp = 0;
                    if (a.planting >= 3.2)
                        plant(a, s);
                }
                else
                    a.planting = 0;
            }
            if (a.team === 'def' && bomb.state === 'planted' && Math.hypot(a.x - bomb.x, a.z - bomb.z) < 1.4) {
                a.defusing += dt;
                moveSp = 0;
                if (a.defusing >= (a.kit ? 5 : 10))
                    defuse(a);
            }
            else
                a.defusing = 0;
            if (a.team === 'att' && bomb.state === 'dropped' && Math.hypot(a.x - bomb.x, a.z - bomb.z) < 1.2) {
                bomb.state = 'carried';
                a.bomb = true;
            }
            const gl = goal(a);
            if (gl && moveSp > 0) {
                if (!a.path || a.repath <= 0 || Math.hypot((a.dest?.x || 0) - gl.x, (a.dest?.z || 0) - gl.z) > 2) {
                    a.path = findPath(a.x, a.z, gl.x, gl.z);
                    a.pi = 1;
                    a.dest = gl;
                    a.repath = R(2.5, 4);
                }
                if (a.path && a.pi < a.path.length) {
                    const p = a.path[a.pi], dx = p.x - a.x, dz = p.z - a.z, dl = Math.hypot(dx, dz);
                    if (dl < .5)
                        a.pi++;
                    else {
                        mx = dx / dl;
                        mz = dz / dl;
                        a.yaw += angDiff(a.yaw, Math.atan2(-dx, -dz)) * Math.min(1, dt * 6);
                        a.pitch = damp(a.pitch, 0, 4, dt);
                    }
                }
                else if (a.path && a.pi >= a.path.length) {
                    moveSp = 0;
                    a.yaw += angDiff(a.yaw, a.team === 'def' ? Math.atan2(-(world.W * CS / 2 - a.x), -(world.H * CS - a.z)) : a.yaw) * dt;
                }
            }
            if (a.lastSeen && a.lastSeenT > 0 && !a.path) {
                const dx = a.lastSeen.x - a.x, dz = a.lastSeen.z - a.z;
                a.yaw += angDiff(a.yaw, Math.atan2(-dx, -dz)) * Math.min(1, dt * 5);
            }
            // throw a grenade toward the last known enemy now and then
            if (a.nades.length && a.lastSeen && a.lastSeenT > 1.5 && Math.random() < dt * .25) {
                const t = a.nades[0];
                if (t !== 'smoke' || a.team === 'att') {
                    const dx = a.lastSeen.x - a.x, dz = a.lastSeen.z - a.z;
                    a.yaw = Math.atan2(-dx, -dz);
                    a.pitch = clamp(Math.hypot(dx, dz) * .012, .05, .5);
                    throwNade(a, t);
                    a.nades.shift();
                }
            }
        }
        if (round.phase === 'freeze')
            moveSp = 0;
        const L = Math.hypot(mx, mz) || 1;
        a.vx = damp(a.vx, mx / L * moveSp * (mx || mz ? 1 : 0), 10, dt);
        a.vz = damp(a.vz, mz / L * moveSp * (mx || mz ? 1 : 0), 10, dt);
        a.x += a.vx * dt;
        a.z += a.vz * dt;
        collide(a);
        // stuck?
        const moved = Math.hypot(a.x - a.lx, a.z - a.lz);
        a.lx = a.x;
        a.lz = a.z;
        if (moveSp > 1 && moved < .4 * dt && a.path) {
            a.stuckT += dt;
            if (a.stuckT > 1.2) {
                a.stuckT = 0;
                a.path = null;
                a.x += R(-.3, .3);
                a.z += R(-.3, .3);
            }
        }
        else
            a.stuckT = 0;
        // animate
        const sp = Math.hypot(a.vx, a.vz);
        a.step += sp * dt * 2.2;
        const k = Math.min(1, sp / 3.5) * .8;
        a.body.legs[0].rotation.x = Math.sin(a.step) * k;
        a.body.legs[1].rotation.x = -Math.sin(a.step) * k;
        a.body.g.position.set(a.x, a.y, a.z);
        a.body.g.rotation.set(0, a.yaw, 0);
    }
    /* ---------- buy wheel ---------- */
    function canBuy() { return player.alive && inSpawn(player) && round.phase !== 'end' && (round.phase === 'freeze' || clockT - round.liveAt < BUYTIME); }
    function openWheel() { if (!canBuy()) {
        center('Buy time is over', '', 1.2);
        return;
    } wheelOpen = true; wheelCat = null; exitLock(); renderWheel(); hud.wheel.hidden = false; }
    function closeWheel(relock) { wheelOpen = false; hud.wheel.hidden = true; if (relock)
        lockPointer(); }
    function renderWheel() {
        hud.wm.textContent = '$' + player.money;
        hud.wt.textContent = wheelCat === null ? 'Pick a category' : BUY[wheelCat][0];
        hud.ring.innerHTML = '';
        const items = wheelCat === null ? BUY.map((b, i) => ({ label: b[0], i })) : BUY[wheelCat][1].map(k => ({ k }));
        const Rr = Math.min(innerWidth, innerHeight) * (coarse ? .32 : .26), n = items.length + (wheelCat === null ? 0 : 1);
        items.forEach((it, i) => {
            const ang = -Math.PI / 2 + i / n * Math.PI * 2, b = document.createElement('button');
            b.style.left = Math.cos(ang) * Rr + 'px';
            b.style.top = Math.sin(ang) * Rr + 'px';
            if (it.k) {
                const d = W_[it.k], own = owns(it.k), bad = (d.side && d.side !== player.team), poor = player.money < d.price;
                b.innerHTML = `${esc(d.name)}<small>${own ? 'owned' : bad ? (d.side === 'att' ? 'attackers only' : 'defenders only') : '$' + d.price}</small>`;
                b.disabled = own || bad || poor;
                b.onclick = () => { buy(it.k); renderWheel(); };
                b.title = `${i + 1}`;
            }
            else {
                b.innerHTML = `<span style="opacity:.6">${i + 1}</span> ${esc(it.label)}`;
                b.onclick = () => { wheelCat = it.i; renderWheel(); };
            }
            hud.ring.append(b);
        });
        if (wheelCat !== null) {
            const ang = -Math.PI / 2 + items.length / n * Math.PI * 2, b = document.createElement('button');
            b.style.left = Math.cos(ang) * Rr + 'px';
            b.style.top = Math.sin(ang) * Rr + 'px';
            b.textContent = '← Back';
            b.onclick = () => { wheelCat = null; renderWheel(); };
            hud.ring.append(b);
        }
    }
    function owns(k) { const d = W_[k], p = player; if (d.gear === 1)
        return p.armor >= 100; if (d.gear === 2)
        return p.armor >= 100 && p.helmet; if (d.gear === 3)
        return p.kit; if (d.nade)
        return p.nades.includes(k) || p.nades.length >= 3; return p.prim === k || p.sec === k; }
    function buy(k) {
        const d = W_[k], p = player;
        if (!canBuy() || owns(k) || p.money < d.price)
            return;
        p.money -= d.price;
        tone(1300, .06, .05, 'triangle');
        if (d.gear === 1)
            p.armor = 100;
        else if (d.gear === 2) {
            p.armor = 100;
            p.helmet = true;
        }
        else if (d.gear === 3)
            p.kit = true;
        else if (d.nade)
            p.nades.push(k);
        else if (d.slot === 1) {
            p.prim = k;
            fillAmmo(p, k);
            selectSlot(p, 1);
            p.swap = 0;
        }
        else {
            p.sec = k;
            fillAmmo(p, k);
            selectSlot(p, 2);
            p.swap = 0;
        }
        buildVM(curW(p));
    }
    /* ---------- input ---------- */
    function lockPointer() { if (coarse)
        return; try {
        const r = canvas.requestPointerLock();
        if (r && r.catch)
            r.catch(() => { });
    }
    catch (e) { } }
    function exitLock() { if (document.pointerLockElement)
        document.exitPointerLock(); }
    document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === canvas; });
    addEventListener('mousemove', e => { if (!running || wheelOpen || !hud.ov.hidden)
        return; if (!locked && !(e.buttons & 1))
        return; look.yaw -= e.movementX * sens * (scoped ? .35 : 1); look.pitch = clamp(look.pitch - e.movementY * sens * (scoped ? .35 : 1), -1.45, 1.45); });
    canvas.addEventListener('mousedown', e => { if (!running || !hud.ov.hidden)
        return; if (!locked && !coarse) {
        lockPointer();
    } if (e.button === 0)
        mouseDown = true; if (e.button === 2) {
        const w = curW(player);
        if (W_[w].scope) {
            scoped = !scoped;
        }
    } });
    addEventListener('mouseup', e => { if (e.button === 0)
        mouseDown = false; });
    canvas.addEventListener('contextmenu', e => { if (running)
        e.preventDefault(); });
    addEventListener('keydown', e => {
        if (!running)
            return;
        keys[e.code] = true;
        if (e.code === 'Tab') {
            e.preventDefault();
            showBoard = true;
        }
        if (!hud.ov.hidden)
            return;
        if (e.code === 'KeyB' && !e.repeat) {
            wheelOpen ? closeWheel(true) : openWheel();
        }
        if (wheelOpen && /^Digit[1-9]$/.test(e.code)) {
            const n = +e.code.slice(5) - 1;
            if (wheelCat === null) {
                if (BUY[n]) {
                    wheelCat = n;
                    renderWheel();
                }
            }
            else {
                const k = BUY[wheelCat][1][n];
                if (k) {
                    buy(k);
                    renderWheel();
                }
                else if (n === BUY[wheelCat][1].length) {
                    wheelCat = null;
                    renderWheel();
                }
            }
            return;
        }
        if (e.code === 'Escape') {
            if (wheelOpen)
                closeWheel(false);
            else
                pauseMenu();
        }
        if (!player || !player.alive)
            return;
        if (e.code === 'Digit1')
            selectSlot(player, 1);
        if (e.code === 'Digit2')
            selectSlot(player, 2);
        if (e.code === 'Digit3')
            selectSlot(player, 3);
        if (e.code === 'Digit4')
            selectSlot(player, 4);
        if (e.code === 'KeyR')
            startReload(player);
        if (e.code === 'KeyQ')
            selectSlot(player, player.slot === 1 ? 2 : player.prim ? 1 : 3);
        if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code))
            e.preventDefault();
    });
    addEventListener('keyup', e => { keys[e.code] = false; if (e.code === 'Tab')
        showBoard = false; });
    addEventListener('wheel', e => { if (!running || wheelOpen || !player || !player.alive)
        return; const order = [1, 2, 3, 4].filter(s => s === 3 || (s === 1 && player.prim) || s === 2 || (s === 4 && player.nades.length)); const i = order.indexOf(player.slot); selectSlot(player, order[(i + (e.deltaY > 0 ? 1 : -1) + order.length) % order.length]); }, { passive: true });
    function pauseMenu() {
        exitLock();
        hud.ov.hidden = false;
        hud.ov.innerHTML = `<div class="card"><h2>Paused</h2><p>${esc(world.name)} · Round ${round.n} · Attackers ${score.att} – ${score.def} Defenders</p>
  <p style="margin:0 0 10px">Mouse sensitivity <input type="range" min="0.6" max="4" step="0.1" value="${(sens / .001).toFixed(1)}" data-sens style="vertical-align:middle"></p>
  <button class="pri" data-a="res">Resume</button><button data-a="leave">${opts.from === 'highway' ? 'Leave match (back to highway)' : 'Leave match'}</button></div>`;
        hud.ov.querySelector('[data-sens]').oninput = e => { sens = +e.target.value * .001; };
        hud.ov.querySelector('[data-a=res]').onclick = () => { hud.ov.hidden = true; lockPointer(); };
        hud.ov.querySelector('[data-a=leave]').onclick = () => stop(false);
    }
    // touch controls
    function setupTouch() {
        hud.touch.hidden = false;
        hud.esc.hidden = true;
        hud.touch.innerHTML = `<button data-t="fire" style="right:24px;bottom:120px;width:84px;height:84px;background:rgba(255,106,26,.45)">FIRE</button><button data-t="jump" style="right:120px;bottom:40px">JUMP</button><button data-t="reload" style="right:24px;bottom:220px">R</button><button data-t="buy" style="right:200px;bottom:40px">BUY</button><button data-t="use" style="right:120px;bottom:130px">E</button><button data-t="swap" style="right:104px;bottom:220px">SWAP</button><button data-t="menu" style="right:14px;top:60px;width:48px;height:48px">II</button>`;
        hud.touch.querySelectorAll('button').forEach(b => {
            const t = b.dataset.t;
            b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); if (t === 'fire')
                touchFire = true; if (t === 'jump')
                keys.Space = true; if (t === 'use')
                keys.KeyE = true; if (t === 'reload')
                startReload(player); if (t === 'buy')
                wheelOpen ? closeWheel(false) : openWheel(); if (t === 'swap')
                selectSlot(player, player.slot === 1 ? 2 : player.prim ? 1 : 3); if (t === 'menu')
                pauseMenu(); });
            for (const ev of ['pointerup', 'pointercancel', 'pointerleave'])
                b.addEventListener(ev, () => { if (t === 'fire')
                    touchFire = false; if (t === 'jump')
                    keys.Space = false; if (t === 'use')
                    keys.KeyE = false; });
        });
        const tp = {};
        canvas.addEventListener('pointerdown', e => { if (!running || e.pointerType !== 'touch')
            return; tp[e.pointerId] = { x: e.clientX, y: e.clientY, left: e.clientX < innerWidth * .4 }; });
        canvas.addEventListener('pointermove', e => { const t = tp[e.pointerId]; if (!t || !running)
            return; if (t.left) {
            touchMove.x = clamp((e.clientX - t.x) / 50, -1, 1);
            touchMove.y = clamp((e.clientY - t.y) / 50, -1, 1);
        }
        else {
            look.yaw -= (e.clientX - t.x) * .006;
            look.pitch = clamp(look.pitch - (e.clientY - t.y) * .006, -1.45, 1.45);
            t.x = e.clientX;
            t.y = e.clientY;
        } });
        const end = e => { const t = tp[e.pointerId]; if (t && t.left) {
            touchMove.x = touchMove.y = 0;
        } delete tp[e.pointerId]; };
        canvas.addEventListener('pointerup', end);
        canvas.addEventListener('pointercancel', end);
    }
    /* ---------- HUD ---------- */
    let hudT = 0;
    function updateHud(dt) {
        const p = player, w = curW(p), d = W_[w], am = p.ammo[w];
        hudT -= dt;
        hud.hp.textContent = Math.max(0, p.hp);
        hud.ar.textContent = p.armor + (p.helmet ? ' ⛑' : '');
        hud.m.textContent = '$' + p.money;
        hud.side.textContent = p.team === 'att' ? 'attackers' : 'defenders';
        hud.wn.textContent = d.name + (p.bomb ? ' · carrying charge' : '');
        hud.am.textContent = d.mag && am ? `${am.mag} / ${am.res}` : d.nade ? 'throw' : '—';
        hud.nades.textContent = p.nades.map(n => W_[n].name).join(' · ') + (p.kit ? ' · kit' : '');
        hud.dmg.style.boxShadow = hud.dmg.style.boxShadow.replace(/rgba\(255, ?0, ?0, ?([\d.]+)\)/, (m, a) => `rgba(255,0,0,${Math.max(0, a - dt * 1.2).toFixed(2)})`);
        const t = round.phase === 'planted' ? bomb.t : round.t;
        hud.clock.textContent = round.phase === 'planted' ? '💣 ' + Math.ceil(bomb.t) : `${Math.floor(Math.max(0, t) / 60)}:${String(Math.floor(Math.max(0, t) % 60)).padStart(2, '0')}`;
        hud.clock.classList.toggle('red', round.phase === 'planted' || (round.phase === 'live' && t < 15));
        root.querySelector('[data-s=att]').textContent = score.att;
        root.querySelector('[data-s=def]').textContent = score.def;
        for (const team of ['att', 'def'])
            root.querySelector(`[data-a=${team}]`).innerHTML = agents.filter(a => a.team === team).map(a => `<i class="${a.alive ? '' : 'd'}"></i>`).join('');
        if (centerT > 0) {
            centerT -= dt;
            if (centerT <= 0)
                hud.center.innerHTML = '';
        }
        if (showBoard && hud.ov.hidden === false && hud.ov.dataset.board !== '1')
            return;
        if (showBoard) {
            hud.ov.hidden = false;
            hud.ov.dataset.board = '1';
            hud.ov.innerHTML = `<div class="card"><h2>${esc(world.name)}</h2>${boardHTML()}</div>`;
        }
        else if (hud.ov.dataset.board === '1') {
            hud.ov.hidden = true;
            hud.ov.dataset.board = '';
        }
        if (hudT <= 0) {
            hudT = .1;
            drawRadar();
        }
    }
    function drawRadar() {
        const c = rctx, W = world.W, H = world.H, cw = hud.radar.width, ch = hud.radar.height, s = Math.min(cw / (W * 6), ch / (H * 6));
        c.clearRect(0, 0, cw, ch);
        c.save();
        c.translate((cw - W * 6 * s) / 2, (ch - H * 6 * s) / 2);
        c.scale(s, s);
        c.drawImage(world.radarBg, 0, 0);
        const px = v => v / CS * 6;
        for (const a of agents) {
            if (!a.alive)
                continue;
            const mine = a.team === player.team;
            if (!mine && !(agents.some(b => b.alive && b.team === player.team && b.target === a) || (clockT - a.lastShot < 1.2)))
                continue;
            c.fillStyle = a.isPlayer ? '#ffd23f' : mine ? (a.team === 'att' ? '#f0b46a' : '#7cb8ff') : '#ff4d4d';
            c.beginPath();
            c.arc(px(a.x), px(a.z), a.isPlayer ? 11 : 9, 0, 7);
            c.fill();
            if (a.isPlayer) {
                c.strokeStyle = '#ffd23f';
                c.lineWidth = 5;
                c.beginPath();
                c.moveTo(px(a.x), px(a.z));
                c.lineTo(px(a.x) - Math.sin(a.yaw) * 30, px(a.z) - Math.cos(a.yaw) * 30);
                c.stroke();
            }
        }
        if (bomb.state !== 'carried' || player.team === 'att') {
            const b = bomb.state === 'carried' ? agents.find(a => a.bomb) : bomb;
            if (b && (bomb.state !== 'carried' || b)) {
                c.fillStyle = bomb.state === 'planted' ? '#ff3030' : '#ffb14a';
                c.fillRect(px(b.x) - 7, px(b.z) - 7, 14, 14);
            }
        }
        c.restore();
    }
    /* ---------- main loop ---------- */
    function frame(rdt, noRender) {
        if (!running)
            return;
        const dt = Math.min(rdt, .05);
        clockT += dt;
        if (hud.ov.hidden || hud.ov.dataset.board === '1') {
            // round clock
            if (round.phase === 'freeze') {
                round.t -= dt;
                if (round.t <= 0) {
                    round.phase = 'live';
                    round.t = ROUND_T;
                    round.liveAt = clockT;
                    tone(880, .2, .08);
                    center('Go!', '', 1);
                }
            }
            else if (round.phase === 'live') {
                round.t -= dt;
                if (round.t <= 0)
                    endRound('def', 'Time ran out');
            }
            else if (round.phase === 'planted') {
                bomb.t -= dt;
                bomb.beep -= dt;
                const iv = Math.max(.12, bomb.t / BOMB_T);
                if (bomb.beep <= 0) {
                    bomb.beep = iv;
                    tone(1900, .06, Math.max(.02, .12 - Math.hypot(player.x - bomb.x, player.z - bomb.z) * .002), 'square');
                    if (bombLed)
                        bombLed.visible = !bombLed.visible;
                }
                if (bomb.t <= 0) {
                    bomb.state = 'exploded';
                    boom(Math.hypot(player.x - bomb.x, player.z - bomb.z));
                    for (let i = 0; i < 60; i++)
                        part(bomb.x, 1, bomb.z, R(-10, 10), R(2, 14), R(-10, 10), i % 3 ? 0xffb040 : 0x444040, 1.5, 5, 1.4, 5);
                    for (const a of agents)
                        if (a.alive) {
                            const d = Math.hypot(a.x - bomb.x, a.z - bomb.z);
                            if (d < 18)
                                applyDamage(a, 500 * (1 - d / 18), 'body', null, 'charge');
                        }
                    bombMesh().visible = false;
                    endRound('att', 'The charge exploded');
                }
            }
            else if (round.phase === 'end') {
                round.t -= dt;
                if (round.t <= 0 && !ended) {
                    bombMesh().visible = false;
                    newRound();
                }
            }
            if (round.phase === 'live' || round.phase === 'planted') {
                const al = t => agents.some(a => a.alive && a.team === t);
                if (!al('def'))
                    endRound('att', 'All defenders eliminated');
                else if (!al('att') && bomb.state !== 'planted')
                    endRound('def', 'All attackers eliminated');
            }
            updatePlayer(dt);
            for (const a of agents)
                if (!a.isPlayer && a.alive)
                    botThink(a, dt);
            updateNades(dt);
            for (let i = tracers.length - 1; i >= 0; i--) {
                const t = tracers[i];
                t.t -= dt;
                if (t.t <= 0) {
                    scene.remove(t.l);
                    t.l.geometry.dispose();
                    tracers.splice(i, 1);
                }
            }
            for (const p of partPool) {
                if (p.life <= 0)
                    continue;
                p.life -= dt;
                if (p.life <= 0) {
                    p.s.visible = false;
                    continue;
                }
                const k = 1 - p.life / p.max;
                p.v[1] -= p.g * dt;
                p.s.position.x += p.v[0] * dt;
                p.s.position.y += p.v[1] * dt;
                p.s.position.z += p.v[2] * dt;
                p.s.scale.setScalar(p.s0 + (p.s1 - p.s0) * k);
                p.s.material.opacity = 1 - k;
            }
            if (bomb.state === 'dropped') {
                const bm = bombMesh();
                bm.visible = true;
                bm.position.set(bomb.x, 0, bomb.z);
            }
            else if (bomb.state === 'carried' && bombM)
                bombM.visible = false;
            // spectate when dead
            if (!player.alive) {
                hud.tip.hidden = true;
                hud.prog.hidden = true;
                root.querySelector('.ch').style.display = 'none';
                hud.scope.style.opacity = 0;
                const mates = agents.filter(a => a.alive && a.team === player.team && !a.isPlayer);
                const f = mates[0] || agents.find(a => a.alive);
                if (f) {
                    cam.position.set(f.x + Math.sin(f.yaw) * 3.2, f.y + 2.4, f.z + Math.cos(f.yaw) * 3.2);
                    cam.lookAt(f.x, f.y + 1.4, f.z);
                }
                vm.visible = false;
            }
            updateHud(dt);
        }
        if (noRender)
            return;
        sun.position.set(world.W * CS / 2 + 50, 90, world.H * CS / 2 + 30);
        renderer.autoClear = true;
        renderer.render(scene, cam);
        if (player.alive && vm.visible) {
            renderer.autoClear = false;
            renderer.clearDepth();
            renderer.render(vmScene, vmCam);
            renderer.autoClear = true;
        }
    }
    function start(o) { running = true; root.hidden = false; if (coarse && !start.touch) {
        setupTouch();
        start.touch = true;
    } hud.ov.hidden = true; hud.ov.dataset.board = ''; look = { yaw: 0, pitch: 0 }; startMatch(o); look.yaw = player.yaw; cam.fov = 74; lockPointer(); }
    function stop(won) { running = false; root.hidden = true; exitLock(); closeWheel(false); if (ctx.onExit)
        ctx.onExit({ won, score: { ...score }, map: world.name }); }
    return { start, frame, stop, active: () => running, _dbg: () => ({ agents, round, score, player, bomb, world }) };
}
