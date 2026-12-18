// @ts-nocheck
// Highway Rush — the whole game: rendering, physics, AI, police and the
// multiplayer client. This is a faithful TypeScript port of the original game
// script: the logic is unchanged on purpose. Type-checking is disabled on this
// file because the dense, loosely-typed Three.js game code was preserved
// verbatim; tsc still transpiles it to the browser ES module served as game.js.
import * as THREE from 'three';
import { createFPS, FPS_MAPS } from './fps.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
{
    const $ = s => document.querySelector(s);
    const canvas = $('#c');
    const coarse = matchMedia('(pointer:coarse)').matches || /[?&]mob\b/.test(location.search);
    let renderer;
    try {
        renderer = new THREE.WebGLRenderer({ canvas, antialias: !coarse, powerPreference: 'high-performance' });
    }
    catch (e) {
        $('#loading').textContent = 'This browser could not start WebGL, which the game needs.';
        throw e;
    }
    // adaptive render resolution: sharp by default (min(dpr,2) on phones), drops only under sustained load and recovers when smooth; never below 1.0 absolute, never below 0.85x of target.
    const DPR_T = coarse ? Math.min(devicePixelRatio, 2) : Math.min(devicePixelRatio, 1.75);
    let resScale = 1, _resAcc = 0, _resFrames = 0, _resCd = 0;
    function applyRes() { renderer.setPixelRatio(Math.max(1, DPR_T * resScale)); renderer.setSize(innerWidth, innerHeight, false); }
    function adaptRes(rdt) { if (!coarse)
        return; _resAcc += rdt; _resFrames++; if (_resCd > 0)
        _resCd -= rdt; if (_resAcc < .5)
        return; const fps = _resFrames / _resAcc; _resAcc = 0; _resFrames = 0; if (_resCd > 0)
        return; let ns = resScale; if (fps < 50 && resScale > .85)
        ns = Math.max(.85, resScale - .05);
    else if (fps > 57 && resScale < 1)
        ns = Math.min(1, resScale + .05); if (ns !== resScale) {
        resScale = ns;
        applyRes();
        _resCd = 1.2;
    } }
    applyRes();
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const scene = new THREE.Scene();
    // image-based lighting: a one-time prefiltered environment so paint, chrome and glass get real reflections and grounded ambient (no HDR file; negligible runtime cost)
    try {
        const _pm = new THREE.PMREMGenerator(renderer);
        scene.environment = _pm.fromScene(new RoomEnvironment(), .04).texture;
        _pm.dispose();
        scene.environmentIntensity = .35;
    }
    catch (e) {
        console.warn('IBL unavailable', e);
    }
    const camera = new THREE.PerspectiveCamera(60, 1, .1, 2200);
    function resize() { applyRes(); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
    addEventListener('resize', resize);
    addEventListener('orientationchange', () => { resize(); setTimeout(resize, 250); });
    resize();
    /* ---------- helpers ---------- */
    let seed = (Date.now() % 2147483647) | 0;
    const rng = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    const R = (a, b) => a + (b - a) * rng(), pick = a => a[Math.floor(rng() * a.length)];
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
    const cyl = (a, b, h, s = 8) => new THREE.CylinderGeometry(a, b, h, s);
    const mat = (c, o = {}) => { const m = new THREE.MeshStandardMaterial({ color: c, roughness: .85, flatShading: true, ...o }); m.userData.own = true; return m; };
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const aniso = Math.min(maxAniso, coarse ? 4 : maxAniso);
    function canvasTex(w, h, draw, rep = [1, 1], srgb = true) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); if (srgb)
        t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t; }
    const softTex = canvasTex(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.35, 'rgba(255,255,255,.55)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); }, [1, 1], false);
    const dummy = new THREE.Object3D();
    /* ---------- road path: an endless generated road with curves and hills; game logic runs in road space (x across, z = -distance) ---------- */
    const PATH = { px: [], pz: [], py: [], h: [], n: 0, S0: 400, st: null, ph: [], turns: [] };
    const RW = { half: 8, lanes: 2 };
    const JN = [];
    const _pp = { x: 0, z: 0, h: 0, y: 0, g: 0 };
    const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const turnShape = u => u <= 0 || u >= 1 ? 0 : sstep(0, .32, u) * (1 - sstep(.68, 1, u));
    const TURN_AREA = .68;
    function curvAt(si) { let k = curvBase(si); for (const t of PATH.turns)
        if (si >= t.si0 && si < t.si0 + t.len)
            k += t.k * turnShape((si - t.si0) / t.len); return k; }
    function headBase(si) { const st = PATH.st, ph = PATH.ph, w = st.wl || 1, r = sstep(PATH.S0 + 150, PATH.S0 + 650, si); return r * (st.amp || .45) * (.55 * Math.sin(si / (260 * w) + ph[0]) + .3 * Math.sin(si / (640 * w) + ph[1]) + .15 * Math.sin(si / (1400 * w) + ph[2])); }
    function curvBase(si) { return (headBase(si + 1) - headBase(si - 1)) / 2; }
    function roadYAt(si) { const st = PATH.st, ph = PATH.ph, r = sstep(PATH.S0, PATH.S0 + 550, si); return st.base + st.hill * r * (Math.sin(si / 430 + ph[3]) + .6 * Math.sin(si / 190 + ph[4]) + 1.6 * Math.sin(si / 1900 + ph[5])); }
    function resetPath(st) { PATH.turns = []; PATH.net = 0; PATH.st = st; PATH.ph = [0, 0, 0, 0, 0, 0].map(() => R(0, 6.283)); PATH.px = [0]; PATH.pz = [0]; PATH.h = [0]; PATH.py = [roadYAt(0)]; PATH.n = 1; RH.clear(); rhAdd(0); }
    function extendPath(toSi) {
        while ((PATH.n - 1) * 2 < toSi) {
            const i = PATH.n - 1, h = PATH.h[i] + curvAt(i * 2 + 1) * 2, x = PATH.px[i] - Math.sin(h) * 2, z = PATH.pz[i] - Math.cos(h) * 2;
            PATH.h.push(h);
            PATH.px.push(x);
            PATH.pz.push(z);
            PATH.py.push(roadYAt((i + 1) * 2));
            PATH.n++;
            if ((PATH.n - 1) % 3 === 0) {
                rhAdd(PATH.n - 1);
                markDirty(x, z);
            }
        }
    }
    function pathPose(s) {
        if (!PATH.n) {
            _pp.x = 0;
            _pp.z = -s;
            _pp.h = 0;
            _pp.y = 0;
            _pp.g = 0;
            return _pp;
        }
        const si = s + PATH.S0;
        if (si < 0) {
            const h = PATH.h[0];
            _pp.h = h;
            _pp.x = PATH.px[0] - Math.sin(h) * si;
            _pp.z = PATH.pz[0] - Math.cos(h) * si;
            _pp.y = PATH.py[0];
            _pp.g = 0;
            return _pp;
        }
        if (si >= (PATH.n - 1) * 2 - 2)
            extendPath(si + 400);
        const f = si / 2, i = Math.floor(f), t = f - i, P_ = PATH;
        _pp.x = P_.px[i] + (P_.px[i + 1] - P_.px[i]) * t;
        _pp.z = P_.pz[i] + (P_.pz[i + 1] - P_.pz[i]) * t;
        _pp.h = P_.h[i] + (P_.h[i + 1] - P_.h[i]) * t;
        _pp.y = P_.py[i] + (P_.py[i + 1] - P_.py[i]) * t;
        _pp.g = (P_.py[i + 1] - P_.py[i]) / 2;
        return _pp;
    }
    function toWorld(rx, y, rz, v) { const p = pathPose(-rz), c = Math.cos(p.h), sn = Math.sin(p.h); return v.set(p.x + c * rx, y + p.y, p.z - sn * rx); }
    function place(o, rx, y, rz, yaw, pitch) { const p = pathPose(-rz), c = Math.cos(p.h), sn = Math.sin(p.h); o.rotation.order = 'YXZ'; o.position.set(p.x + c * rx, y + p.y, p.z - sn * rx); o.rotation.y = yaw + p.h; o.rotation.x = pitch === undefined ? Math.atan(p.g) * Math.cos(yaw) : pitch; }
    function velToWorld(vx, vz, rz, v) { const h = pathPose(-rz).h, c = Math.cos(h), sn = Math.sin(h); return v.set(vx * c + vz * sn, v.y, -vx * sn + vz * c); }
    /* spatial hash of road samples, for terrain flattening and prop placement */
    const RH = new Map(), RCELL = 85;
    const hk = (i, j) => (i + 50000) * 100000 + (j + 50000);
    function rhPut(e) { const key = hk(Math.floor(e.x / RCELL), Math.floor(e.z / RCELL)); let a = RH.get(key); if (!a)
        RH.set(key, a = []); a.push(e); }
    function rhAdd(k) { rhPut({ x: PATH.px[k], z: PATH.pz[k], y: PATH.py[k], i: k, tag: 0 }); }
    function rhDel(x, z, pred) { const key = hk(Math.floor(x / RCELL), Math.floor(z / RCELL)), a = RH.get(key); if (a)
        RH.set(key, a.filter(e => !pred(e))); }
    /* ---------- settings ---------- */
    const VEH = {
        bike: { name: 'Street bike', kind: 'bike', top: 86, accel: 15, handling: 1.25, grip: 1, color: 0xff5a1f, l: 2.1, w: .8, hgt: 1.6 },
        hatch: { name: 'Hatchback', style: 'hatch', top: 57, accel: 9.5, handling: 1.15, grip: 1, color: 0xf2c230, w: 1.75, l: 3.9, h: .62, ch: .6, cl: 2.1, cz: .3, ride: .28, wr: .32, axles: [-1.25, 1.2] },
        sedan: { name: 'Luxury sedan', style: 'sedan', top: 72, accel: 10.5, handling: 1, grip: 1.05, color: 0xaab3bf, w: 1.88, l: 4.9, h: .6, ch: .52, cl: 2.5, cz: .3, ride: .26, wr: .35, axles: [-1.5, 1.5], grille: true },
        coupe: { name: 'Sports coupe', style: 'coupe', top: 88, accel: 13, handling: 1.1, grip: 1.1, color: 0xd7263d, w: 1.95, l: 4.5, h: .5, ch: .4, cl: 1.9, cz: .45, ride: .17, wr: .34, axles: [-1.42, 1.35], spoiler: true },
        suv: { name: 'SUV', style: 'suv', top: 58, accel: 9, handling: .85, grip: .95, color: 0x2f6f5e, w: 2, l: 4.8, h: .9, ch: .68, cl: 2.8, cz: .3, ride: .38, wr: .42, axles: [-1.5, 1.5] },
        truck: { name: 'Semi truck', kind: 'truck', top: 42, accel: 5, handling: .6, grip: .9, color: 0x2a5db0, w: 2.5, l: 13, hgt: 3.9 },
        van: { name: 'Van', style: 'van', menu: false, top: 46, accel: 7, handling: .8, grip: .95, color: 0xe8e8e8, w: 1.95, l: 5.1, h: 1.35, ch: .5, cl: 1.3, cz: -1.75, ride: .32, wr: .37, axles: [-1.75, 1.65] },
        bus: { name: 'Bus', menu: false, kind: 'bus', top: 36, accel: 4, handling: .55, grip: .9, color: 0xd23a2c, w: 2.5, l: 11.8, hgt: 3.05 },
        auto: { name: 'Auto-rickshaw', menu: false, kind: 'auto', top: 18, accel: 4.5, handling: 1.15, grip: .9, color: 0xf2c014, w: 1.38, l: 2.5, hgt: 1.95 },
        moto: { name: 'Motorbike', menu: false, kind: 'bike', top: 55, accel: 10, handling: 1.15, grip: 1, color: 0x3a3a3a, l: 2.1, w: .8, hgt: 1.6 },
        police: { name: 'Police cruiser', style: 'sedan', menu: false, top: 76, accel: 11, handling: 1.05, grip: 1.05, color: 0x111316, w: 1.9, l: 4.9, h: .6, ch: .52, cl: 2.5, cz: .3, ride: .26, wr: .35, axles: [-1.5, 1.5] },
        foot: { name: 'On foot', menu: false, kind: 'foot', top: 8, accel: 20, handling: 1, grip: 1, w: .6, l: .6, hgt: 1.75 }
    };
    for (const d of Object.values(VEH)) {
        if (!d.kind)
            d.kind = 'car';
        if (!d.hgt)
            d.hgt = d.ride + d.h + d.ch;
    }
    const MAPS = {
        coastal: { name: 'Coastal', ground: 0x7f9656, terrain: 'coast', sea: -6, road: { amp: .5, wl: 1, hill: 4, base: 13 }, props: [['palm', 30, { min: 14, max: 160 }], ['bush', 40, { min: 12 }], ['rock', 14, { min: 12 }]] },
        desert: { name: 'Desert', ground: 0xc89c63, terrain: 'desert', road: { amp: .35, wl: 1.5, hill: 4, base: 6 }, props: [['cactus', 26, { min: 13 }], ['rock', 26, { min: 12 }], ['dry', 30, { min: 12 }], ['mesa', 1.3, { min: 170 }]] },
        city: { name: 'City freeway', ground: 0x5a5d58, terrain: 'city', road: { amp: .4, wl: 1.2, hill: 1.6, base: 3 }, props: [['building', 44, { min: 19, max: 170 }], ['bush', 16, { min: 12, max: 45 }]] },
        snow: { name: 'Snowy pass', ground: 0xe8edf2, terrain: 'snow', road: { amp: .6, wl: .5, hill: 9, base: 30 }, props: [['pine', 95, { min: 13 }], ['rock', 22, { min: 12 }]] }
    };
    const TIMES = {
        morning: { name: 'Morning', el: 13, az: -60, sun: 0xffd3a3, sunI: 2.4, amb: .75, top: 0x79a9dc, hor: 0xf4cfa8, fog: 0xdccbb4, exp: 1, night: 0, lum: .9 },
        afternoon: { name: 'Afternoon', el: 58, az: 30, sun: 0xffffff, sunI: 2.9, amb: .95, top: 0x2f78c8, hor: 0xc3def3, fog: 0xc7dbea, exp: 1, night: 0, lum: 1 },
        evening: { name: 'Evening', el: 9, az: 85, sun: 0xff8a4a, sunI: 2, amb: .72, top: 0x2b3a6b, hor: 0xff9a5c, fog: 0x9a6d62, exp: 1.05, night: .55, lum: .5 },
        night: { name: 'Night', el: 38, az: -30, sun: 0x9fb6ff, sunI: .45, amb: .34, top: 0x020510, hor: 0x111b35, fog: 0x0b1120, exp: 1.45, night: 1, lum: .09 }
    };
    const WEATHER = {
        clear: { name: 'Clear', near: 80, far: 720, sunK: 1, ambK: 1, grip: 1, tint: null, mix: 0, dark: 0, wet: 0 },
        rain: { name: 'Rain', near: 15, far: 300, sunK: .35, ambK: .8, grip: .78, tint: 0x6b7380, mix: .65, dark: .35, wet: 1, precip: 'rain' },
        fog: { name: 'Fog', near: 4, far: 125, sunK: .45, ambK: 1.05, grip: .95, tint: 0xaab3ba, mix: .8, dark: .25, wet: .4 },
        snow: { name: 'Snow', near: 12, far: 260, sunK: .5, ambK: 1.1, grip: .62, tint: 0xd6dde6, mix: .6, dark: .2, wet: .2, precip: 'snow' }
    };
    const S = { mode: 'menu', veh: 'sedan', map: 'coastal', time: 'afternoon', weather: 'clear', ghosts: 3, name: 'Player 1', view: 'third', count: 0 };
    try {
        const s = JSON.parse(localStorage.getItem('hr-settings') || '{}');
        for (const k of ['veh', 'map', 'time', 'weather', 'ghosts', 'name', 'density', 'laps', 'vol'])
            if (s[k] !== undefined)
                S[k] = s[k];
    }
    catch (e) { }
    if (!VEH[S.veh] || VEH[S.veh].menu === false)
        S.veh = 'sedan';
    S.drive = S.veh;
    S.cash = 0;
    S.wanted = 0;
    S.gmode = 'highway';
    S.arena = 0;
    S.side = 'att';
    if (!S.density)
        S.density = 'normal';
    if (!MAPS[S.map])
        S.map = 'coastal';
    if (!TIMES[S.time])
        S.time = 'afternoon';
    if (!WEATHER[S.weather])
        S.weather = 'clear';
    if (typeof S.vol !== 'number' || !(S.vol >= 0 && S.vol <= 1))
        S.vol = 1;
    let best = 0;
    try {
        best = +localStorage.getItem('hr-best') || 0;
    }
    catch (e) { }
    const saveSettings = () => { try {
        localStorage.setItem('hr-settings', JSON.stringify({ veh: S.veh, map: S.map, time: S.time, weather: S.weather, ghosts: S.ghosts, name: S.name, density: S.density, laps: S.laps, vol: S.vol }));
    }
    catch (e) { } };
    /* ---------- shared materials ---------- */
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x0f141b, metalness: .6, roughness: .08, envMapIntensity: 1.3 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0xfff6dd, emissive: 0xfff2cc, emissiveIntensity: .4 });
    const tailMat = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1a1a, emissiveIntensity: .6 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: .7 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xc4cad2, metalness: .95, roughness: .22, envMapIntensity: 1.5 });
    // vehicle paint: a clearcoat (lacquered) finish on desktop for a realistic automotive sheen under the IBL, a cheaper tuned Standard material on mobile
    function paintMat(color, metalness, roughness, clear) { return coarse ? new THREE.MeshStandardMaterial({ color, metalness: Math.max(0, metalness - .05), roughness: roughness + .04, envMapIntensity: 1.1 }) : new THREE.MeshPhysicalMaterial({ color, metalness, roughness, clearcoat: clear, clearcoatRoughness: .09, envMapIntensity: 1.25 }); }
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: .9 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0x9aa1aa, metalness: .85, roughness: .3 });
    const glowW = new THREE.SpriteMaterial({ map: softTex, color: 0xfff1cc, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false, opacity: 0 });
    const glowR = new THREE.SpriteMaterial({ map: softTex, color: 0xff2a1a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false, opacity: 0 });
    // police beacon halos — additive, fog-disabled so they stay visible from far away day or night; opacity is flashed red/blue each frame in updatePolice
    const beaconR = new THREE.SpriteMaterial({ map: softTex, color: 0xff2525, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false, opacity: 0 });
    const beaconB = new THREE.SpriteMaterial({ map: softTex, color: 0x3a7bff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false, opacity: 0 });
    const wheelGeo = cyl(1, 1, 1, 18);
    wheelGeo.rotateZ(Math.PI / 2);
    function box(w, h, l, m, x = 0, y = 0, z = 0) { const g = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), m); g.position.set(x, y, z); g.castShadow = true; g.receiveShadow = true; return g; }
    const WG = {};
    function wheelGeos(r, w) {
        const k = r + '|' + w;
        if (WG[k])
            return WG[k];
        const tire = new THREE.CylinderGeometry(r, r, w, 22).rotateZ(Math.PI / 2), side = new THREE.TorusGeometry(r * .86, r * .14, 6, 22).rotateY(Math.PI / 2);
        const tg = mergeGeometries([tire.toNonIndexed(), side.clone().translate(w * .42, 0, 0).toNonIndexed(), side.clone().translate(-w * .42, 0, 0).toNonIndexed()]);
        const parts = [new THREE.CylinderGeometry(r * .62, r * .62, w * 1.03, 18).rotateZ(Math.PI / 2), new THREE.CylinderGeometry(r * .18, r * .18, w * 1.12, 10).rotateZ(Math.PI / 2)];
        for (let i = 0; i < 5; i++) {
            const sp = new THREE.BoxGeometry(w * 1.07, r * .12, r * .5).translate(0, 0, r * .28);
            sp.rotateX(i / 5 * Math.PI * 2);
            parts.push(sp);
        }
        const rg = mergeGeometries(parts.map(g => g.toNonIndexed()));
        for (const g of [tg, rg])
            g.userData.keep = true;
        return WG[k] = { tire: tg, rim: rg };
    }
    function wheel(r, w) { const g = new THREE.Group(), G = wheelGeos(r, w); const t = new THREE.Mesh(G.tire, tireMat); t.castShadow = true; const rim = new THREE.Mesh(G.rim, rimMat); g.add(t, rim); return g; }
    function limb(w, h, m, px, py) { const p = new THREE.Group(); p.position.set(px, py, 0); const b = box(w, h, w, m, 0, -h / 2, 0); p.add(b); return p; }
    function buildRider(color) {
        const g = new THREE.Group();
        const jm = new THREE.MeshStandardMaterial({ color, roughness: .6 });
        const pm = new THREE.MeshStandardMaterial({ color: 0x23262c, roughness: .8 });
        const hm = new THREE.MeshStandardMaterial({ color: 0xf1f1f1, metalness: .3, roughness: .3 });
        g.add(box(.38, .55, .24, jm, 0, .3, 0));
        const head = new THREE.Mesh(new THREE.SphereGeometry(.15, 12, 10), hm);
        head.position.y = .72;
        head.castShadow = true;
        g.add(head);
        const visor = box(.2, .07, .05, glassMat, 0, .73, -.13);
        g.add(visor);
        const arms = [limb(.1, .48, jm, -.25, .52), limb(.1, .48, jm, .25, .52)], legs = [limb(.13, .58, pm, -.1, .04), limb(.13, .58, pm, .1, .04)];
        g.add(...arms, ...legs);
        g.userData = { arms, legs };
        return g;
    }
    function finish(g) { g.traverse(o => { if (o.isMesh) {
        o.castShadow = true;
    } }); return g; }
    function addGlows(g, hw, hl, y) { for (const s of [-1, 1]) {
        const f = new THREE.Sprite(glowW);
        f.position.set(s * hw * .62, y, -hl - .25);
        f.scale.setScalar(1.7);
        g.add(f);
        const r = new THREE.Sprite(glowR);
        r.position.set(s * hw * .62, y + .05, hl + .2);
        r.scale.setScalar(1.1);
        g.add(r);
    } }
    const CARG = {};
    const revMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 1.6 });
    const plateMat = new THREE.MeshStandardMaterial({ color: 0xf3f1e6, roughness: .5 }), trimMat = new THREE.MeshStandardMaterial({ color: 0x0c0d0f, roughness: .35, metalness: .3 });
    function quad(a, b, c, d) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2)); g.computeVertexNormals(); return g; }
    function bx(w, h, l, x, y, z) { return new THREE.BoxGeometry(w, h, l).translate(x, y, z).toNonIndexed(); }
    function carGeo(key, d) {
        if (CARG[key])
            return CARG[key];
        const L = d.l, Wd = d.w, yb = d.ride, yt = d.ride + d.h, yr = yt + d.ch, zf = -L / 2, zr = L / 2, zc0 = d.cz - d.cl / 2, zc1 = d.cz + d.cl / 2, st = d.style || 'sedan';
        const wsF = Math.max(zf + .32, zc0 - d.ch * (st === 'van' ? .4 : st === 'suv' ? .8 : 1.15)), roofR = st === 'van' ? zr - .12 : zc1;
        const wsR = st === 'van' ? zr - .02 : (st === 'hatch' || st === 'suv') ? Math.min(zr - .08, zc1 + .24) : st === 'coupe' ? Math.min(zr - .3, zc1 + d.ch * 2.1) : Math.min(zr - .42, zc1 + d.ch * 1.3);
        const prof = [[zf + .2, yb], [zr - .2, yb], [zr, yb + .16], [zr, yt - .07], [zr - .08, yt], [wsR, yt + .01], [roofR, yr], [zc0, yr], [wsF, yt + .02], [zf + .14, yt - .05], [zf, yt - .2], [zf, yb + .16]];
        const bev = .045, body = new THREE.ExtrudeGeometry(new THREE.Shape(prof.map(p => new THREE.Vector2(p[0], p[1]))), { depth: Wd - 2 * bev, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelOffset: -bev, bevelSegments: 3, curveSegments: 2 });
        body.rotateY(-Math.PI / 2);
        body.translate(Wd / 2 - bev, 0, 0);
        const paint = [body.toNonIndexed()], glass = [], dark = [], chrome = [], head = [], tail = [], plate = [];
        // side windows
        const win = [[wsF + .14, yt + .06], [zc0 + .07, yr - .05], [roofR - .07, yr - .05], [wsR - .12, yt + .06]];
        const wl = new THREE.ShapeGeometry(new THREE.Shape(win.map(p => new THREE.Vector2(p[0], p[1]))));
        wl.rotateY(-Math.PI / 2);
        wl.translate(-(Wd / 2 + .008), 0, 0);
        glass.push(wl.toNonIndexed());
        const wr = new THREE.ShapeGeometry(new THREE.Shape(win.map(p => new THREE.Vector2(-p[0], p[1])).reverse()));
        wr.rotateY(Math.PI / 2);
        wr.translate(Wd / 2 + .008, 0, 0);
        glass.push(wr.toNonIndexed());
        // windshield and rear glass, nudged out along their face normals
        const slab = (z0, y0, z1, y1, front) => {
            const dz = z1 - z0, dy = y1 - y0, l = Math.hypot(dz, dy), nz = (front ? -dy : dy) / l * .012, ny = Math.abs(dz) / l * .012, ix = Wd * .43;
            return front ? quad([ix, y0 + ny, z0 + nz], [-ix, y0 + ny, z0 + nz], [-ix * .95, y1 + ny, z1 + nz], [ix * .95, y1 + ny, z1 + nz]) : quad([-ix, y0 + ny, z0 + nz], [ix, y0 + ny, z0 + nz], [ix * .95, y1 + ny, z1 + nz], [-ix * .95, y1 + ny, z1 + nz]);
        };
        glass.push(slab(wsF + .06, yt + .05, zc0 + .02, yr - .03, true).toNonIndexed());
        glass.push(slab(wsR - .05, yt + .05, roofR - .02, yr - .03, false).toNonIndexed());
        // pillars, seams, bumpers, skirts, wheel arches, mirrors
        dark.push(bx(Wd + .02, yr - yt - .08, .08, 0, (yt + yr) / 2, (zc0 + roofR) / 2));
        for (const s of [-1, 1]) {
            dark.push(bx(.012, d.h * .8, .012, s * (Wd / 2 + .004), yb + d.h * .45, zc0 + .05));
            dark.push(bx(.012, d.h * .8, .012, s * (Wd / 2 + .004), yb + d.h * .45, (zc0 + roofR) / 2));
            dark.push(bx(.04, .1, L * .62, s * (Wd / 2 + .005), yb + .06, 0));
            chrome.push(bx(.012, .03, (wsR - wsF) * .9, s * (Wd / 2 + .01), yt + .02, (wsF + wsR) / 2));
            for (const z of d.axles)
                dark.push(bx(.07, d.wr * 1.15, d.wr * 2.3, s * (Wd / 2 - .02), d.wr + .08, z));
            dark.push(bx(.07, .1, .2, s * (Wd / 2 + .08), yt + .08, wsF + .2));
            chrome.push(bx(.02, .025, .12, s * (Wd / 2 + .01), yb + d.h * .72, zc0 + .45));
            chrome.push(bx(.028, .03, .14, s * (Wd / 2 + .012), yt - .07, zc0 + .3)); // door handle
            chrome.push(bx(.1, .08, .14, s * Wd * .26, yb + .01, zr + .03)); // exhaust tip
            head.push(bx(Wd * .22, .1, .06, s * Wd * .32, yt - .15, zf + .025));
            tail.push(bx(Wd * .24, .09, .05, s * Wd * .31, yt - .1, zr - .005));
        }
        dark.push(bx(Wd * 1.005, .18, .16, 0, yb + .1, zf + .05));
        dark.push(bx(Wd * 1.005, .18, .16, 0, yb + .1, zr - .05));
        dark.push(bx(Wd * .42, d.h * .26, .05, 0, yt - .3, zf + .01));
        if (d.grille)
            chrome.push(bx(Wd * .46, d.h * .32, .04, 0, yt - .3, zf - .005));
        tail.push(bx(Wd * .4, .035, .045, 0, yt - .1, zr - .003));
        plate.push(bx(.46, .11, .02, 0, yb + .27, zf - .01));
        plate.push(bx(.46, .11, .02, 0, yb + .3, zr + .01));
        if (d.spoiler) {
            dark.push(bx(Wd * .9, .04, .3, 0, yt + .28, zr - .24));
            for (const s of [-1, 1])
                dark.push(bx(.05, .26, .08, s * Wd * .3, yt + .14, zr - .24));
        }
        if (st === 'suv' || st === 'van')
            for (const s of [-1, 1])
                dark.push(bx(.05, .05, (roofR - zc0) * .9, s * Wd * .38, yr + .04, (zc0 + roofR) / 2));
        const m = a => a.length ? mergeGeometries(a) : null;
        const out = { paint: m(paint), glass: m(glass), dark: m(dark), chrome: m(chrome), head: m(head), tail: m(tail), plate: m(plate) };
        for (const g of Object.values(out))
            if (g)
                g.userData.keep = true;
        return CARG[key] = out;
    }
    function buildCar(d, color) {
        const g = new THREE.Group(), shell = new THREE.Group();
        g.add(shell);
        const paint = paintMat(color, .55, .34, 1);
        const G = carGeo(d.name + d.l + d.w, d);
        for (const [k, mat] of [['paint', paint], ['glass', glassMat], ['dark', trimMat], ['chrome', chromeMat], ['head', headMat], ['tail', tailMat], ['plate', plateMat]])
            if (G[k]) {
                const me = new THREE.Mesh(G[k], mat);
                me.castShadow = k === 'paint';
                me.receiveShadow = k === 'paint';
                shell.add(me);
            }
        const wheels = [];
        for (const z of d.axles)
            for (const s of [-1, 1]) {
                const wh = wheel(d.wr, .26);
                wh.position.set(s * (d.w / 2 - .13), d.wr, z);
                g.add(wh);
                wheels.push(wh);
            }
        const rev = new THREE.Group();
        for (const sg of [-1, 1])
            rev.add(box(.16, .07, .03, revMat, sg * d.w * .17, d.ride + d.h - .1, d.l / 2 + .01));
        rev.visible = false;
        shell.add(rev);
        g.userData = { wheels, shell, paint, rev, hw: d.w / 2, hl: d.l / 2, hgt: d.hgt, wr: d.wr, lightY: d.ride + d.h - .15 };
        return g;
    }
    function buildTruck(color) {
        const g = new THREE.Group(), shell = new THREE.Group();
        g.add(shell);
        const paint = paintMat(color, .45, .4, .75);
        const trail = new THREE.MeshStandardMaterial({ color: 0xe9e9e6, roughness: .6 });
        shell.add(box(2.2, .4, 12.6, darkMat, 0, .75, 0));
        shell.add(box(2.45, 2.2, 2.7, paint, 0, 1.85, -5.1));
        shell.add(box(2.35, .85, .06, glassMat, 0, 2.45, -6.47));
        shell.add(box(2.46, .3, .5, chromeMat, 0, .95, -6.4));
        shell.add(box(1.6, .7, .06, chromeMat, 0, 1.5, -6.48));
        shell.add(box(2.5, 2.8, 9.6, trail, 0, 2.55, 1.7));
        for (const s of [-1, 1]) {
            shell.add(box(.4, .14, .05, headMat, s * .85, 1.2, -6.5));
            shell.add(box(.35, .14, .05, tailMat, s * .9, 1.35, 6.52));
            shell.add(cylMesh(.12, 1.6, chromeMat, s * 1.05, 3.3, -3.8));
        }
        for (let i = 0; i < 5; i++)
            shell.add(box(1.5, .06, .04, chromeMat, 0, 1.25 + i * .13, -6.5));
        shell.add(box(2.4, 1.1, .5, paint, 0, 2.4, -3.65));
        for (const s of [-1, 1]) {
            shell.add(box(.08, .5, .08, darkMat, s * 1.35, 2.4, -6.2));
            shell.add(box(.06, .4, .22, darkMat, s * 1.4, 2.65, -6.2));
            const tk = cylMesh(.32, 1.1, chromeMat, s * 1.12, .95, -4.4);
            tk.rotation.x = Math.PI / 2;
            shell.add(tk);
            shell.add(box(.04, .5, .35, darkMat, s * 1.06, .7, -3.1));
            shell.add(box(.04, .5, .35, darkMat, s * 1.06, .7, 6.3));
            shell.add(box(.02, .08, 9.4, new THREE.MeshStandardMaterial({ color: color, roughness: .5 }), s * 1.26, 1.6, 1.7));
            for (let z = -2.6; z < 6.4; z += 1.2)
                shell.add(box(.02, 2.7, .05, new THREE.MeshStandardMaterial({ color: 0xcfcfca }), s * 1.255, 2.55, z));
        }
        const wheels = [];
        for (const z of [-5.3, -3.7, 4.1, 5.5])
            for (const s of [-1, 1]) {
                const wh = wheel(.52, .38);
                wh.position.set(s * 1.02, .52, z);
                g.add(wh);
                wheels.push(wh);
            }
        g.userData = { wheels, shell, paint, hw: 1.25, hl: 6.5, hgt: 3.95, wr: .52, lightY: 1.2 };
        return finish(g);
    }
    function cylMesh(r, h, m, x, y, z) { const c = new THREE.Mesh(cyl(r, r, h, 8), m); c.position.set(x, y, z); return c; }
    function buildBike(color) {
        const g = new THREE.Group(), shell = new THREE.Group();
        g.add(shell);
        const paint = paintMat(color, .55, .3, 1);
        shell.add(box(.2, .3, 1.25, darkMat, 0, .6, 0));
        shell.add(box(.38, .24, .55, paint, 0, .86, -.15));
        shell.add(box(.44, .44, .34, paint, 0, .86, -.62));
        const ws = box(.36, .24, .04, glassMat, 0, 1.15, -.74);
        ws.rotation.x = -.5;
        shell.add(ws);
        shell.add(box(.28, .08, .55, darkMat, 0, .92, .32));
        shell.add(box(.26, .16, .42, paint, 0, .95, .72));
        shell.add(box(.16, .1, .04, headMat, 0, .84, -.8));
        shell.add(box(.14, .06, .04, tailMat, 0, .95, .94));
        shell.add(box(.08, .08, .5, chromeMat, .16, .45, .5));
        shell.add(box(.7, .04, .04, darkMat, 0, 1.08, -.55));
        for (const s of [-1, 1])
            shell.add(box(.04, .62, .04, chromeMat, s * .08, .72, -.68));
        const lamp = cylMesh(.09, .06, headMat, 0, .9, -.82);
        lamp.rotation.x = Math.PI / 2;
        shell.add(lamp);
        shell.add(box(.3, .22, .32, darkMat, 0, .52, -.05));
        const rider = buildRider(0x1d2a44);
        rider.position.set(0, .92, .18);
        rider.rotation.x = -.65;
        rider.userData.arms.forEach(a => a.rotation.x = 1.25);
        rider.userData.legs.forEach(l => { l.rotation.x = 1.45; l.rotation.z = 0; });
        shell.add(rider);
        const wheels = [wheel(.33, .14), wheel(.33, .16)];
        wheels[0].position.set(0, .33, -.74);
        wheels[1].position.set(0, .33, .74);
        g.add(...wheels);
        g.userData = { wheels, shell, paint, hw: .42, hl: 1.05, hgt: 1.6, wr: .33, rider, lightY: .84 };
        return finish(g);
    }
    function buildBus(color) {
        const g = new THREE.Group(), shell = new THREE.Group();
        g.add(shell);
        const paint = paintMat(color, .35, .46, .6);
        shell.add(box(2.5, 2.6, 11.8, paint, 0, 1.75, 0));
        shell.add(box(2.53, .85, 10.2, glassMat, 0, 2.3, .4));
        shell.add(box(2.3, 1.15, .06, glassMat, 0, 2.15, -5.92));
        shell.add(box(2.53, .28, 11.84, darkMat, 0, .58, 0));
        for (const s of [-1, 1]) {
            shell.add(box(.4, .16, .05, headMat, s * .85, 1.05, -5.93));
            shell.add(box(.3, .3, .05, tailMat, s * 1.0, 1.2, 5.93));
            for (let z = -4.6; z < 5.4; z += 1.25)
                shell.add(box(.05, .88, .1, paint, s * 1.265, 2.3, z));
            shell.add(box(.06, .06, .4, darkMat, s * 1.4, 2.6, -5.6));
            shell.add(box(.05, .4, .25, darkMat, s * 1.45, 2.3, -5.6));
        }
        shell.add(box(1.6, .3, .06, new THREE.MeshStandardMaterial({ color: 0x111, emissive: 0xff9a2a, emissiveIntensity: 1 }), 0, 2.95, -5.94));
        shell.add(box(.06, 2.0, .9, glassMat, 1.265, 1.6, -4.6));
        shell.add(box(2.52, .12, 11.84, chromeMat, 0, 1.18, 0));
        const wheels = [];
        for (const z of [-3.9, 3.6])
            for (const s of [-1, 1]) {
                const wh = wheel(.5, .32);
                wh.position.set(s * 1.06, .5, z);
                g.add(wh);
                wheels.push(wh);
            }
        g.userData = { wheels, shell, paint, hw: 1.25, hl: 5.9, hgt: 3.05, wr: .5, lightY: 1.05 };
        return finish(g);
    }
    function buildAuto() {
        const g = new THREE.Group(), shell = new THREE.Group();
        g.add(shell);
        const blk = paintMat(0x1b1b1d, .4, .5, .7), yel = paintMat(0xf2c014, .3, .45, .7);
        shell.add(box(1.3, .55, 2.2, blk, 0, .6, .15));
        shell.add(box(1.2, .95, .35, blk, 0, .95, -1));
        shell.add(box(1.05, .5, .05, glassMat, 0, 1.62, -1.02));
        shell.add(box(1.38, .1, 2.25, yel, 0, 1.9, .12));
        shell.add(box(1.38, .95, .08, yel, 0, 1.42, 1.2));
        for (const s of [-1, 1])
            shell.add(box(.06, 1, .06, darkMat, s * .64, 1.4, -1.05));
        shell.add(box(.22, .12, .05, headMat, 0, .98, -1.19));
        for (const s of [-1, 1])
            shell.add(box(.16, .1, .05, tailMat, s * .5, .8, 1.26));
        const wheels = [wheel(.25, .16), wheel(.25, .16), wheel(.25, .16)];
        wheels[0].position.set(0, .25, -.95);
        wheels[1].position.set(-.6, .25, .85);
        wheels[2].position.set(.6, .25, .85);
        g.add(...wheels);
        g.userData = { wheels, shell, hw: .69, hl: 1.25, hgt: 1.95, wr: .25, lightY: .98 };
        return finish(g);
    }
    const VAN = VEH.van;
    function buildTrafficVeh(type, color) {
        if (type === 'bus')
            return buildBus(pick([0xd23a2c, 0x2f6fb5, 0xe8e3d2, 0x2e7d4f]));
        if (type === 'auto')
            return buildAuto();
        if (type === 'moto') {
            const b = buildBike(color);
            b.userData.rider.traverse(o => { if (o.isMesh && o.material.color && o.material !== glassMat && o.position.y < .5 && o.position.y > .1)
                o.material = new THREE.MeshStandardMaterial({ color: pick([0x8a2b2b, 0x2b4a8a, 0x3a3a3a, 0x6a5a2b]), roughness: .6 }); });
            return b;
        }
        if (type === 'van')
            return buildCar(VAN, color);
        return buildVehicle(type, color);
    }
    function buildPolice() {
        const g = buildCar(VEH.police, 0x111316), u = g.userData;
        u.shell.add(box(VEH.police.w * 1.012, VEH.police.h * .55, 2.2, new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: .4 }), 0, VEH.police.ride + VEH.police.h * .55, .1));
        const red = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1a1a, emissiveIntensity: 0 }), blue = new THREE.MeshStandardMaterial({ color: 0x001055, emissive: 0x2a6bff, emissiveIntensity: 0 });
        const y = VEH.police.ride + VEH.police.h + VEH.police.ch + .13;
        u.shell.add(box(.55, .14, .3, red, -.32, y, .35), box(.55, .14, .3, blue, .32, y, .35));
        u.bar = [red, blue];
        const gr = new THREE.Sprite(beaconR), gb = new THREE.Sprite(beaconB);
        gr.position.set(-.32, y + .2, .35);
        gb.position.set(.32, y + .2, .35);
        gr.scale.setScalar(2.4);
        gb.scale.setScalar(2.4);
        u.shell.add(gr, gb);
        u.barGlow = [gr, gb];
        return g;
    }
    function buildPoliceBike() {
        const g = buildBike(0xf4f4f4), u = g.userData;
        const red = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1a1a, emissiveIntensity: 0 }), blue = new THREE.MeshStandardMaterial({ color: 0x001055, emissive: 0x2a6bff, emissiveIntensity: 0 });
        u.shell.add(box(.13, .11, .13, red, -.13, 1.22, .88), box(.13, .11, .13, blue, .13, 1.22, .88), box(.13, .11, .13, red, -.24, .86, -.82), box(.13, .11, .13, blue, .24, .86, -.82));
        u.shell.add(box(.46, .08, .36, new THREE.MeshStandardMaterial({ color: 0x1d3f8a, roughness: .4 }), 0, 1.05, -.62));
        u.rider.traverse(o => { if (o.isMesh && o.material.color && o.material.color.getHex() === 0x1d2a44)
            o.material = new THREE.MeshStandardMaterial({ color: 0x0e1730, roughness: .6 }); });
        const baton = box(.05, .05, .75, new THREE.MeshStandardMaterial({ color: 0x111111 }), 0, -.5, -.3);
        u.rider.userData.arms[1].add(baton);
        baton.visible = false;
        u.baton = baton;
        u.bar = [red, blue];
        const gr = new THREE.Sprite(beaconR), gb = new THREE.Sprite(beaconB);
        gr.position.set(-.13, 1.42, .0);
        gb.position.set(.13, 1.42, .0);
        gr.scale.setScalar(1.3);
        gb.scale.setScalar(1.3);
        u.shell.add(gr, gb);
        u.barGlow = [gr, gb];
        return g;
    }
    function buildVehicle(key, color) {
        const d = VEH[key];
        color = color ?? d.color;
        if (key === 'bus')
            return buildBus(color);
        if (key === 'auto')
            return buildAuto();
        if (key === 'police')
            return buildPolice();
        return d.kind === 'bike' ? buildBike(color) : d.kind === 'truck' ? buildTruck(color) : buildCar(d, color);
    }
    function ghostify(g) { const mats = []; g.userData.mats = mats; g.traverse(o => { if (o.isMesh) {
        o.material = o.material.clone();
        mats.push(o.material);
        o.material.transparent = true;
        o.material.opacity = .5;
        o.material.depthWrite = false;
        o.material.emissive = new THREE.Color(0x4a6cff);
        o.material.emissiveIntensity = .35;
        o.castShadow = false;
    } }); }
    function labelSprite(text, color = '#ffd23f') { const t = canvasTex(256, 64, (g) => { g.font = '700 30px Inter,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = 'rgba(8,10,14,.7)'; const w = Math.min(250, g.measureText(text).width + 28); g.beginPath(); g.roundRect(128 - w / 2, 8, w, 48, 12); g.fill(); g.fillStyle = color; g.fillText(text, 128, 33); }); const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false, transparent: true, fog: false })); s.scale.set(3.4, .85, 1); return s; }
    /* ---------- world: sky, lights ---------- */
    const skyMat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false,
        uniforms: { top: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, bot: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color() }, sunSharp: { value: 600 } },
        vertexShader: 'varying vec3 vP;void main(){vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: 'uniform vec3 top,hor,bot,sunCol,sunDir;uniform float sunSharp;varying vec3 vP;void main(){vec3 p=normalize(vP);float h=p.y;vec3 c=h>0.?mix(hor,top,pow(clamp(h,0.,1.),.5)):mix(hor,bot,clamp(-h*5.,0.,1.));float d=max(dot(p,sunDir),0.);c+=sunCol*(pow(d,sunSharp)*3.+pow(d,10.)*.22);gl_FragColor=vec4(c,1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(1900, 32, 16), skyMat);
    sky.renderOrder = -1;
    scene.add(sky);
    const starGeo = new THREE.BufferGeometry();
    {
        const a = new Float32Array(1500 * 3);
        for (let i = 0; i < 1500; i++) {
            const th = R(0, 6.283), ph = Math.acos(R(.02, 1));
            a[i * 3] = Math.sin(ph) * Math.cos(th) * 1700;
            a[i * 3 + 1] = Math.cos(ph) * 1700;
            a[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * 1700;
        }
        starGeo.setAttribute('position', new THREE.BufferAttribute(a, 3));
    }
    const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
    sky.add(stars);
    const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffffff, 2.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(coarse ? 1024 : 2048, coarse ? 1024 : 2048);
    Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 320 });
    sun.shadow.bias = -.0004;
    sun.shadow.normalBias = .03;
    scene.add(sun, sun.target);
    const sunDir = new THREE.Vector3();
    const flash = new THREE.PointLight(0xff8a3a, 0, 70, 1.6);
    scene.add(flash);
    /* ---------- road chunks, terrain tiles, scenery ---------- */
    const ROAD_LEN = 1300;
    function roadTexFor(n) {
        const half = n * 3.5 + 1, ppm = 512 / (half * 2);
        return canvasTex(512, 512, (g, w, h) => {
            g.fillStyle = '#c7c6c4';
            g.fillRect(0, 0, w, h);
            for (let i = 0; i < 14000; i++) {
                const v = Math.random() * 255 | 0;
                g.fillStyle = `rgba(${v},${v},${v},.07)`;
                g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
            }
            const X = m => (m + half) * ppm, E = n * 3.5;
            // worn tar patches and hairline cracks across the drivable surface, for a detailed, used look
            for (let i = 0; i < 7; i++) {
                const px = X(-E) + Math.random() * (X(E) - X(-E)), py = Math.random() * h;
                g.fillStyle = `rgba(70,68,67,${(.1 + Math.random() * .1).toFixed(2)})`;
                g.fillRect(px, py, 18 + Math.random() * 40, 22 + Math.random() * 60);
            }
            g.strokeStyle = 'rgba(45,43,43,.32)';
            g.lineWidth = 1;
            for (let i = 0; i < 20; i++) {
                let cx = X(-E) + Math.random() * (X(E) - X(-E)), cy = Math.random() * h;
                g.beginPath();
                g.moveTo(cx, cy);
                for (let s = 0; s < 4; s++) {
                    cx += (Math.random() - .5) * 26;
                    cy += (Math.random() - .5) * 26;
                    g.lineTo(cx, cy);
                }
                g.stroke();
            }
            g.fillStyle = 'rgba(0,0,0,.14)';
            for (let i = 0; i < n; i++)
                for (const sg of [-1, 1])
                    for (const o of [-.8, .8])
                        g.fillRect(X(sg * (1.75 + 3.5 * i) + o) - ppm * .3, 0, ppm * .6, h);
            g.fillStyle = '#a9a8a8';
            g.fillRect(0, 0, X(-E), h);
            g.fillRect(X(E), 0, w - X(E), h);
            g.fillStyle = '#e9e6dc';
            g.fillRect(X(-E) - 3, 0, 5, h);
            g.fillRect(X(E) - 2, 0, 5, h);
            g.fillStyle = '#f0b429';
            g.fillRect(X(-.22) - 2, 0, 4, h);
            g.fillRect(X(.22) - 2, 0, 4, h);
            g.fillStyle = '#e9e6dc';
            for (let i = 1; i < n; i++)
                for (const sg of [-1, 1])
                    g.fillRect(X(sg * 3.5 * i) - 2, 0, 4, h / 2);
        }, [1, ROAD_LEN / 12]);
    }
    const ROADTEX = { 2: roadTexFor(2), 3: roadTexFor(3) }, roadTex = ROADTEX[2];
    const roadMat = new THREE.MeshStandardMaterial({ map: roadTex, roughness: .92, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0xb9bec5, metalness: .8, roughness: .4, side: THREE.DoubleSide });
    const postGeo = new THREE.BoxGeometry(.14, .75, .14).translate(0, .37, 0);
    const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff2d8, emissive: 0xffd59a, emissiveIntensity: 0 });
    const poolTex = canvasTex(128, 128, (g) => { const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, 'rgba(255,255,255,.9)'); r.addColorStop(.5, 'rgba(255,255,255,.35)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); }, [1, 1], false);
    const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, color: 0xffc27a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    const lampParts = [[cyl(.12, .17, 9.4, 6).translate(0, 4.7, 0), darkMat], [new THREE.BoxGeometry(3.7, .12, .12).translate(-1.8, 9.3, 0), darkMat], [new THREE.BoxGeometry(1, .2, .42).translate(-3.45, 9.2, 0), lampMat]];
    const poolGeo = new THREE.PlaneGeometry(10, 15).rotateX(-Math.PI / 2);
    // a faked headlight beam cast on the road ahead of non-player vehicles at night (the player uses a real spotlight); opacity is driven by the time of day
    const vpoolMat = new THREE.MeshBasicMaterial({ map: poolTex, color: 0xffe3b0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    function addHeadPool(g, u) { const p = new THREE.Mesh(poolGeo, vpoolMat); p.position.set(0, .04, -u.hl - 5.5); p.scale.set(clamp(u.hw * 1.15, .42, 1.25), 1, 1); p.renderOrder = 1; g.add(p); }
    const facade = canvasTex(128, 256, (g, w, h) => {
        const bg = g.createLinearGradient(0, 0, 0, h);
        bg.addColorStop(0, '#9ba1a9');
        bg.addColorStop(1, '#767b83');
        g.fillStyle = bg;
        g.fillRect(0, 0, w, h);
        for (let y = 6; y < h; y += 16) {
            g.fillStyle = 'rgba(0,0,0,.13)';
            g.fillRect(0, y + 12, w, 2); // floor ledge / spandrel
            for (let x = 6; x < w; x += 16) {
                g.fillStyle = '#2b3440';
                g.fillRect(x - 1, y - 1, 12, 13); // window frame
                const r = Math.random();
                g.fillStyle = r < .5 ? '#39434f' : r < .82 ? '#5d6b7c' : '#8197ad';
                g.fillRect(x, y, 10, 11); // glass, varied tint
                g.fillStyle = 'rgba(255,255,255,.14)';
                g.fillRect(x, y, 10, 3);
                g.fillStyle = 'rgba(255,255,255,.08)';
                g.fillRect(x, y, 3, 11);
            }
        } // reflection
    }, [2, 4]);
    const litWin = canvasTex(128, 256, (g, w, h) => { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); for (let y = 6; y < h; y += 16)
        for (let x = 6; x < w; x += 16) {
            if (Math.random() < .55) {
                g.fillStyle = Math.random() < .68 ? '#fff0cf' : '#dcefff';
                g.fillRect(x - 1, y - 1, 12, 13);
            }
        } }, [2, 4]);
    const buildingMat = new THREE.MeshStandardMaterial({ map: facade, emissiveMap: litWin, emissive: 0xffffff, emissiveIntensity: 0, roughness: .75 });
    const terrMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true });
    const seaMat = new THREE.MeshStandardMaterial({ color: 0x1d5f86, roughness: .12, metalness: .3, transparent: true, opacity: .92 });
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2), seaMat);
    sea.visible = false;
    scene.add(sea);
    const PROPS = {
        palm: () => { const lm = mat(0x3f8a3a), out = [[cyl(.16, .27, 7, 7).translate(0, 3.5, 0), mat(0x8a6a4a)], [new THREE.IcosahedronGeometry(.45, 0).translate(0, 7, 0), mat(0x6b5236)]]; for (let i = 0; i < 7; i++) {
            const g = new THREE.BoxGeometry(.7, .08, 3.2).translate(0, 0, 1.6);
            g.rotateX(.42);
            g.rotateY(i / 7 * Math.PI * 2);
            g.translate(0, 7.05, 0);
            out.push([g, lm]);
        } return out; },
        bush: () => [[new THREE.IcosahedronGeometry(1.2, 0).translate(0, .8, 0), mat(0x4d7a35)]],
        rock: () => [[new THREE.DodecahedronGeometry(1.3, 0).translate(0, .5, 0), mat(0x8a8278)]],
        cactus: () => { const m = mat(0x4f7d3a); return [[cyl(.32, .38, 4.2, 8).translate(0, 2.1, 0), m], [cyl(.22, .22, 1.6, 8).translate(.8, 3, 0), m], [new THREE.BoxGeometry(.9, .32, .32).translate(.42, 2.25, 0), m]]; },
        dry: () => [[new THREE.IcosahedronGeometry(.8, 0).translate(0, .5, 0), mat(0x9a7b4a)]],
        mesa: () => [[cyl(.82, 1, 1, 9).translate(0, .5, 0), mat(0xa65a37)]],
        pine: () => [[cyl(.2, .3, 2, 6).translate(0, 1, 0), mat(0x5a4030)], [new THREE.ConeGeometry(2.4, 4.5, 8).translate(0, 3.8, 0), mat(0x2f5a3e)], [new THREE.ConeGeometry(1.7, 3.4, 8).translate(0, 5.9, 0), mat(0x34654a)], [new THREE.ConeGeometry(.85, 1.7, 8).translate(0, 7.6, 0), mat(0xf2f6fa)]],
        building: () => [[new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0), buildingMat]]
    };
    /* value noise */
    let WSEED = 1, WORLD_SEED = 0;
    function hash2(i, j) { let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(WSEED, 1274126177)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
    function vnoise(x, z) { const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz); const a = hash2(i, j), b = hash2(i + 1, j), c = hash2(i, j + 1), d = hash2(i + 1, j + 1); return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1; }
    function fbm(x, z, o = 4) { let s = 0, a = 1, f = 1, n = 0; for (let k = 0; k < o; k++) {
        s += vnoise(x * f + k * 17.3, z * f - k * 9.1) * a;
        n += a;
        a *= .5;
        f *= 2.03;
    } return s / n; }
    function natH(x, z) {
        switch (MAPS[S.map].terrain) {
            case 'coast': return 30 * fbm(x / 520, z / 520) + 3 + 4 * fbm(x / 90, z / 90, 2);
            case 'desert': return 14 * fbm(x / 700, z / 700) + 5 * Math.abs(Math.sin((x * .6 + z * .8) / 45 + 3 * fbm(x / 300, z / 300, 2))) + 4;
            case 'city': return 3 * fbm(x / 600, z / 600) + 2;
            default: {
                const r = 1 - Math.abs(fbm(x / 560, z / 560, 5));
                return 150 * r * r + 8 * fbm(x / 110, z / 110, 3) + 8;
            }
        }
    }
    const BLEND = 46, _tr = { h: 0, d: 0, ry: 0 };
    function terrainAt(x, z) {
        const ci = Math.floor(x / RCELL), cj = Math.floor(z / RCELL);
        let best = 1e12, by = 0;
        for (let a = -1; a <= 1; a++)
            for (let b = -1; b <= 1; b++) {
                const arr = RH.get(hk(ci + a, cj + b));
                if (!arr)
                    continue;
                for (let q = 0; q < arr.length; q++) {
                    const e = arr[q], dx = e.x - x, dz = e.z - z, d2 = dx * dx + dz * dz;
                    if (d2 < best) {
                        best = d2;
                        by = e.y;
                    }
                }
            }
        const d = Math.sqrt(best), d0 = RW.half + 3, t = sstep(d0, d0 + BLEND, d);
        let H = natH(x, z);
        // graded cut/fill slopes: near the road the land may rise or fall at most ~1:1.8, so cliffs never hang over the carriageway
        const lim = Math.max(.05, .55 * Math.max(0, d - d0)) + 600 * sstep(68, 85, d), dl = H - by;
        H = by + lim * Math.tanh(dl / lim);
        _tr.d = d;
        _tr.ry = by;
        _tr.h = (by - .4) * (1 - t) + H * t;
        return _tr;
    }
    const TC = {};
    for (const [k, v] of Object.entries({ sand: 0xd9c08f, grass: 0x7f9656, grass2: 0x6b8a48, rock: 0x8a8278, gravel: 0x8c8470, dsand: 0xc89c63, dsand2: 0xb8864f, drock: 0xa65a37, lot: 0x5e6157, lawn: 0x5d7a4a, snow: 0xeef2f6, snow2: 0xd8dee6, srock: 0x6e6a66 }))
        TC[k] = new THREE.Color(v);
    const _c = new THREE.Color();
    function terrColor(h, ny, d, x, z) {
        const M = MAPS[S.map], n = vnoise(x / 23, z / 23) * .5 + .5;
        switch (M.terrain) {
            case 'coast':
                if (h < M.sea + 1.6)
                    return _c.copy(TC.sand);
                if (d < 12)
                    return _c.copy(TC.gravel);
                if (ny < .78)
                    return _c.copy(TC.rock);
                return _c.copy(TC.grass).lerp(TC.grass2, n);
            case 'desert':
                if (ny < .8)
                    return _c.copy(TC.drock);
                return _c.copy(TC.dsand).lerp(TC.dsand2, n * .8);
            case 'city':
                if (d < 12)
                    return _c.copy(TC.gravel);
                return _c.copy(TC.lot).lerp(TC.lawn, n);
            default:
                if (ny < .7)
                    return _c.copy(TC.srock);
                return _c.copy(TC.snow).lerp(TC.snow2, n * (d < 20 ? 1 : .5));
        }
    }
    const TILE = 250, TRES = coarse ? 10.4 : 6.25, TR = coarse ? 2 : 3, CH = 200;
    const tiles = new Map(), chunks = new Map(), dirty = new Set();
    let env = null;
    function rebuildTile(k) { dirty.delete(k); const old = tiles.get(k); if (!old)
        return; const i = Math.floor(k / 100000) - 50000, j = k % 100000 - 50000; disposeObj(old); tiles.set(k, buildTile(i, j)); }
    function rebuildDirty(ti, tj, n) { while (n-- > 0 && dirty.size) {
        let k = null, bd = 1e9;
        for (const q of dirty) {
            const i = Math.floor(q / 100000) - 50000, j = q % 100000 - 50000, d = Math.max(Math.abs(i - ti), Math.abs(j - tj));
            if (d < bd) {
                bd = d;
                k = q;
            }
        }
        rebuildTile(k);
    } }
    function markDirty(x, z) { for (const ox of [-70, 0, 70])
        for (const oz of [-70, 0, 70]) {
            const k = hk(Math.floor((x + ox) / TILE), Math.floor((z + oz) / TILE));
            if (tiles.has(k))
                dirty.add(k);
        } }
    function disposeObj(o) { o.traverse(m => { if (m.isMesh || m.isInstancedMesh || m.isLineSegments) {
        if (!m.geometry.userData.keep)
            m.geometry.dispose();
        if (m.isInstancedMesh)
            m.dispose();
    } }); scene.remove(o); }
    function buildTile(i, j) {
        const seg = Math.round(TILE / TRES), n = seg + 1, st = TILE / seg, pos = new Float32Array(n * n * 3), dd = new Float32Array(n * n);
        for (let a = 0; a < n; a++)
            for (let b = 0; b < n; b++) {
                const x = i * TILE + b * st, z = j * TILE + a * st, r = terrainAt(x, z), k = a * n + b;
                pos[k * 3] = x;
                pos[k * 3 + 1] = r.h;
                pos[k * 3 + 2] = z;
                dd[k] = r.d;
            }
        const idx = [];
        for (let a = 0; a < seg; a++)
            for (let b = 0; b < seg; b++) {
                const k = a * n + b;
                idx.push(k, k + n, k + 1, k + 1, k + n, k + n + 1);
            }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        g.setIndex(idx);
        g.computeVertexNormals();
        const nr = g.attributes.normal.array, col = new Float32Array(n * n * 3);
        for (let k = 0; k < n * n; k++) {
            terrColor(pos[k * 3 + 1], nr[k * 3 + 1], dd[k], pos[k * 3], pos[k * 3 + 2]);
            col[k * 3] = _c.r;
            col[k * 3 + 1] = _c.g;
            col[k * 3 + 2] = _c.b;
        }
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        const grp = new THREE.Group(), mesh = new THREE.Mesh(g, terrMat);
        mesh.receiveShadow = true;
        grp.add(mesh);
        // scenery on this tile
        const M = MAPS[S.map], rs = hash2(i * 7 + 3, j * 13 + 5);
        let seedSave = seed;
        seed = (rs * 2147483647) | 0;
        for (const k of env.kinds) {
            let cnt = Math.floor(k.n + rng()), list = [];
            for (let t = 0; t < cnt * 3 && list.length < cnt; t++) {
                const x = i * TILE + rng() * TILE, z = j * TILE + rng() * TILE, r = terrainAt(x, z);
                if (r.d < k.rule.min || (k.rule.max && r.d > k.rule.max))
                    continue;
                if (M.sea !== undefined && r.h < M.sea + .8)
                    continue;
                let sx, sy, sz, y = r.h;
                if (k.name === 'building') {
                    sx = R(10, 24);
                    sy = R(12, 75);
                    sz = R(10, 24);
                    y -= 1;
                    if (r.d < sx * .75 + 12)
                        continue;
                }
                else if (k.name === 'mesa') {
                    sx = sz = R(30, 70);
                    sy = R(20, 55);
                    y -= 3;
                }
                else {
                    sx = sy = sz = R(.7, 1.4) * (k.name === 'rock' && M.terrain !== 'coast' ? R(1, 2.5) : 1);
                }
                list.push([x, y, z, sx, sy, sz, k.name === 'building' ? 0 : R(0, 6.283)]);
            }
            if (!list.length)
                continue;
            k.parts.forEach(([geo, m]) => {
                const im = new THREE.InstancedMesh(geo, m, list.length);
                im.castShadow = k.name !== 'building' && k.name !== 'mesa';
                im.receiveShadow = true;
                list.forEach((p, q) => { dummy.position.set(p[0], p[1], p[2]); dummy.rotation.set(0, p[6], 0); dummy.scale.set(p[3], p[4], p[5]); dummy.updateMatrix(); im.setMatrixAt(q, dummy.matrix); if (k.name === 'building')
                    im.setColorAt(q, _c.setHSL(.55 + rng() * .1, rng() * .15, .45 + rng() * .35)); });
                im.computeBoundingSphere();
                grp.add(im);
            });
        }
        seed = seedSave;
        scene.add(grp);
        return grp;
    }
    const stubMat = roadMat.clone();
    stubMat.polygonOffset = true;
    stubMat.polygonOffsetFactor = 2;
    stubMat.polygonOffsetUnits = 4;
    function railGap(side, s) { for (const J of JN)
        if (J.gaps.has(side > 0 ? 'R' : 'L') && s > J.s - 6 && s < J.s + J.sep + 6)
            return true; return false; }
    function roadMesh(pts, H, yo, railsFrom) {
        const g = new THREE.Group(), rp = [], ru = [], ri = [], lp = [];
        pts.forEach((q, k) => { const c = Math.cos(q.h), sn = Math.sin(q.h), lo = q.lo ?? -H, hi = q.hi ?? H; q.c = c; q.sn = sn; rp.push(q.x + c * lo, q.y + yo, q.z - sn * lo, q.x + c * hi, q.y + yo, q.z - sn * hi); ru.push((lo + H) / (2 * H), q.s / ROAD_LEN, (hi + H) / (2 * H), q.s / ROAD_LEN); if (k) {
            const a = (k - 1) * 2;
            ri.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        } });
        const rg = new THREE.BufferGeometry();
        rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
        rg.setAttribute('uv', new THREE.Float32BufferAttribute(ru, 2));
        rg.setIndex(ri);
        rg.computeVertexNormals();
        const rm = new THREE.Mesh(rg, roadMat);
        rm.receiveShadow = true;
        g.add(rm);
        for (const side of [-1, 1]) {
            const off = side * (H + .3);
            for (let k = 1; k < pts.length; k++) {
                const a = pts[k - 1], b = pts[k];
                if (railsFrom(side, (a.s + b.s) / 2))
                    continue;
                const ax = a.x + a.c * off, az = a.z - a.sn * off, bx = b.x + b.c * off, bz = b.z - b.sn * off;
                lp.push(ax, a.y + .42, az, bx, b.y + .42, bz, bx, b.y + .8, bz, ax, a.y + .42, az, bx, b.y + .8, bz, ax, a.y + .8, az);
            }
        }
        if (lp.length) {
            const lg = new THREE.BufferGeometry();
            lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
            lg.computeVertexNormals();
            g.add(new THREE.Mesh(lg, railMat));
        }
        return g;
    }
    function buildChunk(ci) {
        const s0 = ci * CH, n = CH / 2 + 1, H = RW.half, pts = [];
        for (let k = 0; k < n; k++) {
            const s = s0 + k * 2, p = pathPose(s);
            pts.push({ s, x: p.x, z: p.z, y: p.y, h: p.h });
        }
        const g = roadMesh(pts, H, .05, railGap);
        const tmp = new THREE.Vector3(), pp = [];
        for (let k = 0; k < CH / 4; k++)
            for (const q of [-1, 1]) {
                const s = s0 + k * 4;
                if (!railGap(q, s))
                    pp.push([q, s]);
            }
        if (pp.length) {
            const posts = new THREE.InstancedMesh(postGeo, darkMat, pp.length);
            pp.forEach(([q, s], i) => { toWorld(q * (H + .38), 0, -s, tmp); dummy.position.copy(tmp); dummy.rotation.set(0, pathPose(s).h, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); posts.setMatrixAt(i, dummy.matrix); });
            posts.computeBoundingSphere();
            g.add(posts);
        }
        const LG = 50, ll = [];
        for (let k = 0; k < CH / LG; k++) {
            const s = s0 + k * LG, side = (Math.round(s / LG) % 2) ? 1 : -1;
            if (!railGap(side, s))
                ll.push([side, s]);
        }
        if (ll.length) {
            const lm = lampParts.map(([geo, m]) => { const im = new THREE.InstancedMesh(geo, m, ll.length); im.castShadow = m !== lampMat; g.add(im); return im; }), pl = new THREE.InstancedMesh(poolGeo, poolMat, ll.length);
            pl.renderOrder = 1;
            g.add(pl);
            ll.forEach(([side, s], k) => { const h = pathPose(s).h; toWorld(side * (H + 1.3), 0, -s, tmp); dummy.position.copy(tmp); dummy.rotation.set(0, h + (side > 0 ? 0 : Math.PI), 0); dummy.scale.setScalar(1); dummy.updateMatrix(); lm.forEach(m => m.setMatrixAt(k, dummy.matrix)); toWorld(side * (H - 3.4), .08, -s, tmp); dummy.position.copy(tmp); dummy.rotation.set(0, h, 0); dummy.updateMatrix(); pl.setMatrixAt(k, dummy.matrix); });
            lm.forEach(m => m.computeBoundingSphere());
            pl.computeBoundingSphere();
        }
        townBuildings(g, s0);
        scene.add(g);
        return g;
    }
    /* ---------- junctions: side roads you can turn onto ---------- */
    function branchPts(J, side) {
        const ij = Math.round((J.s + PATH.S0) / 2);
        let x = PATH.px[ij], z = PATH.pz[ij], h = PATH.h[ij];
        const pts = [];
        for (let d = 0; d <= 600; d += 2) {
            const si = ij * 2 + d;
            pts.push({ x, z, y: roadYAt(si), h, s: J.s + d });
            h += (curvBase(si + 1) + J.k[side] * turnShape((d + 1) / J.len)) * 2;
            x -= Math.sin(h) * 2;
            z -= Math.cos(h) * 2;
        }
        return pts;
    }
    function mainNear(x, z, k0) { let bk = k0, bd = 1e12; for (let k = Math.max(0, k0 - 30); k < Math.min(PATH.n, k0 + 260); k++) {
        const d = (PATH.px[k] - x) ** 2 + (PATH.pz[k] - z) ** 2;
        if (d < bd) {
            bd = d;
            bk = k;
        }
    } return bk; }
    function clipStub(J, pts, side) {
        const H = RW.half, ij = Math.round((J.s + PATH.S0) / 2);
        let sep = null;
        for (const q of pts) {
            const k = mainNear(q.x, q.z, ij), hm = PATH.h[k], rc = Math.cos(hm), rs = -Math.sin(hm), sd = (q.x - PATH.px[k]) * rc + (q.z - PATH.pz[k]) * rs, ca = Math.max(.2, Math.cos(q.h) * rc - Math.sin(q.h) * rs);
            if (side > 0) {
                q.lo = clamp((H + .2 - sd) / ca, -H, H);
                q.hi = H;
            }
            else {
                q.hi = clamp((-H - .2 - sd) / ca, -H, H);
                q.lo = -H;
            }
            if (sep === null && Math.abs(sd) > 2 * H + 1.5)
                sep = q.s - J.s;
        }
        return sep === null ? 120 : sep;
    }
    function branchPts2(J, side, ch) { return branchPts(J, side); }
    function addStub(J, key, pts, side) { const sep = clipStub(J, pts, side); J.sep = Math.max(J.sep === 70 ? 0 : J.sep, sep); const drawn = pts.slice(0, 201), st = { pts, g: roadMesh(drawn, RW.half, .035, (sd, s) => s < J.s + sep) }; st.g.children[0].material = stubMat; scene.add(st.g); for (let q = 0; q < pts.length; q += 3) {
        rhPut({ x: pts[q].x, z: pts[q].z, y: pts[q].y, i: -1, tag: st });
        markDirty(pts[q].x, pts[q].z);
    } J.stubs[key] = st; }
    function dropStub(J, key) { const st = J.stubs[key]; if (!st)
        return; disposeObj(st.g); for (let q = 0; q < st.pts.length; q += 3) {
        rhDel(st.pts[q].x, st.pts[q].z, e => e.tag === st);
        markDirty(st.pts[q].x, st.pts[q].z);
    } delete J.stubs[key]; }
    function planJunctions(fs) {
        while (!JN.length || JN[JN.length - 1].s < fs + 1300) {
            const base = JN.length ? JN[JN.length - 1].s : Math.max(0, fs) + 150;
            const s = base + R(1250, 1900), Rr = R(70, 95), ang = R(.85, .95);
            JN.push({ s, sides: [], gaps: new Set(), ang, sep: 70, len: ang * Rr / TURN_AREA, k: { R: -1 / Rr, L: 1 / Rr }, decided: false, built: false, stubs: {}, sign: null });
        }
    }
    function junctionSign(J) {
        const g = new THREE.Group(), H = RW.half, mt = new THREE.MeshStandardMaterial({ color: 0x1d6b3a, roughness: .6 });
        mt.userData.own = true;
        for (const x of [-(H + 1.4), H + 1.4])
            g.add(box(.3, 7.2, .3, darkMat, x, 3.6, 0));
        g.add(box(2 * H + 3.2, 1.6, .25, mt, 0, 6.8, 0));
        const add = (t, x) => { const l = labelSprite(t, '#ffffff'); l.scale.set(5.4, 1.35, 1); l.position.set(x, 6.8, .4); g.add(l); };
        if (J.sides.includes('L'))
            add('←  EXIT', -(H - 3.2));
        add('↑  AHEAD', 0);
        if (J.sides.includes('R'))
            add('EXIT  →', H - 3.2);
        place(g, 0, 0, -(J.s - 230), 0, 0);
        scene.add(g);
        return g;
    }
    function buildJunction(J) {
        J.built = true;
        const n = PATH.net || 0;
        J.sides = n > .3 ? ['R'] : n < -.3 ? ['L'] : (r => r < .4 ? ['R'] : r < .7 ? ['L'] : ['L', 'R'])(rng());
        J.gaps = new Set(J.sides);
        J.sep = 70;
        for (const side of J.sides)
            addStub(J, side, branchPts(J, side), side === 'R' ? 1 : -1);
        J.sign = junctionSign(J);
        for (const [c, g] of chunks)
            if ((c + 1) * CH > J.s - 10 && c * CH < J.s + J.sep + 10) {
                disposeObj(g);
                chunks.delete(c);
            }
    }
    function dropJunction(J) { for (const k of Object.keys(J.stubs))
        dropStub(J, k); if (J.sign)
        disposeObj(J.sign); }
    function takeTurn(J, ch) {
        const ij = Math.round((J.s + PATH.S0) / 2), old = [];
        for (let k = ij; k < Math.min(PATH.n, ij + 200); k++)
            old.push({ x: PATH.px[k], z: PATH.pz[k], y: PATH.py[k], h: PATH.h[k], s: k * 2 - PATH.S0 });
        for (let k = ij + 1; k < PATH.n; k++)
            if (k % 3 === 0) {
                const x = PATH.px[k], z = PATH.pz[k];
                rhDel(x, z, e => e.tag === 0 && e.i === k);
                markDirty(x, z);
            }
        PATH.px.length = PATH.pz.length = PATH.py.length = PATH.h.length = ij + 1;
        PATH.n = ij + 1;
        PATH.turns.push({ si0: ij * 2, len: J.len, k: J.k[ch] });
        PATH.net = (PATH.net || 0) + (ch === 'L' ? J.ang : -J.ang);
        extendPath(ij * 2 + 1900);
        dropStub(J, ch);
        for (const k of Object.keys(J.stubs))
            dropStub(J, k);
        J.sep = 70;
        addStub(J, 'S', old, ch === 'R' ? -1 : 1);
        for (const side of J.sides)
            if (side !== ch)
                addStub(J, side, branchPts2(J, side, ch), side === 'R' ? 1 : -1);
        J.gaps = new Set([...J.sides.filter(x => x !== ch), ch === 'R' ? 'L' : 'R']);
        {
            const need = new Set();
            for (let k = ij; k < Math.min(PATH.n, ij + 250); k += 5)
                for (const ox of [-60, 0, 60])
                    for (const oz of [-60, 0, 60]) {
                        const q = hk(Math.floor((PATH.px[k] + ox) / TILE), Math.floor((PATH.pz[k] + oz) / TILE));
                        if (dirty.has(q))
                            need.add(q);
                    }
            for (const q of need)
                rebuildTile(q);
        }
        for (const [c, g] of chunks)
            if ((c + 1) * CH > J.s - 8) {
                disposeObj(g);
                chunks.delete(c);
            }
        if (ROAM.on)
            roamCut(RACE.z0 + J.s);
        for (const t of traffic) {
            const a = -t.z - J.s;
            if (a > 55 || (a > 0 && Math.sign(t.x) !== (ch === 'R' ? 1 : -1) && a > 25))
                spawnT(t, P.z - 760, P.z - 430, LANES);
        }
        let lost = 0;
        for (let i = police.length - 1; i >= 0; i--) {
            const c = police[i];
            if (c.z > P.z && rng() < .6) {
                scene.remove(c.obj);
                police.splice(i, 1);
                lost++;
            }
        }
        pop(ch === 'R' ? 'Turned right' : 'Turned left');
        if (lost) {
            pop(lost > 1 ? `${lost} cops missed the turn!` : 'A cop missed the turn!');
            radioSay('lost', true);
            S.evadeT = (S.evadeT || 0) + 4;
        }
    }
    function updateJunctions(fs) {
        if (RACE.on)
            return;
        planJunctions(fs);
        for (let i = JN.length - 1; i >= 0; i--) {
            const J = JN[i];
            if (!J.built && fs > J.s - 950)
                buildJunction(J);
            if (!J.decided && S.mode === 'play' && !P.crashed && fs >= J.s) {
                J.decided = true;
                const H = RW.half;
                let ch = 'S';
                if (S.drive !== 'foot') {
                    if (J.sides.includes('R') && P.x > H - 4.3)
                        ch = 'R';
                    else if (J.sides.includes('L') && P.x < -(H - 4.3))
                        ch = 'L';
                }
                if (ch !== 'S')
                    takeTurn(J, ch);
            }
            if (fs > J.s + 700) {
                dropJunction(J);
                JN.splice(i, 1);
            }
        }
    }
    for (const g of [postGeo, poolGeo, ...lampParts.map(p => p[0])])
        g.userData.keep = true;
    function buildEnv(key) {
        for (const t of tiles.values())
            disposeObj(t);
        tiles.clear();
        for (const c of chunks.values())
            disposeObj(c);
        chunks.clear();
        dirty.clear();
        if (env)
            for (const k of env.kinds)
                for (const [g, m] of k.parts) {
                    g.dispose();
                    if (m.userData.own)
                        m.dispose();
                }
        const M = MAPS[key];
        WSEED = WORLD_SEED ? (WORLD_SEED % 999983) | 0 : (Math.random() * 1e6) | 0;
        if (WORLD_SEED)
            seed = WORLD_SEED | 0;
        for (const J of JN)
            dropJunction(J);
        JN.length = 0;
        setRoadLanes(lanesFor(S.veh));
        resetPath(M.road);
        env = { kinds: M.props.map(([name, n, rule]) => { const parts = PROPS[name](); parts.forEach(p => p[0].userData.keep = true); return { name, n, rule, parts }; }) };
        sea.visible = M.sea !== undefined;
        if (sea.visible)
            sea.position.y = M.sea;
        extendPath(PATH.S0 + 2200);
        P.z = 0;
        focusZ = 0;
        updateWorld(true);
        if (P.obj) {
            resetPlayer();
            initTraffic();
        }
    }
    function updateWorld(all) {
        if (!env)
            return;
        const fs = -focusZ;
        extendPath(fs + PATH.S0 + 1700);
        const c0 = Math.floor((fs - 260) / CH), c1 = Math.floor((fs + 1000) / CH);
        for (let c = c0; c <= c1; c++)
            if (!chunks.has(c))
                chunks.set(c, buildChunk(c));
        for (const [c, g] of chunks)
            if (c < c0 - 1 || c > c1 + 1) {
                disposeObj(g);
                chunks.delete(c);
            }
        const cp = all ? toWorld(0, 0, focusZ, new THREE.Vector3()) : camera.position, ti = Math.floor(cp.x / TILE), tj = Math.floor(cp.z / TILE);
        let built = 0;
        if (!all)
            rebuildDirty(ti, tj, dirty.size > 6 ? 2 : 1);
        for (let r = 0; r <= TR && (all || built < 1); r++)
            for (let a = -r; a <= r && (all || built < 1); a++)
                for (let b = -r; b <= r && (all || built < 1); b++) {
                    if (Math.max(Math.abs(a), Math.abs(b)) !== r)
                        continue;
                    const k = hk(ti + a, tj + b);
                    if (!tiles.has(k)) {
                        tiles.set(k, buildTile(ti + a, tj + b));
                        built++;
                    }
                }
        if (all)
            rebuildDirty(ti, tj, 1e9);
        for (const [k, t] of tiles) {
            const i = Math.floor(k / 100000) - 50000, j = k % 100000 - 50000;
            if (Math.abs(i - ti) > TR + 1 || Math.abs(j - tj) > TR + 1) {
                disposeObj(t);
                tiles.delete(k);
                dirty.delete(k);
            }
        }
        if (sea.visible) {
            sea.position.x = camera.position.x;
            sea.position.z = camera.position.z;
        }
    }
    /* ---------- precipitation ---------- */
    const PN = coarse ? 1200 : 2200;
    const rainPos = new Float32Array(PN * 6), snowPos = new Float32Array(PN * 3), pp = new Float32Array(PN * 3);
    for (let i = 0; i < PN; i++) {
        pp[i * 3] = R(-28, 28);
        pp[i * 3 + 1] = R(-2, 24);
        pp[i * 3 + 2] = R(-70, 12);
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
    const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0xb4c2d2, transparent: true, opacity: .5 }));
    rain.frustumCulled = false;
    scene.add(rain);
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
    const snow = new THREE.Points(snowGeo, new THREE.PointsMaterial({ color: 0xffffff, size: .2, map: softTex, transparent: true, depthWrite: false }));
    snow.frustumCulled = false;
    scene.add(snow);
    function updatePrecip(dt) {
        const w = WEATHER[S.weather].precip;
        rain.visible = w === 'rain';
        snow.visible = w === 'snow';
        if (!w)
            return;
        const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z, sp = S.mode === 'play' && !P.crashed ? P.speed : 0;
        for (let i = 0; i < PN; i++) {
            const j = i * 3;
            if (w === 'rain') {
                pp[j + 1] -= 26 * dt;
            }
            else {
                pp[j + 1] -= 2.4 * dt;
                pp[j] += Math.sin(clockT * .9 + i) * .6 * dt;
            }
            pp[j + 2] += sp * dt;
            if (pp[j + 1] < -3)
                pp[j + 1] += 27;
            if (pp[j + 2] > 14)
                pp[j + 2] -= 84;
            if (pp[j + 2] < -70)
                pp[j + 2] += 84;
            if (pp[j] > 28)
                pp[j] -= 56;
            if (pp[j] < -28)
                pp[j] += 56;
            const x = cx + pp[j], y = cy + pp[j + 1], z = cz + pp[j + 2];
            if (w === 'rain') {
                const k = i * 6;
                rainPos[k] = x;
                rainPos[k + 1] = y;
                rainPos[k + 2] = z;
                rainPos[k + 3] = x;
                rainPos[k + 4] = y + .75;
                rainPos[k + 5] = z - sp * .014;
            }
            else {
                snowPos[j] = x;
                snowPos[j + 1] = y;
                snowPos[j + 2] = z;
            }
        }
        if (w === 'rain')
            rainGeo.attributes.position.needsUpdate = true;
        else
            snowGeo.attributes.position.needsUpdate = true;
    }
    /* ---------- particles ---------- */
    class Pool {
        constructor(n, add) { this.items = []; this.i = 0; for (let k = 0; k < n; k++) {
            const m = new THREE.SpriteMaterial({ map: softTex, transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, fog: !add });
            const s = new THREE.Sprite(m);
            s.visible = false;
            scene.add(s);
            this.items.push({ s, life: 0, max: 1, v: new THREE.Vector3(), g: 0, drag: 0, s0: 1, s1: 1, a: 1, c0: new THREE.Color(), c1: new THREE.Color() });
        } }
        spawn(x, y, z, vx, vy, vz, o) { const it = this.items[this.i++ % this.items.length]; toWorld(x, y, z, it.s.position); it.v.y = vy; velToWorld(vx, vz, z, it.v); it.life = it.max = o.life; it.g = o.g ?? 0; it.drag = o.drag ?? 1; it.s0 = o.s0; it.s1 = o.s1; it.a = o.a ?? 1; it.c0.set(o.c0); it.c1.set(o.c1 ?? o.c0); it.s.visible = true; }
        update(dt) { for (const it of this.items) {
            if (it.life <= 0)
                continue;
            it.life -= dt;
            if (it.life <= 0) {
                it.s.visible = false;
                continue;
            }
            const t = 1 - it.life / it.max;
            it.v.y -= it.g * dt;
            it.v.multiplyScalar(Math.exp(-it.drag * dt));
            it.s.position.addScaledVector(it.v, dt);
            it.s.scale.setScalar(it.s0 + (it.s1 - it.s0) * t);
            it.s.material.opacity = it.a * (1 - t);
            it.s.material.color.copy(it.c0).lerp(it.c1, t);
        } }
    }
    const fire = new Pool(coarse ? 110 : 170, true), smoke = new Pool(coarse ? 90 : 140, false);
    function explode(x, y, z, big = 1) {
        for (let i = 0; i < 40 * big; i++) {
            const a = R(0, 6.283), u = R(-.2, 1), sp = R(4, 14) * big;
            fire.spawn(x, y, z, Math.cos(a) * sp * .7, u * sp + 2, Math.sin(a) * sp * .7, { life: R(.35, .8), s0: R(1, 2) * big, s1: R(2.5, 4.5) * big, c0: 0xfff1a0, c1: 0xff3a10, drag: 2.2, g: -1 });
        }
        for (let i = 0; i < 26 * big; i++)
            smoke.spawn(x + R(-1, 1), y + R(0, 1), z + R(-1, 1), R(-2, 2), R(2, 6), R(-2, 2), { life: R(1.4, 2.8), s0: 2, s1: R(6, 9) * big, c0: 0x3b3631, c1: 0x8a8580, a: .6, drag: .6, g: -.4 });
        for (let i = 0; i < 24 * big; i++)
            fire.spawn(x, y + .5, z, R(-18, 18), R(3, 14), R(-18, 18), { life: R(.3, .7), s0: .25, s1: .1, c0: 0xffffff, c1: 0xffa040, g: 20, drag: .4 });
        toWorld(x, y + 2, z, flash.position);
        flash.intensity = 1600 * big;
    }
    function sparks(x, y, z, n) { for (let i = 0; i < n; i++)
        fire.spawn(x, y, z, R(-3, 3), R(1, 5), R(2, 9), { life: R(.15, .4), s0: .22, s1: .05, c0: 0xffffff, c1: 0xffb040, g: 14, drag: .5 }); }
    /* ---------- audio ---------- */
    let AUD = { ctx: null, on: true };
    function noiseBuf(C, sec) { const b = C.createBuffer(1, C.sampleRate * sec, C.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++)
        d[i] = Math.random() * 2 - 1; return b; }
    function audioInit() {
        if (AUD.ctx) {
            AUD.ctx.resume().catch(() => { });
            return;
        }
        try {
            const C = new (window.AudioContext || window.webkitAudioContext)();
            const master = C.createGain();
            master.gain.value = AUD.on ? .55 * S.vol : 0;
            master.connect(C.destination);
            const lp = C.createBiquadFilter();
            lp.type = 'lowpass';
            lp.frequency.value = 800;
            lp.Q.value = 3;
            const eg = C.createGain();
            eg.gain.value = 0;
            lp.connect(eg);
            eg.connect(master);
            const o1 = C.createOscillator();
            o1.type = 'sawtooth';
            const o2 = C.createOscillator();
            o2.type = 'square';
            const g2 = C.createGain();
            g2.gain.value = .4;
            o1.connect(lp);
            o2.connect(g2);
            g2.connect(lp);
            o1.start();
            o2.start();
            const nb = noiseBuf(C, 2), ns = C.createBufferSource();
            ns.buffer = nb;
            ns.loop = true;
            const bp = C.createBiquadFilter();
            bp.type = 'bandpass';
            bp.frequency.value = 700;
            bp.Q.value = .6;
            const ng = C.createGain();
            ng.gain.value = 0;
            ns.connect(bp);
            bp.connect(ng);
            ng.connect(master);
            ns.start();
            // a pool of positioned engine voices, re-assigned each frame to the nearest other vehicles (traffic, police, AI riders, online peers) for proximity engine ambience
            const engines = [];
            for (let i = 0; i < 10; i++) {
                const e1 = C.createOscillator();
                e1.type = 'sawtooth';
                e1.detune.value = R(-14, 14);
                const e2 = C.createOscillator();
                e2.type = 'square';
                e2.detune.value = R(-10, 10);
                const sub = C.createGain();
                sub.gain.value = .45;
                const lpf = C.createBiquadFilter();
                lpf.type = 'lowpass';
                lpf.frequency.value = 600;
                lpf.Q.value = 1.1;
                const vg = C.createGain();
                vg.gain.value = 0;
                const pan = C.createStereoPanner ? C.createStereoPanner() : C.createGain();
                e1.connect(lpf);
                e2.connect(sub);
                sub.connect(lpf);
                lpf.connect(vg);
                vg.connect(pan);
                pan.connect(master);
                e1.start();
                e2.start();
                engines.push({ o1: e1, o2: e2, lpf, vg, pan });
            }
            // a pool of siren voices, re-assigned each frame to the nearest active police cars (chasing YOU or chasing other riders) so every nearby cop wails with its own proximity-positioned siren; all share one reverb send
            const srev = C.createConvolver(), slen = Math.floor(C.sampleRate * 1.4), sir = C.createBuffer(2, slen, C.sampleRate);
            for (let ch = 0; ch < 2; ch++) {
                const dd = sir.getChannelData(ch);
                for (let n = 0; n < slen; n++)
                    dd[n] = (Math.random() * 2 - 1) * Math.exp(-n / C.sampleRate * 3);
            }
            srev.buffer = sir;
            const swet = C.createGain();
            swet.gain.value = .18;
            srev.connect(swet);
            swet.connect(master);
            const sirens = [];
            for (let i = 0; i < 5; i++) {
                const o = C.createOscillator();
                o.type = 'square';
                o.frequency.value = 900;
                const l = C.createOscillator();
                l.frequency.value = 1.55 + i * .03;
                const lg = C.createGain();
                lg.gain.value = 280;
                l.connect(lg);
                lg.connect(o.frequency);
                const f = C.createBiquadFilter();
                f.type = 'lowpass';
                f.frequency.value = 2200;
                const g = C.createGain();
                g.gain.value = 0;
                const pan = C.createStereoPanner ? C.createStereoPanner() : C.createGain();
                o.connect(f);
                f.connect(g);
                g.connect(pan);
                pan.connect(master);
                g.connect(srev);
                o.start();
                l.start();
                sirens.push({ o, l, f, g, pan });
            }
            AUD = { ...AUD, ctx: C, master, lp, eg, o1, o2, ng, nb, engines, sirens };
            loadVO();
        }
        catch (e) { }
    }
    /* ---------- police radio voice lines ---------- */
    // clip numbers are the order of the lines in the recording (1-5); edit VO_MAP to change which line plays when
    const VO_N = 5, VO_IDS = [1, 3, 4, 5], VO_MAP = { start: [1], close: [3], up: [3], lost: [4], escaped: [5], busted: [5], hitrun: [1], chatter: [1, 3, 4, 5] };
    const VO = { buf: [], busy: 0, last: 0, prevW: 0, closeT: 0, chatT: 12, quiet: 0 };
    const VO_BIKE_IDS = [2, 3];
    VO.bike = [];
    VO.sp = {};
    // sounds played when someone is thrown off a bike / out of a vehicle — add or swap files here
    const FALL_SFX = [];
    VO.fall = [];
    VO.fallN = 0;
    VO.fallT = 0;
    // biker voice lines when a bike runs into someone on foot (a pedestrian, or you being run over) — add or swap files here
    const NPC_VO = ['vo/biker-hit-npc.wav', 'vo/biker-hit-npc2.wav', 'vo/biker-hit-npc3.wav'];
    VO.hitnpc = [];
    VO.npcN = 0;
    VO.npcT = 0;
    VO.lastNpc = -1;
    const HITME_VO = ['vo/player-hit1.wav', 'vo/player-hit2.wav', 'vo/player-hit3.wav', 'vo/player-hit4.wav'];
    VO.hitme = [];
    VO.hitmeN = 0;
    VO.hitmeT = 0;
    VO.lastHitme = -1;
    // pitch every non-police voice up so it sounds light / helium: fall screams, biker-hits-pedestrian taunts, the player's own hurt cries, and the player's bribe-offer line (police megaphone lines are untouched). Higher = squeakier
    const HELIUM = 1.5;
    // bribe-the-officer scene: a short "slipping cash" beat (no spoken offer line), then one of the cop's accept / deny lines, rotated so the same one does not play twice in a row
    const ACCEPT_VO = ['vo/accept1.mp3', 'vo/accept2.mp3', 'vo/accept3.mp3', 'vo/accept4.mp3', 'vo/accept5.mp3', 'vo/accept6.mp3', 'vo/accept7.mp3', 'vo/accept8.mp3', 'vo/accept9.mp3', 'vo/accept10.mp3'];
    VO.accept = [];
    VO.lastAccept = -1;
    const DENY_VO = ['vo/deny1.mp3', 'vo/deny2.mp3', 'vo/deny3.mp3', 'vo/deny4.mp3', 'vo/deny5.mp3', 'vo/deny6.mp3', 'vo/deny7.mp3', 'vo/deny8.mp3'];
    VO.deny = [];
    VO.lastDeny = -1;
    async function loadVO() {
        if (VO.loading)
            return;
        VO.loading = true;
        const C = AUD.ctx;
        const get = async (u) => { try {
            const r = await fetch(u);
            if (r.ok)
                return await C.decodeAudioData(await r.arrayBuffer());
        }
        catch (e) { } return null; };
        await Promise.all([...VO_IDS.map(async (i) => { VO.buf[i] = await get(`vo/line${i}.mp3`); }), ...VO_BIKE_IDS.map(async (i) => { VO.bike[i] = await get(`vo/bike${i}.mp3`); }), ...['cooked2', 'arrest', 'arrest2'].map(async (k) => { VO.sp[k] = await get(`vo/${k}.mp3`); }), get('vo/arrest3.m4a').then(b => { VO.sp.arrest3 = b; }), get('vo/cop-wrecked.mp3').then(b => { VO.sp.wreck = b; }), get('vo/cop-wrecked2.mp3').then(b => { VO.sp.wreck2 = b; }), ...ACCEPT_VO.map(async (u, i) => { VO.accept[i] = await get(u); }), ...DENY_VO.map(async (u, i) => { VO.deny[i] = await get(u); }), ...FALL_SFX.map(async (u, i) => { VO.fall[i] = await get(u); }), ...NPC_VO.map(async (u, i) => { VO.hitnpc[i] = await get(u); }), ...HITME_VO.map(async (u, i) => { VO.hitme[i] = await get(u); })]);
    }
    VO.screams = [];
    function screamLevels(sc, now) {
        const p = sc.pos(), d = Math.hypot(p.x - P.x, p.z - P.z), t = AUD.ctx.currentTime, k = now ? .005 : .08;
        sc.g.gain.setTargetAtTime(1.1 / (1 + Math.pow(d / 22, 1.5)), t, k);
        sc.f.frequency.setTargetAtTime(Math.max(600, 7000 * Math.exp(-d / 140)), t, k);
        if (sc.pn.pan)
            sc.pn.pan.setTargetAtTime(clamp((p.x - P.x) / 20, -1, 1) * .8, t, k);
    }
    function updateScreams() { if (!AUD.ctx)
        return; for (const sc of VO.screams)
        screamLevels(sc, false); }
    function screamAt(x, z, me, pos) {
        const C = AUD.ctx;
        if (!C || !AUD.on || S.mode !== 'play')
            return;
        const bufs = VO.fall.filter(Boolean);
        if (!bufs.length)
            return;
        const t = C.currentTime;
        const d = me ? 0 : Math.hypot(x - P.x, z - P.z);
        if (d > 260 || VO.fallN >= 2 || (!me && t < VO.fallT))
            return;
        VO.fallT = t + .5;
        VO.fallN++;
        let bi = Math.floor(rng() * bufs.length);
        if (bufs.length > 1 && bi === VO.lastFall)
            bi = (bi + 1) % bufs.length;
        VO.lastFall = bi;
        const s = C.createBufferSource();
        s.buffer = bufs[bi];
        s.playbackRate.value = R(.96, 1.05) * HELIUM;
        const g = C.createGain(), f = C.createBiquadFilter(), pn = C.createStereoPanner ? C.createStereoPanner() : C.createGain();
        f.type = 'lowpass';
        const sc = { g, f, pn, pos: pos || (() => ({ x, z })) };
        screamLevels(sc, true);
        VO.screams.push(sc);
        s.connect(f);
        f.connect(g);
        g.connect(pn);
        pn.connect(AUD.master);
        s.start(t + .02);
        s.onended = () => { VO.fallN = Math.max(0, VO.fallN - 1); VO.screams = VO.screams.filter(o => o !== sc); };
    }
    // biker shout when a bike hits someone on foot. me=true: it happened to the player (full volume); otherwise it plays proximity-wise, louder and more centred the closer the hit is, and is skipped when far away.
    function bikerHitVO(x, z, me, pos) {
        const C = AUD.ctx;
        if (!C || !AUD.on || S.mode !== 'play')
            return;
        const bufs = VO.hitnpc.filter(Boolean);
        if (!bufs.length)
            return;
        const t = C.currentTime;
        const d = me ? 0 : Math.hypot(x - P.x, z - P.z);
        if (d > 200 || VO.npcN >= 2 || (!me && t < VO.npcT))
            return;
        VO.npcT = t + .6;
        VO.npcN++;
        let bi = Math.floor(rng() * bufs.length);
        if (bufs.length > 1 && bi === VO.lastNpc)
            bi = (bi + 1) % bufs.length;
        VO.lastNpc = bi;
        const s = C.createBufferSource();
        s.buffer = bufs[bi];
        s.playbackRate.value = R(.97, 1.04) * HELIUM;
        const g = C.createGain(), f = C.createBiquadFilter(), pn = C.createStereoPanner ? C.createStereoPanner() : C.createGain();
        f.type = 'lowpass';
        const sc = { g, f, pn, pos: pos || (() => ({ x, z })) };
        screamLevels(sc, true);
        VO.screams.push(sc);
        s.connect(f);
        f.connect(g);
        g.connect(pn);
        pn.connect(AUD.master);
        s.start(t + .02);
        s.onended = () => { VO.npcN = Math.max(0, VO.npcN - 1); VO.screams = VO.screams.filter(o => o !== sc); };
    }
    // the player's own voice when they get run over while getting back on their bike (fall-recovery: getting up / running back / lifting) — first-person, full volume, own cooldown, avoids repeating the last line
    // no argument = the player's own voice (first-person, full volume); pass {x,z} to voice a rival AI rider who was hit, heard from that spot (proximity-attenuated). Shared cooldown/cap avoid overlap.
    function playerHitVO(pos) {
        const C = AUD.ctx;
        if (!C || !AUD.on || S.mode !== 'play')
            return;
        const bufs = VO.hitme.filter(Boolean);
        if (!bufs.length)
            return;
        const t = C.currentTime;
        const P0 = pos ? (typeof pos === 'function' ? pos() : pos) : { x: P.x, z: P.z }, d = pos ? Math.hypot(P0.x - P.x, P0.z - P.z) : 0;
        if (d > 200 || VO.hitmeN >= 1 || t < VO.hitmeT)
            return;
        VO.hitmeT = t + .8;
        VO.hitmeN++;
        let bi = Math.floor(rng() * bufs.length);
        if (bufs.length > 1 && bi === VO.lastHitme)
            bi = (bi + 1) % bufs.length;
        VO.lastHitme = bi;
        const s = C.createBufferSource();
        s.buffer = bufs[bi];
        s.playbackRate.value = R(.98, 1.03) * HELIUM;
        const g = C.createGain(), f = C.createBiquadFilter(), pn = C.createStereoPanner ? C.createStereoPanner() : C.createGain();
        f.type = 'lowpass';
        const sc = { g, f, pn, pos: () => P0 };
        screamLevels(sc, true);
        VO.screams.push(sc);
        s.connect(f);
        f.connect(g);
        g.connect(pn);
        pn.connect(AUD.master);
        s.start(t + .02);
        s.onended = () => { VO.hitmeN = Math.max(0, VO.hitmeN - 1); VO.screams = VO.screams.filter(o => o !== sc); };
    }
    // one voice per vehicle-on-NPC hit: alternate between the "biker hits an NPC" taunt and the victim's hurt cry, so a single hit never plays both at once and the line changes from hit to hit
    function hitVO(x, z, me) { VO.hitTog = (VO.hitTog || 0) ^ 1; if (VO.hitTog)
        bikerHitVO(x, z, me);
    else
        playerHitVO({ x, z }); }
    // loudspeaker on the police car: horn-band EQ + overdrive + horn resonance, then distance (level, air absorption, echo, delay, stereo side)
    function megaChain() {
        const C = AUD.ctx;
        if (VO.chain)
            return VO.chain;
        const inp = C.createGain(), hp = C.createBiquadFilter(), lp = C.createBiquadFilter(), pk = C.createBiquadFilter(), pre = C.createGain(), ws = C.createWaveShaper(), cv = new Float32Array(512);
        hp.type = 'highpass';
        hp.frequency.value = 480;
        hp.Q.value = .9;
        lp.type = 'lowpass';
        lp.frequency.value = 3100;
        lp.Q.value = 1.4;
        pk.type = 'peaking';
        pk.frequency.value = 1500;
        pk.gain.value = 9;
        pk.Q.value = 1.2;
        pre.gain.value = 2.4;
        for (let k = 0; k < 512; k++) {
            const x = k / 256 - 1;
            cv[k] = Math.tanh(x * 3.2) / Math.tanh(3.2);
        }
        ws.curve = cv;
        ws.oversample = '2x';
        const horn = C.createDelay(.05), hfb = C.createGain(), hmix = C.createGain();
        horn.delayTime.value = .0026;
        hfb.gain.value = .38;
        hmix.gain.value = .55;
        inp.connect(hp);
        hp.connect(pk);
        pk.connect(lp);
        lp.connect(pre);
        pre.connect(ws);
        ws.connect(hmix);
        ws.connect(horn);
        horn.connect(hfb);
        hfb.connect(horn);
        horn.connect(hmix);
        const travel = C.createDelay(1.5), air = C.createBiquadFilter(), dry = C.createGain(), pan = C.createStereoPanner ? C.createStereoPanner() : C.createGain(), wet = C.createGain(), rev = C.createConvolver();
        air.type = 'lowpass';
        air.frequency.value = 3200;
        dry.gain.value = 0;
        wet.gain.value = 0;
        const len = Math.floor(C.sampleRate * 2.2), ir = C.createBuffer(2, len, C.sampleRate);
        for (let ch = 0; ch < 2; ch++) {
            const d = ir.getChannelData(ch);
            for (let n = 0; n < len; n++) {
                const tt = n / C.sampleRate;
                d[n] = (Math.random() * 2 - 1) * Math.exp(-tt * 2.6) * (tt < .03 ? tt / .03 : 1);
            }
        }
        rev.buffer = ir;
        hmix.connect(travel);
        travel.connect(air);
        air.connect(dry);
        dry.connect(pan);
        pan.connect(AUD.master);
        air.connect(rev);
        rev.connect(wet);
        wet.connect(AUD.master);
        return VO.chain = { inp, travel, air, dry, wet, pan, pre, pk, hfb, hmix };
    }
    function copSource(maxD) { let best = null, bd = maxD; for (const c of police) {
        if (c.dead || c.tgt || c.retire)
            continue;
        const d = Math.hypot(c.x - P.x, c.z - P.z);
        if (d < bd) {
            bd = d;
            best = c;
        }
    } return best; }
    function megaLevels(now) {
        const ch = VO.chain, src = VO.src;
        if (!ch || !src)
            return;
        const C = AUD.ctx, t = C.currentTime, d = Math.max(4, Math.hypot(src.x - P.x, src.z - P.z));
        const g = 1.7 / (1 + Math.pow(d / 24, 1.45)), f = Math.max(650, 3300 * Math.exp(-d / 210)), w = (.05 + .5 * clamp(d / 220, 0, 1)) * Math.min(1, g * 3.5 + .18), pn = clamp((src.x - P.x) / 22, -1, 1) * (d < 6 ? .3 : .85);
        const k = now ? 0 : .08;
        ch.dry.gain.setTargetAtTime(g, t, k || .01);
        ch.air.frequency.setTargetAtTime(f, t, k || .01);
        ch.wet.gain.setTargetAtTime(w, t, k || .01);
        if (ch.pan.pan)
            ch.pan.pan.setTargetAtTime(pn, t, k || .01);
        if (now)
            ch.travel.delayTime.setValueAtTime(Math.min(1.2, d / 343), t);
        else
            ch.travel.delayTime.setTargetAtTime(Math.min(1.2, d / 343), t, .6);
    }
    function micTone(t, f0, f1, dur, vol, type = 'sine') { const C = AUD.ctx, o = C.createOscillator(), g = C.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .02); g.gain.exponentialRampToValueAtTime(.001, t + dur); o.connect(g); g.connect(VO.chain.inp); o.start(t); o.stop(t + dur + .05); }
    function micNoise(t, dur, vol) { const C = AUD.ctx, s = C.createBufferSource(); s.buffer = AUD.nb; const g = C.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur); s.connect(g); g.connect(VO.chain.inp); s.start(t, Math.random()); s.stop(t + dur + .02); }
    function radioSay(ev, force) {
        const C = AUD.ctx;
        if (!C || !AUD.on || S.mode !== 'play')
            return false;
        if (P.fall || P.crashed || S.drive === 'foot') {
            VO.pend = null;
            return false;
        }
        const t = C.currentTime;
        const src = copSource(ev === 'escaped' ? 700 : 420);
        if (!src || (!force && t < VO.busy + 1.5) || t < VO.busy - .05) {
            if (ev !== 'chatter' && ev !== 'escaped' && !VO.pend) {
                VO.pend = ev;
                VO.pendT = ev === 'start' ? 10 : 5;
            }
            return false;
        }
        return playLine(src, ev);
    }
    function playLine(src, ev, forced, rate) {
        const C = AUD.ctx, t = C.currentTime;
        const bikeCop = src.hw < .5 && VO.bike.some(Boolean);
        let b;
        if (forced)
            b = forced;
        else if (bikeCop) {
            const o = VO_BIKE_IDS.filter(k => VO.bike[k]);
            let k = pick(o);
            if (o.length > 1 && k === VO.lastB)
                k = pick(o.filter(x => x !== VO.lastB));
            VO.lastB = k;
            b = VO.bike[k];
        }
        else {
            const opts = (VO_MAP[ev] || []).filter(i => VO.buf[i]);
            if (!opts.length)
                return false;
            let i = pick(opts);
            if (opts.length > 1 && i === VO.last)
                i = pick(opts.filter(x => x !== VO.last));
            VO.last = i;
            b = VO.buf[i];
        }
        const ch = megaChain();
        VO.src = src;
        VO.srcPos = null;
        megaLevels(true);
        // bike police shout over a small helmet/shoulder speaker: less horn, less grit than the car loudspeaker
        ch.pre.gain.value = bikeCop ? 1.5 : 2.4;
        ch.pk.gain.value = bikeCop ? 5 : 9;
        ch.hfb.gain.value = bikeCop ? .15 : .38;
        ch.hmix.gain.value = bikeCop ? .75 : .55;
        if (forced && VO.cur) {
            try {
                VO.cur.stop();
            }
            catch (e) { }
        }
        const st = t + (forced ? .08 : .22), s = C.createBufferSource();
        s.buffer = b;
        if (rate && rate > 0)
            s.playbackRate.value = rate;
        s.connect(VO.chain.inp);
        s.start(st);
        VO.cur = s;
        const dur = b.duration / (rate && rate > 0 ? rate : 1);
        micNoise(t, .05, .5);
        micTone(t + .03, 2350, 2900, .17, .05);
        micNoise(st + dur, .07, .35);
        micTone(st + dur + .02, 900, 500, .09, .06, 'square');
        VO.busy = st + dur + .2;
        return true;
    }
    function sayLine(key, src) { if (!AUD.ctx || !AUD.on || !src || !VO.sp[key])
        return false; return playLine(src, key, VO.sp[key]); }
    // pick one of the loaded arrest voice lines at random, avoiding the one played last time
    function arrestKey() { const ks = ['arrest', 'arrest2', 'arrest3'].filter(k => VO.sp[k]); if (!ks.length)
        return 'arrest'; let k = pick(ks); if (ks.length > 1 && k === VO.lastArr)
        k = pick(ks.filter(x => x !== VO.lastArr)); VO.lastArr = k; return k; }
    // cop car getting wrecked (the "Cop car wrecked" moment) — its own clip over the loudspeaker, proximity-aware, on a separate cooldown from the ram line so the two never collide
    function copWreckedVO(c) { if (!AUD.ctx || !AUD.on || S.mode !== 'play' || (!VO.sp.wreck && !VO.sp.wreck2))
        return; const t = AUD.ctx.currentTime; if (t < (VO.wreckT || 0) || Math.abs(c.z - P.z) > 320)
        return; VO.wreckT = t + 4; const k = (VO.sp.wreck2 && (!VO.sp.wreck || rng() < .5)) ? 'wreck2' : 'wreck'; sayLine(k, c); }
    function nearestCopTo(x, z, max, pred) { let b = null, bd = max; for (const c of police) {
        if (c.dead || c.retire || !pred(c))
            continue;
        const d = Math.hypot(c.x - x, c.z - z);
        if (d < bd) {
            bd = d;
            b = c;
        }
    } return b; }
    function radioUpdate(dt, nearest) {
        if (S.mode !== 'play') {
            VO.prevW = S.wanted;
            return;
        }
        if (VO.src && AUD.ctx) {
            if (!police.includes(VO.src)) {
                VO.src = { x: VO.src.x, z: VO.src.z };
            }
            megaLevels(false);
            if (AUD.ctx.currentTime > VO.busy + .5)
                VO.src = null;
        }
        const w = Math.ceil(S.wanted);
        if (VO.pend) {
            VO.pendT -= dt;
            const e = VO.pend, pt = VO.pendT;
            VO.pend = null;
            if (pt > 0 && !radioSay(e)) {
                VO.pend = e;
                VO.pendT = pt;
            }
        }
        if (w > VO.prevW) {
            radioSay(VO.prevW === 0 ? 'start' : 'up', VO.prevW === 0);
            VO.chatT = R(9, 14);
        }
        VO.prevW = w;
        if (!w)
            return;
        VO.closeT -= dt;
        if (nearest < 28 && VO.closeT <= 0 && radioSay('close'))
            VO.closeT = R(10, 15);
        VO.chatT -= dt;
        if (VO.chatT <= 0) {
            radioSay('chatter');
            VO.chatT = R(12, 20);
        }
    }
    function sfx(dur, f0, f1, vol, type = 'lowpass') { if (!AUD.ctx)
        return; const C = AUD.ctx, t = C.currentTime, s = C.createBufferSource(); s.buffer = AUD.nb; const f = C.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur); const g = C.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur); s.connect(f); f.connect(g); g.connect(AUD.master); s.start(t); s.stop(t + dur); }
    function beep(fq, d = .15) { if (!AUD.ctx)
        return; const C = AUD.ctx, t = C.currentTime, o = C.createOscillator(), g = C.createGain(); o.type = 'square'; o.frequency.value = fq; g.gain.setValueAtTime(.12, t); g.gain.exponentialRampToValueAtTime(.001, t + d); o.connect(g); g.connect(AUD.master); o.start(t); o.stop(t + d); }
    function audioUpdate() {
        if (!AUD.ctx)
            return;
        const C = AUD.ctx, t = C.currentTime, D = VEH[S.drive];
        const live = S.mode === 'play' && !P.crashed && S.drive !== 'foot';
        const s = live ? Math.abs(P.speed) : 0;
        const fr = s / D.top, gears = [0, .16, .33, .52, .74, 1.3];
        let g = 0;
        while (g < 4 && fr > gears[g + 1])
            g++;
        const rpm = clamp((fr - gears[g]) / (gears[g + 1] - gears[g]), 0, 1);
        const base = D.kind === 'bike' ? 1.7 : D.kind === 'auto' ? 2.3 : (D.kind === 'truck' || D.kind === 'bus') ? .55 : 1;
        const f = (48 + rpm * 120 + g * 10) * base;
        AUD.o1.frequency.setTargetAtTime(f, t, .04);
        AUD.o2.frequency.setTargetAtTime(f * .5, t, .04);
        AUD.lp.frequency.setTargetAtTime(400 + rpm * 900 + (input.gas ? 500 : 0), t, .08);
        AUD.eg.gain.setTargetAtTime(live ? (input.gas ? .16 : .09) : 0, t, .1);
        AUD.ng.gain.setTargetAtTime(live ? Math.min(.22, fr * .25) : 0, t, .2);
    }
    // per-kind engine character: m=pitch multiplier, top=approx top speed for revs, vol=max near-volume
    const ENGMUL = { bike: { m: 1.7, top: 55, vol: .045 }, car: { m: 1, top: 44, vol: .05 }, heavy: { m: .58, top: 34, vol: .07 }, auto: { m: 2.2, top: 18, vol: .042 } };
    function engKind(type) { return type === 'moto' ? 'bike' : type === 'auto' ? 'auto' : (type === 'bus' || type === 'truck') ? 'heavy' : 'car'; }
    // engine ambience for every OTHER vehicle near the player — distance sets volume & tone, lateral offset sets stereo pan
    function enginesUpdate() {
        const C = AUD.ctx, pool = AUD.engines;
        if (!C || !pool)
            return;
        const t = C.currentTime, MAX = 150;
        const live = AUD.on && S.mode === 'play';
        if (!live) {
            for (const v of pool)
                v.vg.gain.setTargetAtTime(0, t, .12);
            return;
        }
        const px = P.x, pz = (P.crashed && P.fall) ? P.fall.fz : P.z, cand = [];
        const add = (x, z, v, kind) => { const dx = x - px, d = Math.hypot(dx, z - pz); if (d < MAX)
            cand.push({ x, z, v: Math.abs(v || 0), kind, d, dx }); };
        for (const o of traffic) {
            if (o.dead || o.parked)
                continue;
            add(o.x, o.z, o.v, engKind(o.type));
        }
        for (const c of police) {
            if (c.dead)
                continue;
            add(c.x, c.z, c.v, c.hw < .5 ? 'bike' : 'car');
        }
        if (RACE.riders)
            for (const r of RACE.riders) {
                if (r.out || r.fall)
                    continue;
                add(r.x, r.z, r.v, 'bike');
            }
        if (NET.peers)
            for (const p of NET.peers.values()) {
                if (p.out || p.fallen)
                    continue;
                add(p.x, p.z, p.v, 'bike');
            }
        cand.sort((a, b) => a.d - b.d);
        for (let i = 0; i < pool.length; i++) {
            const v = pool[i], c = cand[i];
            if (!c) {
                v.vg.gain.setTargetAtTime(0, t, .14);
                continue;
            }
            const km = ENGMUL[c.kind] || ENGMUL.car, fr = clamp(c.v / km.top, 0, 1.25), f = (46 + fr * 130) * km.m;
            v.o1.frequency.setTargetAtTime(f, t, .06);
            v.o2.frequency.setTargetAtTime(f * .5, t, .06);
            const g = km.vol * (1 / (1 + Math.pow(c.d / 16, 1.8))) * (c.v < 2 ? .6 : 1);
            v.vg.gain.setTargetAtTime(Math.min(km.vol, g), t, .09);
            v.lpf.frequency.setTargetAtTime(280 + (1 - c.d / MAX) * 1500 + fr * 500, t, .1);
            if (v.pan.pan)
                v.pan.pan.setTargetAtTime(clamp(c.dx / 9, -1, 1), t, .1);
            else
                v.pan.gain && v.pan.gain.setTargetAtTime(1, t, .1);
        }
    }
    /* ---------- input ---------- */
    const keys = {}, input = { steer: 0, gas: false, brake: false, rev: false, nitro: false }, touchK = {};
    addEventListener('keydown', e => {
        if (fps.active())
            return;
        if (e.target.tagName === 'INPUT') {
            if (e.key === 'Enter')
                startRun();
            return;
        }
        keys[e.code] = true;
        if (RACE.res && !RACE.res.hidden && RACE.on) {
            if (e.code === 'Escape') {
                toMenu();
                return;
            }
            if (e.code === 'Enter') {
                endRace();
                startRace();
                return;
            }
        }
        if (e.code === 'Escape' || e.code === 'KeyP') {
            if (S.mode === 'play')
                setPause(true);
            else if (S.mode === 'paused')
                setPause(false);
        }
        if (e.code === 'KeyV' && !e.repeat && S.mode === 'play')
            toggleView();
        if (e.code === 'KeyM')
            toggleMute();
        if (e.code === 'KeyF' && !e.repeat)
            actionF();
        if (e.code === 'KeyX' && !e.repeat)
            playerAttack();
        if (S.mode === 'bribe') {
            if (e.code === 'Digit1' || e.code === 'Numpad1')
                bribeChoose(true);
            else if (e.code === 'Digit2' || e.code === 'Numpad2' || e.code === 'Escape')
                bribeChoose(false);
            return;
        }
        if (e.code === 'Enter' && S.mode === 'menu') {
            if ($('#setupScreen') && $('#setupScreen').hidden)
                $('#homePlay').click();
            else
                $('#start').click();
        }
        if (e.code.startsWith('Arrow') || e.code === 'Space')
            e.preventDefault();
    });
    addEventListener('keyup', e => { keys[e.code] = false; });
    addEventListener('blur', () => { for (const k in keys)
        keys[k] = false; if (S.mode === 'play')
        setPause(true); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && S.mode === 'play')
        setPause(true); });
    function hap(ms) { try {
        navigator.vibrate && navigator.vibrate(ms);
    }
    catch (e) { } }
    let _touchN = 0; // active touch count, drives the idle-fade on the whole control set
    for (const b of document.querySelectorAll('#touch .tbtn')) {
        const k = b.dataset.k;
        b.addEventListener('pointerdown', e => {
            e.preventDefault();
            if (touchK[k])
                return;
            touchK[k] = true;
            b.classList.add('on');
            try {
                b.setPointerCapture(e.pointerId);
            }
            catch (_) { }
            const r = b.getBoundingClientRect(), rp = document.createElement('span');
            rp.className = 'trip';
            rp.style.left = (e.clientX - r.left) + 'px';
            rp.style.top = (e.clientY - r.top) + 'px';
            b.appendChild(rp);
            setTimeout(() => rp.remove(), 500);
            hap(k === 'brake' ? 20 : k === 'boost' ? 15 : 10);
            _touchN++;
            document.body.classList.add('touching');
        });
        for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'])
            b.addEventListener(ev, () => { if (!touchK[k])
                return; touchK[k] = false; b.classList.remove('on'); _touchN = Math.max(0, _touchN - 1); if (!_touchN)
                document.body.classList.remove('touching'); });
    }
    function readInput(dt) {
        const L = keys.ArrowLeft || keys.KeyA || touchK.left, Rt = keys.ArrowRight || keys.KeyD || touchK.right;
        let target = (Rt ? 1 : 0) - (L ? 1 : 0);
        input.brake = !!(keys.ArrowDown || keys.KeyS || keys.Space || touchK.brake);
        // Mobile: vehicles auto-accelerate (no need to hold GAS) unless braking; on foot the GAS button still drives.
        input.gas = !!(keys.ArrowUp || keys.KeyW || touchK.gas || (coarse && S.mode === 'play' && S.drive !== 'foot' && !input.brake));
        input.rev = !!(keys.ArrowDown || keys.KeyS || touchK.brake);
        input.nitro = !!(keys.ShiftLeft || keys.ShiftRight || keys.KeyN || touchK.nitro || touchK.boost);
        input.rear = !!(keys.KeyC || touchK.rear);
        let pad = null;
        try {
            pad = [...(navigator.getGamepads?.() || [])].find(p => p);
        }
        catch (e) { }
        if (pad) {
            const ax = pad.axes[0] || 0;
            if (Math.abs(ax) > .12) {
                input.steer = ax;
                target = null;
            }
            if (pad.buttons[7]?.value > .1)
                input.gas = true;
            if (pad.buttons[6]?.value > .1)
                input.brake = input.rev = true;
            if (pad.buttons[0]?.pressed || pad.buttons[5]?.pressed)
                input.nitro = true;
            if (pad.buttons[4]?.pressed)
                input.rear = true;
            const yb = !!pad.buttons[3]?.pressed;
            if (yb && !input.padY)
                actionF();
            input.padY = yb;
        }
        if (target !== null)
            input.steer = damp(input.steer, target, target === 0 ? 10 : 5.5, dt);
        if (raceLocked()) {
            input.gas = false;
            input.nitro = false;
            input.rev = false;
            input.brake = true;
            input.steer = damp(input.steer, 0, 10, dt);
        }
    }
    function raceLocked() { return RACE.on && (RACE.pdone || RACE.busted || (RACE.online && NET.over)); }
    /* ---------- player, traffic, ghosts ---------- */
    const P = { bumpCD: 0, copHitCD: 0, fvx: 0, fvz: 0, fyaw: 0, step: 0, bustT: 0, footCrash: false, wp: new THREE.Vector3(), wr: new THREE.Vector3(), dp: new THREE.Vector3(), dry: 0, yaw: 0, x: 5.4, z: 0, speed: 0, lat: 0, nitro: 1, score: 0, dist: 0, crashed: false, crashT: 0, invuln: 0, obj: null, driver: null, wv: new THREE.Vector3(), wa: new THREE.Vector3(), dv: new THREE.Vector3(), da: new THREE.Vector3(), pitch: 0, crashes: 0, near: 0 };
    let focusZ = 0, clockT = 0;
    const headSpot = new THREE.SpotLight(0xfff1d6, 0, 150, .48, .55, 1.6);
    headSpot.castShadow = false;
    function attachLights(o) { const u = o.userData; headSpot.position.set(0, u.lightY + .2, -u.hl); headSpot.target.position.set(0, 0, -40); o.add(headSpot, headSpot.target); }
    function makePlayer() {
        if (P.obj) {
            scene.remove(P.obj);
        }
        S.drive = S.veh;
        P.obj = buildVehicle(S.veh);
        scene.add(P.obj);
        attachLights(P.obj);
        if (P.ped)
            scene.remove(P.ped);
        P.ped = buildRider(0x2b2f6a);
        P.ped.scale.setScalar(1.2);
        P.ped.visible = false;
        P.ped.userData = { ...P.ped.userData, wheels: [], shell: P.ped, hl: .3, hw: .3, hgt: 1.75, wr: 1, lightY: 1 };
        scene.add(P.ped);
        if (P.driver)
            scene.remove(P.driver);
        P.driver = buildRider(VEH[S.drive].kind === 'bike' ? 0x1d2a44 : pick([0x2b4a8a, 0x8a2b2b, 0x2b6a4a, 0x6a4a8a]));
        P.driver.visible = false;
        scene.add(P.driver);
    }
    const SAME = [1.75, 5.25], ONC = [-1.75, -5.25], LANES = [...SAME, ...ONC];
    const lanesFor = k => VEH[k].kind === 'bike' ? 2 : 3;
    function setRoadLanes(n) { RW.lanes = n; RW.half = n * 3.5 + 1; SAME.length = 0; ONC.length = 0; for (let i = 0; i < n; i++) {
        SAME.push(1.75 + 3.5 * i);
        ONC.push(-(1.75 + 3.5 * i));
    } LANES.length = 0; LANES.push(...SAME, ...ONC); roadMat.map = ROADTEX[n]; roadMat.needsUpdate = true; if (typeof stubMat !== 'undefined') {
        stubMat.map = ROADTEX[n];
        stubMat.needsUpdate = true;
    } }
    const DENS = { light: 14, normal: 26, heavy: 40, rush: 56 };
    const trafficCount = () => Math.round((DENS[S.density] || 26) * (coarse ? .7 : 1));
    const TT = { police: { w: 0, v: [20, 28], a: 2.2, T: 1 }, hatch: { w: .22, v: [18, 26], a: 1.8, T: 1.2 }, sedan: { w: .19, v: [20, 28], a: 2, T: 1.1 }, suv: { w: .15, v: [19, 26], a: 1.7, T: 1.2 }, coupe: { w: .05, v: [23, 31], a: 2.6, T: .9 }, van: { w: .09, v: [16, 23], a: 1.3, T: 1.4 }, bus: { w: .06, v: [14, 19], a: .9, T: 1.6 }, truck: { w: .1, v: [13, 19], a: .7, T: 1.7 }, moto: { w: .07, v: [18, 28], a: 3, T: .9 }, auto: { w: .07, v: [10, 13.5], a: 1.1, T: 1.3 } };
    const PALETTE = [0xe8e8e8, 0x1b1d22, 0x8b939e, 0xa61e22, 0x1f4f8f, 0xc9a227, 0x2e6b4f, 0xf2f2f0, 0x5a3f2b, 0xd96c1e];
    const indMat = new THREE.MeshStandardMaterial({ color: 0x6a4200, emissive: 0xffa000, emissiveIntensity: 0 });
    const traffic = [];
    let tailBase = .6;
    function wtype() { let r = rng(); for (const [k, o] of Object.entries(TT)) {
        if ((r -= o.w) <= 0)
            return k;
    } return 'sedan'; }
    function equipTraffic(obj) {
        const u = obj.userData, tail = tailMat.clone();
        obj.traverse(o => { if (o.isMesh && o.material === tailMat)
            o.material = tail; });
        u.tail = tail;
        u.ind = [indMat.clone(), indMat.clone()];
        const host = u.shell || obj;
        for (const [si, sx] of [[0, -1], [1, 1]])
            for (const z of [-u.hl - .03, u.hl + .03])
                host.add(box(.17, .1, .06, u.ind[si], sx * (u.hw - .08), u.lightY + .12, z));
    }
    function makeTraffic(n) {
        for (const t of traffic)
            scene.remove(t.obj);
        traffic.length = 0;
        for (let i = 0; i < n; i++) {
            const type = wtype(), obj = buildTrafficVeh(type, pick(PALETTE));
            const u = obj.userData;
            equipTraffic(obj);
            addGlows(obj, u.hw, u.hl, u.lightY);
            addHeadPool(obj, u);
            scene.add(obj);
            traffic.push({ type, p: TT[type], obj, u, hw: u.hw, hl: u.hl, x: 0, lane: 0, z: 0, v: 0, want: 0, dir: -1, dead: false, spin: 0, prev: 0, lc: null, lcTo: null, blinkT: 0, cool: 0, honk: 0, acc: 0, yaw: 0 });
        }
    }
    function spawnT(t, zMin, zMax, lanes) {
        for (let tries = 0; tries < 16; tries++) {
            const lane = pick(lanes), z = R(zMin, zMax);
            let ok = true;
            for (const o of traffic) {
                if (o === t)
                    continue;
                if (Math.abs(o.x - lane) < 1.6 && Math.abs(o.z - z) < o.hl + t.hl + 12) {
                    ok = false;
                    break;
                }
            }
            if (!ok)
                continue;
            if (S.mode === 'play' && Math.abs(lane - P.x) < 2.6 && z > P.z - 60 && z < P.z + 30)
                continue;
            t.x = t.lane = lane;
            t.z = z;
            t.dir = lane > 0 ? -1 : 1;
            t.want = R(t.p.v[0], t.p.v[1]);
            if (Math.abs(lane) > 4)
                t.want *= .92;
            t.v = t.want * R(.85, 1);
            t.dead = false;
            t.parked = false;
            t.spin = 0;
            t.lc = null;
            t.lcTo = null;
            t.blinkT = 0;
            t.cool = R(1, 5);
            t.honk = 0;
            t.yaw = t.dir < 0 ? 0 : Math.PI;
            t.obj.rotation.set(0, 0, 0);
            if (t.u && t.u.rider)
                t.u.rider.visible = true;
            place(t.obj, t.x, 0, t.z, t.yaw);
            t.prev = t.z - P.z;
            t.obj.visible = true;
            return;
        }
        t.z = zMin - 400;
        t.x = t.lane = pick(lanes);
        t.dir = t.x > 0 ? -1 : 1;
        t.v = t.want = 20;
        t.yaw = t.dir < 0 ? 0 : Math.PI;
    }
    const trafficLanes = () => S.mode === 'menu' ? LANES.filter(l => l !== SAME[SAME.length - 1]) : LANES;
    function initTraffic() { for (const t of traffic)
        t.z = 1e9; for (const t of traffic)
        spawnT(t, focusZ - 720, focusZ + 60, trafficLanes()); }
    const innerOf = l => Math.abs(l) > 2 ? l - Math.sign(l) * 3.5 : null, outerOf = l => { const o = l + Math.sign(l) * 3.5; return LANES.includes(o) ? o : null; };
    function leaderOf(t, lane) {
        let gap = 1e9, v = 0, me = false;
        for (const o of traffic) {
            if (o === t || Math.abs(o.x - lane) > 1.7)
                continue;
            const ahead = (t.z - o.z) * (-t.dir);
            if (ahead <= 0)
                continue;
            const g = ahead - o.hl - t.hl;
            if (g < gap) {
                gap = g;
                v = o.dir === t.dir ? o.v : -o.v;
            }
        }
        if (S.mode === 'play') {
            const D = VEH[S.drive];
            if (!P.crashed && Math.abs(P.x - lane) < 1.4 + D.w / 2 + (S.drive === 'foot' ? .6 : 0)) {
                const ahead = (t.z - P.z) * (-t.dir);
                if (ahead > 0) {
                    const g = ahead - t.hl - D.l / 2;
                    if (g < gap) {
                        gap = g;
                        v = t.dir < 0 ? P.speed : -P.speed;
                        me = true;
                    }
                }
            }
            if (P.crashed && Math.abs(P.wp.x - lane) < 2.4) {
                const ahead = (t.z - P.wp.z) * (-t.dir);
                if (ahead > 0 && ahead - t.hl - 2.5 < gap) {
                    gap = ahead - t.hl - 2.5;
                    v = 0;
                }
            }
        }
        for (const o of police) {
            if (o.dead || Math.abs(o.x - lane) > 1.9)
                continue;
            const ahead = (t.z - o.z) * (-t.dir);
            if (ahead <= 0)
                continue;
            const g = ahead - o.hl - t.hl;
            if (g < gap) {
                gap = g;
                v = t.dir < 0 ? o.v : -o.v;
                me = false;
            }
        }
        return gap < 1e9 ? { gap, v, me } : null;
    }
    function followerGap(t, lane) { let gap = 1e9, v = 0; for (const o of traffic) {
        if (o === t || o.dir !== t.dir || Math.abs(o.x - lane) > 1.7)
            continue;
        const behind = (o.z - t.z) * (-t.dir);
        if (behind <= 0)
            continue;
        const g = behind - o.hl - t.hl;
        if (g < gap) {
            gap = g;
            v = o.v;
        }
    } return { gap, v }; }
    function horn(d) {
        if (!AUD.ctx || d > 110)
            return;
        const C = AUD.ctx, t0 = C.currentTime, g = C.createGain(), f = C.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = 1900;
        g.gain.setValueAtTime(.0001, t0);
        g.gain.exponentialRampToValueAtTime(.09 * (1 - d / 120), t0 + .03);
        g.gain.setValueAtTime(.09 * (1 - d / 120), t0 + .4);
        g.gain.exponentialRampToValueAtTime(.0001, t0 + .5);
        for (const fq of [415, 523]) {
            const o = C.createOscillator();
            o.type = 'square';
            o.frequency.value = fq;
            o.connect(f);
            o.start(t0);
            o.stop(t0 + .52);
        }
        f.connect(g);
        g.connect(AUD.master);
    }
    function updateTraffic(dt) {
        const lanes = trafficLanes(), blinkOn = (clockT * 3.2) % 1 < .5;
        for (const t of traffic) {
            let acc = 0;
            if (t.dead) {
                t.v = damp(t.v, 0, 1.6, dt);
                t.yaw += t.spin * dt;
                t.spin = damp(t.spin, 0, 1.5, dt);
                acc = -5;
            }
            else {
                const lane = t.lc ? t.lc.to : t.lane;
                let lead = leaderOf(t, t.lane);
                if (t.lc) {
                    const l2 = leaderOf(t, t.lc.to);
                    if (l2 && (!lead || l2.gap < lead.gap))
                        lead = l2;
                }
                if (rr()) {
                    const xl = xwLead(t);
                    if (xl && (!lead || xl.gap < lead.gap))
                        lead = xl;
                }
                const p = t.p, v = t.v;
                if (lead) {
                    const dv = v - lead.v, ss = 2.2 + Math.max(0, v * p.T + v * dv / (2 * Math.sqrt(p.a * 3)));
                    acc = p.a * (1 - (v / t.want) ** 4 - (ss / Math.max(lead.gap, .3)) ** 2);
                }
                else
                    acc = p.a * (1 - (v / t.want) ** 4);
                acc = clamp(acc, -9, p.a);
                t.v = Math.max(0, v + acc * dt);
                if (lead && lead.me && t.honk <= 0 && ((t.dir > 0 && lead.gap < 90 && dt > 0) || (acc < -4))) {
                    horn(Math.abs(t.z - P.z));
                    t.honk = R(2.5, 4);
                }
                t.honk -= dt;
                t.cool -= dt;
                // overtake a slower vehicle, or move back to the outer lane when it's free
                if (!t.lc && t.lcTo === null && t.cool <= 0 && S.mode !== 'paused') {
                    const ok = l => { if (l === null || !lanes.includes(l))
                        return null; const la = leaderOf(t, l), fb = followerGap(t, l); return (!la || la.gap > 25) && fb.gap > 8 + Math.max(0, fb.v - t.v) * 2.2 ? (la || { gap: 1e9 }) : null; };
                    if (lead && !lead.me && lead.gap < 55 && lead.v < t.want - 2.5) {
                        const il = innerOf(t.lane), ol2 = outerOf(t.lane), a = ok(il), b = ok(ol2);
                        const pickL = a && a.gap > lead.gap + 15 ? il : b && b.gap > lead.gap + 15 ? ol2 : null;
                        if (pickL !== null) {
                            t.lcTo = pickL;
                            t.blinkT = 1.1;
                        }
                    }
                    else {
                        const ol2 = outerOf(t.lane), b = ok(ol2);
                        if (b && b.gap > 70 && (!lead || lead.gap > 40) && rng() < dt * .25) {
                            t.lcTo = ol2;
                            t.blinkT = 1.3;
                        }
                    }
                    t.cool = R(2, 5);
                }
                if (t.lcTo !== null && !t.lc) {
                    t.blinkT -= dt;
                    if (t.blinkT <= 0)
                        t.lc = { from: t.x, to: t.lcTo, p: 0 };
                }
            }
            let lat = 0;
            if (t.lc) {
                const px = t.x;
                t.lc.p = Math.min(1, t.lc.p + dt / 2.6);
                t.x = t.lc.from + (t.lc.to - t.lc.from) * sstep(0, 1, t.lc.p);
                lat = (t.x - px) / Math.max(dt, 1e-4);
                if (t.lc.p >= 1) {
                    t.lane = t.lc.to;
                    t.x = t.lane;
                    t.lc = null;
                    t.lcTo = null;
                }
            }
            t.z += t.dir * t.v * dt;
            const yaw = t.dead ? t.yaw : (t.dir < 0 ? -Math.atan2(lat, Math.max(t.v, 5)) : Math.PI + Math.atan2(lat, Math.max(t.v, 5)));
            place(t.obj, t.x, 0, t.z, yaw);
            const u = t.u;
            for (const w of u.wheels)
                w.rotation.x -= t.v * dt / u.wr;
            u.tail.emissiveIntensity = tailBase + ((acc < -1.2 || t.v < .5) ? 3.2 : 0);
            const bl = t.lcTo !== null && blinkOn, right = t.lcTo !== null && ((t.lcTo > t.x) === (t.dir < 0));
            u.ind[0].emissiveIntensity = bl && !right ? 3 : 0;
            u.ind[1].emissiveIntensity = bl && right ? 3 : 0;
            if (u.shell) {
                u.shell.rotation.z = clamp(-lat * t.dir * .02, -.07, .07);
                u.shell.rotation.x = clamp(-acc * .004, -.022, .03);
            } // lean into the swerve, dive on braking
            const rel = t.z - focusZ;
            if (rel > 70 || rel < -800)
                spawnT(t, focusZ - 760, focusZ - 470, lanes);
        }
    }
    const BOT_NAMES = ['Neo', 'Kira', 'Blaze', 'Raven', 'Ozzy', 'Mika'];
    const BOT_COLORS = ['#7cc4ff', '#ff8ad8', '#8affc1', '#ffb86b', '#c9a0ff', '#ff7676'];
    const bots = [];
    function makeBots(n) {
        for (const b of bots)
            scene.remove(b.obj);
        bots.length = 0;
        const pool = ['bike', 'hatch', 'sedan', 'coupe', 'suv', 'truck'];
        for (let i = 0; i < n; i++) {
            const veh = pick(pool), obj = buildVehicle(veh);
            ghostify(obj);
            const lab = labelSprite(BOT_NAMES[i], BOT_COLORS[i]);
            lab.position.y = obj.userData.hgt + 1.3;
            obj.add(lab);
            obj.userData.mats.push(lab.material);
            obj.userData.lab = lab.material;
            scene.add(obj);
            const x = SAME[(i + 1) % 2];
            bots.push({ name: BOT_NAMES[i], color: BOT_COLORS[i], veh, obj, x, laneX: x, z: P.z + 7 + i * 8, speed: 0, pers: R(-5, 9), cool: 0, dead: false, deadT: 0, lat: 0, fade: .5 });
        }
    }
    function laneBlocked(lane, z, look, bz) { let hit = null; for (const t of traffic) {
        if (Math.abs(t.x - lane) > 1.9)
            continue;
        const d = z - t.z;
        const lk = t.dir > 0 ? look * 1.9 : look;
        if (d > -(bz + t.hl) && d < lk + t.hl) {
            if (!hit || t.z > hit.z)
                hit = t;
        }
    } return hit; }
    function updateBots(dt) {
        for (const b of bots) {
            const D = VEH[b.veh], u = b.obj.userData;
            if (b.dead) {
                b.deadT -= dt;
                if (b.deadT <= 0) {
                    b.dead = false;
                    b.obj.visible = true;
                    b.laneX = b.x = pick(SAME);
                    b.z = P.z + R(30, 55);
                    b.speed = Math.max(15, P.speed);
                }
                continue;
            }
            const top = D.top * .93;
            let want = clamp(P.speed + b.pers, 14, top);
            const dz = b.z - P.z;
            if (S.count > 0)
                want = 0;
            else {
                if (dz > 70)
                    want = top;
                if (dz < -220)
                    want = Math.min(want, Math.max(10, P.speed * .8));
                if (P.crashed)
                    want = Math.min(top, 24);
            }
            const look = 22 + b.speed * .75;
            const blk = laneBlocked(b.laneX, b.z, look, u.hl);
            if (blk && b.cool <= 0) {
                const opts = LANES.filter(l => l !== b.laneX && Math.abs(l - b.laneX) < 4 && !laneBlocked(l, b.z, look * .9, u.hl + 6));
                const pref = opts.filter(l => l > 0);
                const ch = pref.length ? pick(pref) : (rng() < .35 && opts.length ? pick(opts) : null);
                if (ch !== null) {
                    b.laneX = ch;
                    b.cool = 1.1;
                }
            }
            if (blk && b.laneX === blk.x)
                want = Math.min(want, blk.dir < 0 ? blk.v : 5);
            if (b.laneX < 0 && b.cool <= 0 && rng() < dt * .7) {
                const back = SAME.find(l => !laneBlocked(l, b.z, look, u.hl + 6));
                if (back !== undefined) {
                    b.laneX = back;
                    b.cool = 1;
                }
            }
            b.cool -= dt;
            b.speed = damp(b.speed, want, want < b.speed ? 2.5 : 1, dt);
            const px = b.x;
            b.x = damp(b.x, b.laneX, 3.2, dt);
            b.lat = (b.x - px) / Math.max(dt, 1e-4);
            b.z -= b.speed * dt;
            place(b.obj, b.x, 0, b.z, -Math.atan2(b.lat, Math.max(b.speed, 6)) * .9);
            for (const w of u.wheels)
                w.rotation.x -= b.speed * dt / u.wr;
            if (D.kind === 'bike')
                u.shell.rotation.z = -clamp(b.lat / 12, -1, 1) * .5;
            const cz = camR.z, near = b.z > Math.min(cz, P.z) - u.hl - 3 && b.z < Math.max(cz, P.z) + u.hl + 3 && Math.abs(b.x - camR.x) < u.hw + 3.2;
            b.fade = damp(b.fade, near ? .12 : .5, 8, dt);
            for (const m of u.mats)
                m.opacity = b.fade;
            u.lab.opacity = near ? 0 : 1;
            if (S.count <= 0)
                for (const t of traffic) {
                    if (Math.abs(t.z - b.z) < t.hl + u.hl - .1 && Math.abs(t.x - b.x) < t.hw + u.hw - .15) {
                        const rel = Math.abs(-b.speed - (t.dead ? 0 : t.dir * t.v));
                        if (rel >= fatalSpeed(b.veh)) {
                            b.dead = true;
                            b.deadT = 3;
                            b.obj.visible = false;
                            explode(b.x, 1, b.z, .5);
                            pop(`${b.name} crashed out`, 'bad');
                        }
                        else {
                            b.z = t.z + t.hl + u.hl;
                            b.speed = t.dir < 0 && !t.dead ? t.v * .8 : 0;
                            if (t.dir > 0) {
                                t.dead = true;
                                t.spin = R(-.6, .6);
                            }
                            sparks(b.x, .6, b.z - u.hl, 6);
                        }
                        break;
                    }
                }
        }
    }
    /* ---------- road race: 6 bikers, start → open country → town with pedestrians → finish ---------- */
    const RACE = { t: 0, on: false, L: 1800, laps: 3, leadLap: 0, z0: 0, town: 0, cps: [], xw: [], riders: [], objs: [], peds: [], res: null, pdone: false, ptime: 0, resT: 0, taken: 0, prevVeh: null, over: null };
    const RIVALS = [['Blaze', 0xff5a3c], ['Neo', 0x3cc8ff], ['Kira', 0xff3cc8], ['Vex', 0x9cff3c], ['Rook', 0xffd23c], ['Dax', 0xff9a3c], ['Juno', 0x9a7cff], ['Mako', 0x3cffd0]];
    const hexCss = c => '#' + c.toString(16).padStart(6, '0');
    const raceS = z => RACE.z0 - z;
    const ROAM = { on: false, xwTo: 0, cpTo: 0, signTo: 0, signs: [] };
    const rr = () => RACE.on || ROAM.on;
    const ROAM_ZONE = 2400, ROAM_TOWN = 1300;
    const maxW = () => rr() ? 6 : 5;
    const inTown = s => RACE.on ? (s >= 0 && s <= RACE.L * RACE.laps + 80 && (RACE.town === 0 || (s % RACE.L) >= RACE.town)) : ROAM.on ? (s >= 0 && (S.map === 'city' || ((s % ROAM_ZONE) >= ROAM_TOWN))) : false;
    const facadeTex = canvasTex(128, 256, (g, w, h) => {
        const bg = g.createLinearGradient(0, 0, 0, h);
        bg.addColorStop(0, '#e2ddd1');
        bg.addColorStop(1, '#cfc9bc');
        g.fillStyle = bg;
        g.fillRect(0, 0, w, h);
        g.fillStyle = '#b7a98f';
        g.fillRect(0, 0, w, 8); // roof cornice
        for (let y = 16; y < h - 18; y += 22)
            for (let x = 8; x < w - 8; x += 24) {
                g.fillStyle = '#7c6f58';
                g.fillRect(x - 2, y - 2, 18, 18); // frame
                g.fillStyle = Math.random() < .25 ? '#f6d98f' : '#33404f';
                g.fillRect(x, y, 14, 14); // glass / lit
                g.fillStyle = 'rgba(255,255,255,.12)';
                g.fillRect(x, y, 14, 3);
                g.fillStyle = '#8a7c63';
                g.fillRect(x - 2, y + 14, 18, 3);
            } // reflection + sill
        g.fillStyle = '#4a3b2d';
        g.fillRect(w / 2 - 13, h - 30, 26, 30);
        g.fillStyle = '#6b5640';
        g.fillRect(w / 2 - 13, h - 30, 26, 4); // door + lintel
        g.fillStyle = '#d9b85a';
        g.fillRect(w / 2 + 6, h - 14, 3, 4);
    }); // door handle
    // emissive window layer for the roadside town buildings (all maps), aligned to facadeTex's window grid so they light up at night
    const litFacade = canvasTex(128, 256, (g, w, h) => { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); for (let y = 10; y < h - 16; y += 22)
        for (let x = 8; x < w - 8; x += 24) {
            if (Math.random() < .5) {
                g.fillStyle = Math.random() < .7 ? '#fff0cf' : '#dcefff';
                g.fillRect(x - 1, y - 1, 16, 16);
            }
        } });
    const facadeMat = new THREE.MeshStandardMaterial({ map: facadeTex, emissiveMap: litFacade, emissive: 0xffffff, emissiveIntensity: 0, roughness: .85 });
    const bldGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0);
    bldGeo.userData.keep = true;
    function townBuildings(g, s0) {
        if (!rr())
            return;
        const tmp = new THREE.Vector3(), list = [];
        for (let s = s0 + 4; s < s0 + CH; s += R(17, 26)) {
            if (!inTown(RACE.z0 + s))
                continue;
            for (const side of [-1, 1]) {
                if (rng() < .12)
                    continue;
                const w = R(9, 15), d = R(8, 13), h = R(7, 22), x = side * (RW.half + 6.5 + d / 2);
                toWorld(x, 0, -s, tmp);
                list.push({ x, s, w, d, h, y: terrainAt(tmp.x, tmp.z).h - .8 });
            }
        }
        if (!list.length)
            return;
        const im = new THREE.InstancedMesh(bldGeo, facadeMat, list.length), col = new THREE.Color(), pal = [0xffffff, 0xe8d8c0, 0xc8d8e8, 0xf0c8b0, 0xd0e0c0, 0xbfb7ad];
        list.forEach((b, i) => { const p = pathPose(b.s), c = Math.cos(p.h), sn = Math.sin(p.h); dummy.position.set(p.x + c * b.x, b.y, p.z - sn * b.x); dummy.rotation.set(0, p.h, 0); dummy.scale.set(b.d, b.h, b.w); dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix); im.setColorAt(i, col.setHex(pick(pal))); });
        im.castShadow = true;
        im.receiveShadow = true;
        im.computeBoundingSphere();
        g.add(im);
    }
    function raceGantry(s, text, checker) {
        const g = new THREE.Group(), H = RW.half;
        const tx = canvasTex(512, 64, (c, w, h) => { if (checker) {
            for (let x = 0; x < w; x += 16)
                for (let y = 0; y < h; y += 16) {
                    c.fillStyle = ((x + y) / 16) % 2 ? '#111' : '#fff';
                    c.fillRect(x, y, 16, 16);
                }
            c.fillStyle = 'rgba(0,0,0,.65)';
            c.fillRect(140, 8, 232, 48);
        }
        else {
            c.fillStyle = '#d8262c';
            c.fillRect(0, 0, w, h);
        } c.fillStyle = '#fff'; c.font = '700 38px "Russo One",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, w / 2, 34); });
        const m = new THREE.MeshStandardMaterial({ map: tx, roughness: .6 });
        for (const x of [-(H + 1.2), H + 1.2])
            g.add(box(.35, 7, .35, darkMat, x, 3.5, 0));
        g.add(box(2 * H + 2.8, 1.5, .3, m, 0, 6.6, 0));
        const line = new THREE.Mesh(new THREE.PlaneGeometry(2 * H, 1.2), new THREE.MeshBasicMaterial({ map: checker ? tx : null, color: checker ? 0xffffff : 0xf2f2f2, polygonOffset: true, polygonOffsetFactor: -2 }));
        line.rotation.x = -Math.PI / 2;
        line.position.y = .07;
        g.add(line);
        place(g, 0, 0, RACE.z0 - s, 0, 0);
        scene.add(g);
        RACE.objs.push(g);
        return g;
    }
    function raceSign(s, text) { return raceSignG(s, text); }
    function raceSignG(s, text) { const g = new THREE.Group(), H = RW.half; for (const side of [-1, 1]) {
        const p = box(.2, 4, .2, darkMat, side * (H + 2.2), 2, 0);
        g.add(p);
        const l = labelSprite(text, '#ffffff');
        l.scale.set(6, 1.5, 1);
        l.position.set(side * (H + 2.2), 4.6, 0);
        g.add(l);
    } place(g, 0, 0, RACE.z0 - s, 0, 0); scene.add(g); RACE.objs.push(g); return g; }
    const zebraTex = canvasTex(256, 32, (g, w, h) => { g.clearRect(0, 0, w, h); g.fillStyle = '#f4f4f0'; for (let x = 4; x < w; x += 22)
        g.fillRect(x, 0, 12, h); }, [1, 1]);
    function makeZebra(s) { return makeZebraG(s); }
    function makeZebraG(s) { const g = new THREE.Group(), m = new THREE.Mesh(new THREE.PlaneGeometry(2 * RW.half - 1, 3.2), new THREE.MeshBasicMaterial({ map: zebraTex, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); m.rotation.x = -Math.PI / 2; m.position.y = .06; g.add(m); place(g, 0, 0, RACE.z0 - s, 0, 0); scene.add(g); RACE.objs.push(g); return g; }
    function makeCheckpoint(s, x) {
        const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: 0xffc21a, emissive: 0xffb000, emissiveIntensity: 2.4, toneMapped: false });
        const ring = new THREE.Mesh(new THREE.TorusGeometry(2.1, .2, 12, 36), m);
        ring.position.y = 2.3;
        g.add(ring);
        const box2 = box(.7, .5, .5, new THREE.MeshStandardMaterial({ color: 0x8a5a2b }), 0, 2.3, 0);
        g.add(box2);
        const l = labelSprite('PACKAGE  +$600  ★', '#ffb347');
        l.position.y = 5;
        l.scale.set(6, 1.5, 1);
        g.add(l);
        place(g, x, 0, RACE.z0 - s, 0, 0);
        scene.add(g);
        RACE.objs.push(g);
        return { s, x, g, ring: box2, taken: false };
    }
    /* falling off, getting up, running back, lifting the bike */
    function fallStart(e, bike, x, z, vx, vz, side, color) {
        const u = bike.userData, fig = buildRider(color);
        fig.scale.setScalar(1.15);
        scene.add(fig);
        if (u.rider)
            u.rider.visible = false;
        e.fall = { st: 'fly', t: 0, lt: 0, bike, fig, bx: x, bz: z, bvx: vx * .3, bvz: vz * .55, roll: 0, side, fx: x, fy: 1.1, fz: z, fvx: vx * .5 + side * R(1.5, 3.5), fvy: R(3, 5) + Math.abs(vz) * .05, fvz: vz * .75, rx: 0, ry: 0, rz: 0, ax: R(-10, -5), az: R(-6, 6) };
    }
    function fallStep(e, dt) {
        const f = e.fall, u = f.bike.userData, H = RW.half;
        f.t += dt;
        f.bz += f.bvz * dt;
        f.bx = clamp(f.bx + f.bvx * dt, -(H - .4), H - .4);
        f.bvz = damp(f.bvz, 0, 1.3, dt);
        f.bvx = damp(f.bvx, 0, 2, dt);
        const lift = f.st === 'lift' ? sstep(0, .9, f.lt) : 0;
        f.roll = damp(f.roll, f.side * 1.35 * (1 - lift), f.st === 'lift' ? 30 : 10, dt);
        place(f.bike, f.bx, 0, f.bz, f.side * .5 * (1 - lift), 0);
        f.bike.rotation.z = f.roll;
        for (const w of u.wheels)
            w.rotation.x -= f.bvz * dt / u.wr;
        const L = f.fig.userData.legs, A = f.fig.userData.arms;
        if (f.st === 'fly') {
            f.fx += f.fvx * dt;
            f.fy += f.fvy * dt;
            f.fz += f.fvz * dt;
            f.fvy -= 18 * dt;
            f.rx += f.ax * dt;
            f.rz += f.az * dt;
            if (f.fy <= 0) {
                f.fy = 0;
                f.st = 'slide';
                f.t = 0;
                sfx(.25, 900, 120, .3);
            }
        }
        else if (f.st === 'slide') {
            f.fx += f.fvx * dt;
            f.fz += f.fvz * dt;
            f.fvz = damp(f.fvz, 0, 3.2, dt);
            f.fvx = damp(f.fvx, 0, 4, dt);
            f.rx = damp(f.rx, -Math.PI / 2, 7, dt);
            f.rz = damp(f.rz, 0, 7, dt);
            if (f.t > .8 && Math.abs(f.fvz) < 2) {
                f.st = 'up';
                f.t = 0;
            }
        }
        else if (f.st === 'up') {
            f.rx = damp(f.rx, 0, 7, dt);
            f.rz = damp(f.rz, 0, 7, dt);
            if (f.t > .5) {
                f.st = 'run';
                f.t = 0;
            }
        }
        else if (f.st === 'run') {
            const dx = f.bx - f.fx, dz = f.bz - f.fz, d = Math.hypot(dx, dz);
            f.ry = Math.atan2(-dx, -dz);
            if (d > 1) {
                const st = Math.min(5.8 * dt, d - .9);
                f.fx += dx / d * st;
                f.fz += dz / d * st;
                const ph = f.t * 13;
                L.forEach((l, k) => l.rotation.x = Math.sin(ph + k * Math.PI) * .9);
                A.forEach((a, k) => a.rotation.x = -Math.sin(ph + k * Math.PI) * .9);
            }
            else {
                f.st = 'lift';
                f.lt = 0;
            }
        }
        else if (f.st === 'lift') {
            f.lt += dt;
            f.rx = damp(f.rx, .55 * (1 - sstep(.6, .9, f.lt)), 8, dt);
            L.forEach(l => l.rotation.x = 0);
            A.forEach(a => a.rotation.x = 1.1);
            if (f.lt > 1) {
                scene.remove(f.fig);
                if (u.rider)
                    u.rider.visible = true;
                f.bike.rotation.z = 0;
                e.fall = null;
                return { x: f.bx, z: f.bz };
            }
        }
        f.fig.rotation.z = f.rz;
        place(f.fig, f.fx, f.fy + .66, f.fz, f.ry, f.rx);
        return null;
    }
    function cookedLine() { if (S.wanted > 0) {
        const c = nearestCopTo(P.x, P.z, 450, c => !c.tgt);
        if (c) {
            setTimeout(() => sayLine('cooked2', c), 450);
        }
    } }
    function playerFall(vx, vz, side, why) {
        if (P.crashed)
            return;
        cookedLine();
        P.crashed = true;
        P.crashes++;
        fallStart(P, P.obj, P.x, P.z, vx, vz, side || (Math.random() < .5 ? -1 : 1), 0x2b2f6a);
        P.speedAtCrash = P.speed;
        P.speed = 0;
        hitstop = .06;
        slowmo = .45;
        slowT = .6;
        trauma = Math.min(1, trauma + .6);
        punch += 5;
        sparks(P.x, .5, P.z, 14);
        sfx(.7, 1800, 90, .6);
        pop(why || 'You came off the bike!', 'bad');
    }
    /* pedestrians on zebra crossings */
    function pedFig() { const f = buildRider(pick([0x9a3b3b, 0x3b6a9a, 0x6a6a2b, 0x7a4a8a, 0x2b7a5a, 0xb07a30])); f.traverse(o => { if (o.isMesh && o.geometry.type === 'SphereGeometry')
        o.material = new THREE.MeshStandardMaterial({ color: pick([0xe0b08a, 0xc68a5e, 0x8d5a3b]), roughness: .7 }); if (o.isMesh && o.material === glassMat)
        o.visible = false; }); f.scale.setScalar(1.15); scene.add(f); return f; }
    function hitPed(p, vx, vz, byPlayer, byBike) {
        scene.remove(p.f);
        p.gone = true;
        throwPerson(p.x, 1, p.z, vx * .35 + R(-2, 2), R(4, 7) + Math.abs(vz) * .1, vz * .7, 0x6a6a6a, true);
        sfx(.35, 700, 90, .5);
        if (byPlayer || byBike)
            hitVO(p.x, p.z, byPlayer);
        if (byPlayer) {
            S.wanted = Math.min(maxW(), Math.max(1, S.wanted + 1));
            trauma = Math.min(1, trauma + .25);
            pop('Pedestrian hit! +1 star', 'bad');
        }
    }
    function xwLead(t) { if (!rr())
        return null; for (const x of RACE.xw) {
        if (!x.busy)
            continue;
        const xz = RACE.z0 - x.s, gap = t.dir < 0 ? (t.z - t.hl) - (xz + 2.2) : (xz - 2.2) - (t.z + t.hl);
        if (gap > -1 && gap < 130)
            return { gap: Math.max(.3, gap), v: 0 };
    } return null; }
    function updatePeds(dt) {
        const ps = raceS(P.z), H = RW.half;
        for (const x of RACE.xw) {
            const near = x.s - ps > -70 && x.s - ps < 480;
            x.busy = false;
            if (near) {
                x.next -= dt;
                if (x.next <= 0 && x.peds.length < 3) {
                    const dir = rng() < .5 ? 1 : -1;
                    x.peds.push({ f: pedFig(), x: -dir * (H + 1.8), z: RACE.z0 - x.s + R(-1.1, 1.1), dir, sp: R(1.1, 1.8), ph: R(0, 6) });
                    x.next = R(2.5, 7);
                }
            }
            for (let i = x.peds.length - 1; i >= 0; i--) {
                const p = x.peds[i];
                if (p.gone) {
                    x.peds.splice(i, 1);
                    continue;
                }
                if (!near) {
                    scene.remove(p.f);
                    x.peds.splice(i, 1);
                    continue;
                }
                p.x += p.dir * p.sp * dt;
                p.ph += dt * p.sp * 5;
                p.f.userData.legs.forEach((l, k) => l.rotation.x = Math.sin(p.ph + k * Math.PI) * .72);
                p.f.userData.arms.forEach((a, k) => a.rotation.x = -Math.sin(p.ph + k * Math.PI) * .62);
                place(p.f, p.x, .66 + Math.abs(Math.sin(p.ph)) * .045, p.z, p.dir > 0 ? -Math.PI / 2 : Math.PI / 2, 0);
                if (Math.abs(p.x) < H + .6)
                    x.busy = true;
                if (Math.abs(p.x) > H + 2.2 && Math.sign(p.x) === p.dir) {
                    scene.remove(p.f);
                    x.peds.splice(i, 1);
                    continue;
                }
                // the player
                if (!P.crashed && S.drive !== 'foot' && Math.abs(P.speed) > 3) {
                    const pu = P.obj.userData;
                    if (Math.abs(P.x - p.x) < pu.hw + .35 && Math.abs(P.z - p.z) < pu.hl + .35) {
                        hitPed(p, P.lat, -P.speed, true, !!(VEH[S.drive] && VEH[S.drive].kind === 'bike'));
                        P.speed *= .96;
                        continue;
                    }
                }
                // rival riders
                for (const r of RACE.riders) {
                    if (r.fall || r.out || r.puppet || p.gone)
                        continue;
                    if (Math.abs(r.x - p.x) < .75 && Math.abs(r.z - p.z) < 1.4 && r.v > 3) {
                        hitPed(p, r.lat, -r.v, false, true);
                        r.v *= .96;
                        riderStar(r, 'hit a pedestrian');
                    }
                }
                if (p.gone)
                    continue;
                // traffic that could not stop
                for (const t of traffic) {
                    if (Math.abs(t.x - p.x) < t.hw + .3 && Math.abs(t.z - p.z) < t.hl + .3 && t.v > 4) {
                        hitPed(p, 0, t.dir * t.v, false, false);
                        break;
                    }
                }
            }
        }
    }
    /* AI riders */
    // gentler launch: acceleration is softened through the low end (vr = speed/top) so a vehicle builds speed progressively instead of snapping toward top speed
    function launchF(vr) { return clamp(.3 + vr * 2.2, 0, 1); }
    function makeRider(i, x, z) {
        const [n, c] = RIVALS[i], obj = buildBike(c), u = obj.userData;
        u.rider.traverse(o => { if (o.isMesh && o.material.color && o.material.color.getHex() === 0x1d2a44)
            o.material = new THREE.MeshStandardMaterial({ color: c, roughness: .6 }); });
        const lab = labelSprite(n, hexCss(c));
        lab.position.y = 2.6;
        lab.scale.set(3.2, .8, 1);
        obj.add(lab);
        addGlows(obj, u.hw, u.hl, u.lightY);
        addHeadPool(obj, u);
        scene.add(obj);
        return { lab, n, c, obj, u, x, z, v: 0, lat: 0, laneT: x, skill: R(.6, .92), top: VEH.bike.top, acc: VEH.bike.accel, speedMul: 1, wanted: 0, out: false, lap: 0, nitro: 1, nitroOn: false, greed: R(.2, 1), distract: 0, react: 0, fall: null, done: false, time: 0, cool: 0, aggr: R(.35, 1), bal: 0, balDir: 1, atkCD: R(2, 4), boostT: 0 };
    }
    function riderFall(r, side) { if (r.fall)
        return; screamAt(r.x, r.z, false, () => r.fall ? { x: r.fall.fx, z: r.fall.fz } : { x: r.x, z: r.z }); if (r.wanted > 0 && Math.abs(r.z - P.z) < 250 && (VO.cookT || 0) < clockT) {
        const c = nearestCopTo(r.x, r.z, 200, c => c.tgt === r);
        if (c) {
            VO.cookT = clockT + 6;
            setTimeout(() => sayLine('cooked2', c), 450);
        }
    } fallStart(r, r.obj, r.x, r.z, r.lat, -r.v, side, r.c); r.v = 0; sparks(r.x, .5, r.z, 10); playerHitVO({ x: r.x, z: r.z }); if (Math.abs(r.z - P.z) < 120)
        pop(`${r.n} went down!`); }
    let OBS = [];
    function buildObs() {
        OBS = traffic.filter(t => t.z < 1e8).map(t => ({ x: t.x, z: t.z, hw: t.hw, hl: t.hl, v: t.dead ? 0 : t.dir < 0 ? t.v : -t.v, o: t }));
        for (const p of NET.peers.values()) {
            if (p.out)
                continue;
            OBS.push(p.fallen ? { x: p.bx, z: p.bz, hw: .7, hl: 1.2, v: 0, o: p } : { x: p.x, z: p.z, hw: .45, hl: 1.05, v: p.v, o: p });
        }
        for (const r of RACE.riders) {
            if (r.out)
                continue;
            if (r.fall)
                OBS.push({ x: r.fall.bx, z: r.fall.bz, hw: .7, hl: 1.2, v: 0, o: r.fall }, { x: r.fall.fx, z: r.fall.fz, hw: .5, hl: .5, v: 0, o: r.fall.fig });
            else
                OBS.push({ x: r.x, z: r.z, hw: .45, hl: 1.05, v: r.v, o: r });
        }
        if (P.fall)
            OBS.push({ x: P.fall.bx, z: P.fall.bz, hw: .7, hl: 1.2, v: 0, o: P.fall });
        else if (!P.crashed) {
            const pu = P.obj.userData;
            OBS.push({ x: P.x, z: P.z, hw: pu.hw, hl: pu.hl, v: P.speed, o: P });
        }
    }
    function clearAhead(x, z, look, hw, self) { const v = self && self.v || 0; for (const t of OBS) {
        if (t.o === self || Math.abs(t.x - x) > t.hw + hw)
            continue;
        const d = z - t.z, lk = Math.max(look, 20 + (v - t.v) * 1.4);
        if (d > -(t.hl + 1.5) && d < lk + t.hl)
            return false;
    } return true; }
    function updateRider(r, i, dt) {
        const H = RW.half;
        if (r.fall) {
            const res = fallStep(r, dt);
            if (res) {
                r.x = res.x;
                r.z = res.z;
                r.v = 0;
                r.laneT = clamp(r.x, -(H - 1), H - 1);
                r.cool = 1;
            }
            return;
        }
        if (!r.done && raceS(r.z) >= RACE.L * RACE.laps) {
            r.done = true;
            r.time = RACE.t;
            if (!RACE.pdone)
                pop(`${r.n} finished`);
        }
        const s = raceS(r.z);
        r.lap = Math.min(RACE.laps - 1, Math.floor(Math.max(0, s) / RACE.L));
        let want = r.top;
        if (S.count > 0 || r.react > 0 && S.raceT < 1)
            want = 0;
        else if (r.done)
            want = Math.max(0, r.v - 10);
        else {
            r.nitroOn = r.nitro > .05 && !r.lastBlk && r.v > 20 && clearAhead(r.x, r.z, 60 + r.v * 1.6, 1, r) && (r.nitroOn || (r.nitro > .6 && rng() < dt * (.25 + r.skill * .5)));
        }
        if (r.nitroOn) {
            r.nitro = Math.max(0, r.nitro - .32 * dt);
            if (rng() < .4 && Math.abs(r.z - P.z) < 60)
                fire.spawn(r.x, .55, r.z + 1.2, R(-.5, .5), R(0, .5), R(6, 12), { life: .22, s0: .45, s1: .12, c0: 0x9fe0ff, c1: 0x2a6bff });
        }
        else
            r.nitro = Math.min(1, r.nitro + .035 * dt);
        const rtop = r.top * r.speedMul * (r.nitroOn ? 1.18 : 1);
        if (want > 0 && !r.done)
            want = rtop;
        r.distract -= dt;
        r.react -= dt;
        r.cool -= dt;
        if (r.distract < -2 && S.count <= 0 && rng() < dt * (1 - r.skill) * .22)
            r.distract = R(.3, .8);
        const look = 20 + r.v * 1.25;
        let blk = null, bd = 1e9;
        for (const t of OBS) {
            if (t.o === r || Math.abs(t.x - r.x) > t.hw + .85)
                continue;
            const d = r.z - t.z, lk = Math.max(look, 20 + (r.v - t.v) * 1.4);
            if (d > -(t.hl + .5) && d < lk + t.hl && d < bd && r.v > t.v - 1) {
                bd = d;
                blk = t;
            }
        }
        if (S.count <= 0 && !r.done) {
            if (blk && r.distract <= 0) {
                if (r.cool <= 0) {
                    const c = [blk.x - blk.hw - 1.1, blk.x + blk.hw + 1.1, ...LANES, r.x - 2.2, r.x + 2.2].filter(x => Math.abs(x) < H - .7 && clearAhead(x, r.z, look, .8, r));
                    if (c.length) {
                        c.sort((a, b) => (Math.abs(a - r.x) + (a < 0 ? 3 : 0)) - (Math.abs(b - r.x) + (b < 0 ? 3 : 0)));
                        r.laneT = c[0];
                        r.cool = .5 + R(0, .6) * (1 - r.skill);
                    }
                    else
                        want = Math.min(want, Math.max(0, blk.v) - (bd < 12 ? 3 : 0));
                }
            }
            else if (!blk && r.cool <= 0 && (() => { const c = RACE.cps.find(c => !c.taken && c.s - s > 8 && c.s - s < 320); if (c && r.greed > .45 && clearAhead(c.x, r.z, look, .9, r)) {
                r.laneT = c.x;
                r.cool = .6;
                return true;
            } return false; })()) { }
            else if (!blk && r.cool <= 0 && r.laneT < 0 && rng() < dt * .5) {
                const back = SAME.find(x => clearAhead(x, r.z, look, .9, r));
                if (back !== undefined) {
                    r.laneT = back + R(-.8, .8);
                    r.cool = 1.2;
                }
            }
            else if (!blk && r.cool <= 0 && rng() < dt * .12) {
                r.laneT = clamp(r.laneT + R(-2, 2), -(H - 1), H - 1);
                r.cool = 1.5;
            }
        }
        r.lastBlk = !!blk;
        if (want < r.v - .5)
            r.v = damp(r.v, want, 2.4, dt);
        else
            r.v = Math.max(0, Math.min(want, r.v + r.acc * (r.nitroOn ? 1.7 : 1) * launchF(r.v / rtop) * (1 - (r.v / rtop) ** 2) * dt - (.35 + r.v * .006) * dt));
        const px = r.x, steer = r.distract > 0 ? .25 : 1;
        r.x = clamp(r.x + clamp(r.laneT - r.x, -8 * dt * steer, 8 * dt * steer), -(H - .35), H - .35);
        r.lat = (r.x - px) / Math.max(dt, 1e-4);
        r.z -= r.v * dt;
        const u = r.u;
        place(r.obj, r.x, 0, r.z, -Math.atan2(r.lat, Math.max(r.v, 6)) * .9);
        u.shell.rotation.z = -clamp(r.lat / 12, -1, 1) * .5;
        for (const w of u.wheels)
            w.rotation.x -= r.v * dt / u.wr;
        stepAnim(r, u.rider, dt);
        r.lab.visible = camera.position.distanceToSquared(r.obj.position) > 64;
        if (r.bal > 0) {
            r.bal -= .45 * (.5 + r.skill) * dt;
            r.x = clamp(r.x + r.balDir * r.bal * 2.6 * dt, -(H - .35), H - .35);
            u.shell.rotation.z += r.balDir * r.bal * .38 + Math.sin(clockT * 17 + i) * r.bal * .16;
            if (r.bal >= 1) {
                r.bal = 0;
                riderFall(r, r.balDir);
                return;
            }
        }
        r.atkCD -= dt;
        if (r.atkCD <= 0 && S.count <= 0 && !r.done) {
            const list = fighters().filter(f => !f.e.cop);
            if (!P.crashed && VEH[S.drive].kind === 'bike' && P.invuln <= 0)
                list.push({ e: P, x: P.x, z: P.z });
            const tg = pickTarget(r.x, r.z, r, list);
            if (tg && rng() < dt * r.aggr * (tg.e === P ? 2 : 1.1)) {
                const side = Math.sign(tg.x - r.x), kind = Math.abs(tg.x - r.x) > 1.3 ? 'kick' : 'punch';
                riderAnim(r, side, kind);
                NET.lastKind = kind;
                NET.aiAtk = tg.e.peer ? r.idx : undefined;
                hitEnt(tg.e, kind === 'kick' ? .42 : .32, side);
                r.atkCD = R(1.4, 2.8) / r.aggr;
                if (tg.e === P)
                    pop(`${r.n} ${kind === 'kick' ? 'kicked' : 'punched'} you!`, 'bad');
            }
        }
        if (S.count > 0)
            return;
        // hit traffic
        for (const t of traffic) {
            if (Math.abs(t.z - r.z) < t.hl + u.hl - .1 && Math.abs(t.x - r.x) < t.hw + u.hw - .1) {
                const rel = Math.abs(-r.v - (t.dead ? 0 : t.dir * t.v)) + Math.abs(r.lat) * .4;
                if (rel > 9) {
                    riderFall(r, Math.sign(r.x - t.x) || 1);
                    t.v *= .85;
                    break;
                }
                r.v = Math.min(r.v, t.dir < 0 && !t.dead ? t.v * .9 : 0);
                r.z = t.z + (r.z > t.z ? 1 : -1) * (t.hl + u.hl);
                break;
            }
        }
        if (r.fall)
            return;
        // hit other riders
        for (let j = i + 1; j < RACE.riders.length; j++) {
            const o = RACE.riders[j];
            if (o.fall || o.out)
                continue;
            if (Math.abs(o.x - r.x) < .8 && Math.abs(o.z - r.z) < 1.9) {
                const rel = Math.abs(r.v - o.v) + Math.abs(r.lat - o.lat) * .25, back = r.z > o.z ? r : o, front = back === r ? o : r;
                if (rel > 9 && RACE.t > 3) {
                    riderFall(back, Math.sign(back.x - front.x) || 1);
                    if (rng() < .4)
                        riderFall(front, Math.sign(front.x - back.x) || 1);
                }
                else {
                    const sx = Math.sign(r.x - o.x) || 1;
                    r.x += sx * .25;
                    o.x -= sx * .25;
                    r.laneT += sx * .6;
                    o.laneT -= sx * .6;
                    back.v *= .97;
                    sparks((r.x + o.x) / 2, .5, (r.z + o.z) / 2, 3);
                }
            }
        }
        if (r.fall)
            return;
        // hit the player
        if (!P.crashed && S.drive !== 'foot' && P.invuln <= 0) {
            const pu = P.obj.userData;
            if (Math.abs(P.x - r.x) < pu.hw + u.hw - .05 && Math.abs(P.z - r.z) < pu.hl + u.hl - .1) {
                const rel = Math.abs(r.v - P.speed) + Math.abs(r.lat - P.lat) * .5;
                if (rel > 7) {
                    const pBack = P.z > r.z;
                    if (pBack) {
                        playerFall(P.lat, -P.speed, Math.sign(P.x - r.x) || 1, `You rear-ended ${r.n}!`);
                        if (rng() < .4)
                            riderFall(r, Math.sign(r.x - P.x) || 1);
                    }
                    else {
                        riderFall(r, Math.sign(r.x - P.x) || 1);
                        if (rng() < .3)
                            playerFall(P.lat, -P.speed, Math.sign(P.x - r.x) || 1, `${r.n} took you out!`);
                    }
                }
                else {
                    const sx = Math.sign(P.x - r.x) || 1;
                    P.x += sx * .3;
                    P.lat += sx * 2;
                    r.x -= sx * .3;
                    r.laneT -= sx * .8;
                    trauma = Math.min(1, trauma + .12);
                    sparks((P.x + r.x) / 2, .5, P.z, 4);
                }
            }
        }
    }
    /* ---------- laps: crossing the line carries you back to the start of the same stretch ---------- */
    function newLeadLap(k) { if (k <= RACE.leadLap)
        return; RACE.leadLap = k; for (const c of RACE.cps) {
        c.taken = false;
        c.g.visible = true;
    } }
    function lapFlash(text) {
        let f = $('#lapFlash');
        if (!f) {
            f = document.createElement('div');
            f.id = 'lapFlash';
            document.body.append(f);
        }
        f.style.transition = 'none';
        f.style.opacity = 1;
        requestAnimationFrame(() => { f.style.transition = 'opacity .6s'; f.style.opacity = 0; });
        $('#center').className = '';
        $('#center').innerHTML = text;
        setTimeout(() => { if (!P.crashed && $('#center').innerHTML === text)
            $('#center').innerHTML = ''; }, 1400);
    }
    function riderLap(r) { r.lap++; r.z += RACE.L; for (const c of police)
        if (c.tgt === r && Math.abs(c.z - (r.z - RACE.L)) < 500)
            c.z += RACE.L; newLeadLap(r.lap); }
    function playerLap() {
        P.lap++;
        P.z += RACE.L;
        focusZ = P.z;
        for (const c of police)
            if (!c.tgt && !c.dead)
                c.z += RACE.L;
        for (const t of traffic)
            if (t.z > P.z - 700 && t.z < P.z + 80)
                spawnT(t, P.z - 760, P.z - 420, LANES);
            else if (Math.abs(t.z - P.z) < 900)
                spawnT(t, P.z - 760, P.z - 300, LANES);
        updateWorld(true);
        newLeadLap(P.lap);
        beep(1046, .25);
        lapFlash(P.lap === RACE.laps - 1 ? `FINAL LAP<small>Lap ${P.lap + 1} of ${RACE.laps}</small>` : `LAP ${P.lap + 1}<small>of ${RACE.laps}</small>`);
    }
    const totS = e => raceS(e.z);
    /* run over a rider lying on the road or walking back to their bike: they go flying again */
    function knockFig(e, vx, vz, byName) {
        if (e.puppet && e.fall) {
            if ((e.fall.hitCD || 0) > 0)
                return false;
            e.fall.hitCD = .8;
            netSend({ t: 'hit', to: 'ai:' + e.idx, amt: 0, dir: Math.sign(vx) || 1, k: 'runover' });
            return true;
        }
        const f = e.fall;
        if (!f || (f.hitCD || 0) > 0)
            return false;
        f.hitCD = .7;
        const side = Math.sign(f.fx - f.bx) || (rng() < .5 ? -1 : 1);
        f.st = 'fly';
        f.t = 0;
        f.lt = 0;
        f.fy = Math.max(f.fy, .4);
        f.fvx = vx * .4 + side * R(3, 6);
        f.fvy = R(5, 8);
        f.fvz = vz * 1.05 - R(2, 5);
        f.ax = R(-12, -6);
        f.az = R(-8, 8);
        sfx(.35, 700, 90, .55);
        sparks(f.fx, .6, f.fz, 6);
        if (e === P) {
            trauma = Math.min(1, trauma + .5);
            playerHitVO();
            pop(`${byName} ran you over!`, 'bad');
        }
        else {
            playerHitVO({ x: f.fx, z: f.fz });
            if (Math.abs(f.fz - P.z) < 150)
                pop(byName === S.name ? `You ran over ${e.n}!` : `${byName} ran over ${e.n}!`);
        }
        return true;
    }
    function runOverChecks(dt) {
        const downs = RACE.riders.filter(r => r.fall && !r.out);
        if (P.fall)
            downs.push(P);
        for (const e of downs) {
            const f = e.fall;
            f.hitCD = (f.hitCD || 0) - dt;
            if (f.fy > .9)
                continue;
            if (e !== P && !P.crashed && S.drive !== 'foot' && Math.abs(P.speed) > 6 && Math.abs(P.x - f.fx) < .75 && Math.abs(P.z - f.fz) < 1.3) {
                if (knockFig(e, P.lat, -P.speed, S.name)) {
                    P.speed *= .9;
                    P.bal = Math.min(.9, (P.bal || 0) + .25);
                    P.balDir = Math.sign(P.x - f.fx) || 1;
                }
                continue;
            }
            for (const r of RACE.riders) {
                if (r === e || r.fall || r.out || r.puppet || r.v < 6)
                    continue;
                if (Math.abs(r.x - f.fx) < .75 && Math.abs(r.z - f.fz) < 1.3) {
                    if (knockFig(e, r.lat, -r.v, r.n)) {
                        r.v *= .9;
                        r.bal = Math.min(.9, (r.bal || 0) + .25);
                        r.balDir = Math.sign(r.x - f.fx) || 1;
                    }
                    break;
                }
            }
        }
    }
    function takePackages(ps, dt) {
        for (const c of RACE.cps) {
            c.ring.rotation.y += dt * 2;
            if (c.taken)
                continue;
            if (!P.crashed && S.drive !== 'foot' && Math.abs(ps - c.s) < 2.5 && Math.abs(P.x - c.x) < 2.3) {
                if (NET.inRace && RACE.on) {
                    if (!c.claim) {
                        c.claim = true;
                        netSend({ t: 'pkg', i: RACE.cps.indexOf(c) });
                    }
                    continue;
                }
                c.taken = true;
                c.g.visible = false;
                pkgReward();
            }
        }
    }
    /* free roam (Highway Rush): the same road rules, streamed endlessly, no rival riders */
    function startRoam() {
        ROAM.on = true;
        ROAM.recorded = false;
        RACE.z0 = P.z;
        RACE.xw.length = 0;
        RACE.cps.length = 0;
        RACE.taken = 0;
        ROAM.signs.length = 0;
        ROAM.xwTo = 60;
        ROAM.cpTo = 250;
        ROAM.signTo = 0;
        P.speedMul = 1;
        S.heat = 0;
        for (const [c, g] of chunks) {
            disposeObj(g);
            chunks.delete(c);
        }
    }
    function roamCut(fromS) {
        for (let i = RACE.xw.length - 1; i >= 0; i--) {
            const x = RACE.xw[i];
            if (x.s > fromS) {
                for (const p of x.peds)
                    scene.remove(p.f);
                if (x.g)
                    disposeObj(x.g);
                RACE.xw.splice(i, 1);
            }
        }
        for (let i = RACE.cps.length - 1; i >= 0; i--) {
            const c = RACE.cps[i];
            if (c.s > fromS) {
                disposeObj(c.g);
                RACE.cps.splice(i, 1);
            }
        }
        for (let i = ROAM.signs.length - 1; i >= 0; i--) {
            const g = ROAM.signs[i];
            if (g.userData.s > fromS) {
                disposeObj(g);
                ROAM.signs.splice(i, 1);
            }
        }
        ROAM.xwTo = Math.min(ROAM.xwTo, fromS);
        ROAM.cpTo = Math.min(ROAM.cpTo, fromS);
        ROAM.signTo = Math.min(ROAM.signTo, fromS);
    }
    function updateRoam(dt) {
        if (!ROAM.on || S.mode !== 'play')
            return;
        const ps = raceS(P.crashed && P.fall ? P.fall.fz : P.z);
        while (ROAM.xwTo < ps + 900) {
            const s = ROAM.xwTo + R(120, 175);
            ROAM.xwTo = s;
            if (inTown(s) && inTown(s - 110) && inTown(s + 70)) {
                const g = makeZebraG(s);
                RACE.xw.push({ s, g, peds: [], next: R(0, 2), busy: false });
            }
        }
        if (S.map !== 'city')
            while (ROAM.signTo < ps + 900) {
                const k = Math.floor(ROAM.signTo / ROAM_ZONE), zs = k * ROAM_ZONE + ROAM_TOWN - 40;
                if (zs > ROAM.signTo && zs < ps + 900) {
                    const g = raceSignG(zs, 'ENTERING TOWN · WATCH FOR PEDESTRIANS');
                    g.userData.s = zs;
                    ROAM.signs.push(g);
                }
                ROAM.signTo = (k + 1) * ROAM_ZONE;
            }
        while (ROAM.cpTo < ps + 900) {
            const s = ROAM.cpTo + R(700, 1200);
            ROAM.cpTo = s;
            RACE.cps.push(makeCheckpoint(s, pick([SAME[SAME.length - 1], ONC[ONC.length - 1]])));
        }
        for (let i = RACE.xw.length - 1; i >= 0; i--) {
            const x = RACE.xw[i];
            if (x.s < ps - 250) {
                for (const p of x.peds)
                    scene.remove(p.f);
                if (x.g)
                    disposeObj(x.g);
                RACE.xw.splice(i, 1);
            }
        }
        for (let i = RACE.cps.length - 1; i >= 0; i--) {
            const c = RACE.cps[i];
            if (c.s < ps - 150) {
                disposeObj(c.g);
                RACE.cps.splice(i, 1);
            }
        }
        for (let i = ROAM.signs.length - 1; i >= 0; i--) {
            const g = ROAM.signs[i];
            if (g.userData.s < ps - 200) {
                disposeObj(g);
                ROAM.signs.splice(i, 1);
            }
        }
        takePackages(raceS(P.z), dt);
        updatePeds(dt);
    }
    function updateRace(dt) {
        if (!RACE.on)
            return;
        if (S.count <= 0)
            RACE.t += dt;
        buildObs();
        RACE.riders.forEach((r, i) => { if (!r.out && !r.puppet)
            updateRider(r, i, dt); });
        runOverChecks(dt);
        updatePeds(dt);
        const ps = raceS(P.z);
        takePackages(ps, dt);
        for (const c of RACE.cps) {
            if (c.taken)
                continue;
            if (false) {
                S.heat = (S.heat || 0) + 1;
                S.cash += 600;
                S.wanted = Math.min(maxW(), Math.ceil(S.wanted) + 1);
                beep(880, .2);
                pop(`Package delivered · bike +6% top speed · +$600 · +1 star`, 'bad');
                continue;
            }
            for (const r of RACE.riders) {
                if (r.fall || r.out || r.puppet)
                    continue;
                if (Math.abs(raceS(r.z) - c.s) < 2.5 && Math.abs(r.x - c.x) < 2.3) {
                    if (NET.inRace) {
                        if (!c.claimAI) {
                            c.claimAI = true;
                            netSend({ t: 'pkg', i: RACE.cps.indexOf(c), ai: r.idx });
                        }
                        break;
                    }
                    c.taken = true;
                    c.g.visible = false;
                    r.speedMul += .06;
                    pop(`${r.n} grabbed the package · their bike is faster`, 'bad');
                    riderStar(r, 'illegal package');
                    break;
                }
            }
        }
        {
            const pl = Math.min(RACE.laps - 1, Math.floor(Math.max(0, ps) / RACE.L));
            if (pl > P.lap && !RACE.pdone) {
                P.lap = pl;
                beep(1046, .2);
                pop(pl === RACE.laps - 1 ? `Final lap · ${pl + 1}/${RACE.laps}` : `Lap ${pl + 1}/${RACE.laps}`);
            }
        }
        if (!RACE.pdone && ps >= RACE.L * RACE.laps && !P.crashed) {
            RACE.pdone = true;
            RACE.ptime = RACE.t;
            S.done = true;
            const pos = 1 + RACE.riders.filter(r => r.done).length + [...NET.peers.values()].filter(p => p.done).length;
            if (NET.inRace)
                netSend({ t: 'fin', time: RACE.ptime });
            recordRun({ mode: 'race', online: !!RACE.online, laps: RACE.laps, place: pos, of: 1 + RACE.riders.length + NET.peers.size, time: +RACE.ptime.toFixed(2), cash: S.cash });
            const pay = [3000, 2200, 1600, 1200, 900, 700, 500, 400, 300][pos - 1] || 300;
            S.cash += pay;
            RACE.pay = pay;
            S.wanted = 0;
            clearPolice();
            finishFX(pos, pay, RACE.ptime);
            beep(1046, .4);
            RACE.resT = 2.5;
        }
        if (RACE.resT > 0) {
            RACE.resT -= dt;
            if (RACE.resT <= 0)
                showRaceResults();
        }
        if (raceLocked() && P.speed < .5)
            P.speed = 0;
        if (RACE.res && !RACE.res.hidden) {
            RACE.rrT = (RACE.rrT || 0) - dt;
            if (RACE.rrT <= 0) {
                RACE.rrT = .5;
                renderRaceResults();
            }
        }
    }
    const fmtT = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
    function raceStandings() {
        const ent = [{ n: S.name, me: true, s: totS(P), done: RACE.pdone, time: RACE.ptime, down: P.crashed, out: RACE.busted }, ...[...NET.peers.values()].map(p => ({ n: p.n, s: p.s, done: p.done, time: p.time, down: p.fallen, out: p.out })), ...RACE.riders.map(r => ({ n: r.n + (r.wanted > 0 && !r.out ? ' ' + '★'.repeat(Math.ceil(r.wanted)) : ''), c: r.c, s: totS(r), done: r.done, time: r.time, down: !!r.fall, out: !!r.out }))];
        return ent.sort((a, b) => !!a.out !== !!b.out ? (a.out ? 1 : -1) : a.done && b.done ? a.time - b.time : a.done ? -1 : b.done ? 1 : b.s - a.s);
    }
    function showRaceResults() { let el = $('#raceRes'); if (!el) {
        el = document.createElement('div');
        el.id = 'raceRes';
        el.innerHTML = '<h2></h2><ol></ol><div class="rr"><button id="rrAgain">Race again</button><button id="rrMenu">Menu</button></div>';
        document.body.append(el);
        el.querySelector('#rrAgain').onclick = () => { if (NET.on) {
            toMenu(true);
            $('#lobby').hidden = false;
            lbShow(true);
            renderLobby();
        }
        else {
            endRace();
            startRace();
        } };
        el.querySelector('#rrMenu').onclick = () => { if (NET.on)
            netLeave(); toMenu(); };
    } el.querySelector('#rrAgain').textContent = NET.on ? 'Back to lobby' : 'Race again'; el.hidden = false; RACE.res = el; renderRaceResults(); }
    function renderRaceResults() {
        const el = RACE.res, st = raceStandings();
        el.querySelector('h2').textContent = RACE.over || 'Race results';
        el.querySelector('ol').innerHTML = st.map((e, i) => `<li class="${e.me ? 'me' : ''}"><span>${i + 1}. ${e.n}</span><span>${e.out ? 'ARRESTED' : e.done ? fmtT(e.time) : e.down ? 'down' : Math.round(Math.max(0, RACE.L * RACE.laps - e.s)) + ' m to go'}</span></li>`).join('');
    }
    function endRace() {
        hideFinishFX();
        recordHighway();
        ROAM.on = false;
        ROAM.signs.length = 0;
        clearPeers();
        if (!RACE.on && !RACE.objs.length)
            return;
        for (const r of RACE.riders) {
            scene.remove(r.obj);
            if (r.fall)
                scene.remove(r.fall.fig);
            if (r.fig)
                scene.remove(r.fig);
        }
        RACE.riders.length = 0;
        for (const o of RACE.objs)
            disposeObj(o);
        RACE.objs.length = 0;
        for (const x of RACE.xw)
            for (const p of x.peds)
                scene.remove(p.f);
        RACE.xw.length = 0;
        RACE.cps.length = 0;
        if (P.fall) {
            scene.remove(P.fall.fig);
            P.fall = null;
        }
        RACE.on = false;
        if (RACE.res)
            RACE.res.hidden = true;
        for (const [c, g] of chunks) {
            disposeObj(g);
            chunks.delete(c);
        }
        if (RACE.prevVeh) {
            S.veh = RACE.prevVeh;
            RACE.prevVeh = null;
            if (lanesFor(S.veh) !== RW.lanes) {
                buildEnv(S.map);
                applyAtmos();
            }
        }
    }
    function startRace(online) {
        online = online === true && NET.inRace;
        S.name = ($('#name').value || 'Player 1').trim().slice(0, 14) || 'Player 1';
        saveSettings();
        audioInit();
        endRace();
        RACE.prevVeh = S.veh;
        if (VEH[S.veh].kind !== 'bike')
            S.veh = 'bike';
        for (const J of JN)
            dropJunction(J);
        JN.length = 0;
        RACE.on = true;
        RACE.online = online;
        WORLD_SEED = online ? NET.seed : 0;
        if (online || lanesFor(S.veh) !== RW.lanes) {
            buildEnv(S.map);
            applyAtmos();
        }
        WORLD_SEED = 0;
        $('#menu').hidden = true;
        $('#hud').hidden = false;
        $('#pause').hidden = true;
        $('#touch').hidden = !coarse;
        S.mode = 'play';
        P.z = Math.round(focusZ);
        focusZ = P.z;
        makePlayer();
        resetPlayer();
        clearPolice();
        ZONE.clear();
        S.wanted = 0;
        S.heat = 0;
        S.cash = 0;
        MIS.state = 'idle';
        clearMarkers();
        makeBots(0);
        RACE.z0 = P.z;
        RACE.t = 0;
        RACE.busted = false;
        RACE.laps = S.laps || 3;
        RACE.leadLap = 0;
        P.lap = 0;
        P.speedMul = 1;
        P.nitro = 1;
        RACE.pdone = false;
        RACE.ptime = 0;
        RACE.taken = 0;
        RACE.resT = 0;
        RACE.over = null;
        RACE.town = S.map === 'city' ? 0 : Math.round(RACE.L * .48);
        for (const [c, g] of chunks) {
            disposeObj(g);
            chunks.delete(c);
        }
        if (online)
            seed = (NET.seed * 7 + 13) | 0;
        raceGantry(-2, 'START', false);
        for (let k = 0; k < RACE.laps; k++) {
            const b = k * RACE.L;
            if (k)
                raceGantry(b, `LAP ${k + 1}`, false);
            if (RACE.town > 0)
                raceSign(b + RACE.town - 40, 'ENTERING TOWN · WATCH FOR PEDESTRIANS');
            for (let s = b + RACE.town + 110; s < b + RACE.L - 70; s += R(120, 175)) {
                makeZebra(s);
                RACE.xw.push({ s, peds: [], next: R(0, 2), busy: false });
            }
            for (const f of [.26, .55, .8]) {
                const s = Math.round(b + RACE.L * f), x = pick([SAME[SAME.length - 1], ONC[ONC.length - 1]]);
                RACE.cps.push(makeCheckpoint(s, x));
            }
        }
        raceGantry(RACE.L * RACE.laps, 'FINISH', true);
        if (online) {
            const g = NET.grid, me = Math.max(0, g.indexOf(NET.id));
            P.x = SLOTS9[me][0];
            P.z = RACE.z0 + SLOTS9[me][1];
            focusZ = P.z;
            clearPeers();
            g.forEach((id, k) => { if (id !== NET.id)
                makePeer(id, SLOTS9[k][0], RACE.z0 + SLOTS9[k][1]); });
            RACE.riders = SLOTS9.slice(g.length).map(([x, dz], i) => makeRider(i, x, RACE.z0 + dz));
            RACE.riders.forEach((r, i) => { r.idx = i; r.react = R(.05, .45); r.distract = -3; r.puppet = !NET.isHost; });
        }
        else {
            P.x = 3.6;
            const slots = [[1.3, 0], [5.9, 0], [1.3, 8], [3.6, 8], [5.9, 8], [1.3, 16], [3.6, 16], [5.9, 16]];
            RACE.riders = slots.map(([x, dz], i) => makeRider(i, x, RACE.z0 + dz));
            RACE.riders.forEach((r, i) => { r.idx = i; r.react = R(.05, .45); r.distract = -3; });
        }
        initTraffic();
        for (const t of traffic)
            if (t.z > RACE.z0 - 260 && t.z < RACE.z0 + 60)
                spawnT(t, RACE.z0 - 900, RACE.z0 - 320, LANES);
        S.count = 3;
        lastBeep = 4;
        camX = P.x;
        $('#hint').style.opacity = 0;
        setTimeout(() => pop(online ? `Online race · ${NET.grid.length} riders + ${RACE.riders.length} AI · ${RACE.laps} laps` : `${RACE.laps} laps · race 8 rivals · X = punch/kick · Space + steer = drift · packages = faster bike + 1 star`), 400);
    }
    /* ---------- saved player profile & history (browser storage) ---------- */
    const PROF_KEY = 'hr-profile-v1';
    function profile() {
        let p = null;
        try {
            p = JSON.parse(localStorage.getItem(PROF_KEY) || 'null');
        }
        catch (e) { }
        return p || { created: Date.now(), name: S.name, races: 0, wins: 0, podiums: 0, busted: 0, online: 0, bestTimes: {}, highwayBest: 0, highwayRuns: 0, bestDist: 0, totalCash: 0, history: [] };
    }
    function saveProfile(p) { try {
        localStorage.setItem(PROF_KEY, JSON.stringify(p));
    }
    catch (e) { } }
    function recordRun(e) {
        const p = profile();
        p.name = S.name;
        e.date = Date.now();
        e.name = S.name;
        e.map = S.map;
        if (e.mode === 'race') {
            p.races++;
            if (e.online)
                p.online++;
            if (e.result === 'busted')
                p.busted++;
            else {
                if (e.place === 1)
                    p.wins++;
                if (e.place <= 3)
                    p.podiums++;
                const k = e.laps + '';
                if (!p.bestTimes[k] || e.time < p.bestTimes[k])
                    p.bestTimes[k] = e.time;
            }
        }
        else {
            p.highwayRuns++;
            p.highwayBest = Math.max(p.highwayBest, e.score | 0);
            p.bestDist = Math.max(p.bestDist, e.dist || 0);
        }
        p.totalCash += Math.max(0, e.cash | 0);
        p.history.unshift(e);
        p.history.length = Math.min(p.history.length, 50);
        saveProfile(p);
        profileUI();
    }
    function recordHighway() { if (!ROAM.on || S.mode === 'menu' || P.score < 5 || ROAM.recorded)
        return; ROAM.recorded = true; recordRun({ mode: 'highway', score: Math.round(P.score), dist: +(P.dist / 1000).toFixed(2), cash: S.cash, stars: Math.ceil(S.wanted) }); }
    function profileUI() {
        const el = $('#profileBox');
        if (!el)
            return;
        const p = profile();
        const bt = p.bestTimes['3'];
        el.innerHTML = `<span>Best highway score <b>${(p.highwayBest || 0).toLocaleString()}</b></span><span>Races <b>${p.races}</b> · wins <b>${p.wins}</b></span>${bt ? `<span>Best 3-lap <b>${fmtT(bt)}</b></span>` : ''}${location.pathname === '/play' ? '<a href="/scores">My scores ›</a>' : ''}`;
    }
    addEventListener('pagehide', recordHighway);
    /* ---------- online multiplayer: road race rooms on the Java server ---------- */
    const NET = { ws: null, on: false, id: null, code: '', host: null, isHost: false, inRace: false, peers: new Map(), names: {}, seed: 0, sendT: 0, aiT: 0, avail: false, lobby: null, lastKind: 'punch', over: false };
    const SLOTS9 = [[3.6, 0], [1.3, 0], [5.9, 0], [1.3, 8], [3.6, 8], [5.9, 8], [1.3, 16], [3.6, 16], [5.9, 16]];
    const KINDS = ['', 'punch', 'kick', 'baton'];
    // Native app (Capacitor) sets window.HR_SERVER to the deployed server so the online calls reach it;
    // on the web it is unset, so these stay same-origin and web behaviour is unchanged.
    const HR_SRV = (typeof window !== 'undefined' && window.HR_SERVER) || '';
    (async () => { if (!HR_SRV && !location.protocol.startsWith('http'))
        return; try {
        const r = await fetch((HR_SRV || '') + '/api/health', { cache: 'no-store' });
        NET.avail = r.ok && (await r.text()).includes('ok');
    }
    catch (e) { } modeUI(); })();
    function netConnect() {
        return new Promise((res, rej) => {
            if (NET.ws && NET.ws.readyState === 1)
                return res();
            const wsBase = HR_SRV ? HR_SRV.replace(/^http/, 'ws') : ((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
            const ws = new WebSocket(wsBase + '/ws/race');
            NET.ws = ws;
            let opened = false;
            ws.onopen = () => { opened = true; res(); };
            ws.onerror = () => { if (!opened)
                rej(new Error('Could not reach the race server.')); };
            ws.onclose = () => { if (NET.ws === ws)
                netClosed(); };
            ws.onmessage = e => { let m; try {
                m = JSON.parse(e.data);
            }
            catch (x) {
                return;
            } netMsg(m); };
        });
    }
    function netSend(m) { if (NET.ws && NET.ws.readyState === 1)
        NET.ws.send(JSON.stringify(m)); }
    function netClosed() {
        const was = NET.inRace;
        NET.on = false;
        NET.ws = null;
        NET.inRace = false;
        NET.lobby = null;
        if (was && RACE.on) {
            takeOverAI();
            clearPeers();
            pop('Connection lost · racing on offline', 'bad');
        }
        lbShow(false);
        $('#lbErr').textContent = was ? '' : 'Disconnected from the race server.';
    }
    function netLeave() { netSend({ t: 'leave' }); const ws = NET.ws; NET.ws = null; NET.on = false; NET.inRace = false; NET.lobby = null; try {
        ws && ws.close();
    }
    catch (e) { } }
    async function netJoin(mode, code) {
        $('#lbErr').textContent = 'Connecting…';
        try {
            await netConnect();
        }
        catch (e) {
            $('#lbErr').textContent = e.message + ' Try again in a moment.';
            return;
        }
        S.name = ($('#name').value || 'Player 1').trim().slice(0, 14) || 'Player 1';
        saveSettings();
        netSend({ t: 'join', mode, code, name: S.name, map: S.map, laps: S.laps || 3 });
    }
    function netMsg(m) {
        switch (m.t) {
            case 'hello':
                NET.id = m.id;
                break;
            case 'joined':
                NET.on = true;
                NET.id = m.you || NET.id; /* falls through */
            case 'lobby':
                NET.lobby = m;
                NET.code = m.code;
                NET.host = m.host;
                NET.isHost = m.host === NET.id;
                $('#lbErr').textContent = '';
                lbShow(true);
                renderLobby();
                break;
            case 'host':
                NET.host = m.id;
                NET.isHost = m.id === NET.id;
                if (NET.isHost && NET.inRace) {
                    takeOverAI();
                    pop('You are now running the AI riders');
                }
                renderLobby();
                break;
            case 'left':
                removePeer(m.id);
                if (NET.inRace && NET.names[m.id])
                    pop(`${NET.names[m.id].name} left the race`);
                break;
            case 'go':
                netGo(m);
                break;
            case 'snap':
                netSnap(m);
                break;
            case 'hit':
                netHit(m);
                break;
            case 'pkg':
                netPkg(m);
                break;
            case 'fin': {
                const p = NET.peers.get(m.id);
                if (p) {
                    p.done = true;
                    p.time = m.time;
                    pop(`${p.n} finished · ${fmtT(m.time)}`);
                }
                break;
            }
            case 'bust': {
                const p = NET.peers.get(m.id);
                if (p) {
                    p.out = true;
                    pop(`${p.n} was busted`);
                }
                break;
            }
            case 'res':
                NET.inRace = false;
                NET.over = true;
                if (RACE.on) {
                    if (!RACE.pdone && !RACE.busted) {
                        RACE.over = 'Race over';
                    }
                    if (!RACE.res || RACE.res.hidden)
                        showRaceResults();
                }
                break;
            case 'error':
                lbShow(!!NET.lobby);
                $('#lbErr').textContent = m.msg;
                $('#lobby').hidden = false;
                break;
        }
    }
    function lbShow(inRoom) { $('#lbJoin').hidden = inRoom; $('#lbRoom').hidden = !inRoom; $('#lbLeave').textContent = inRoom ? 'Leave race' : 'Back'; }
    function renderLobby() {
        const m = NET.lobby;
        if (!m)
            return;
        $('#lbCodeShow').textContent = m.code;
        $('#lbPlayers').innerHTML = m.players.map(p => `<li><i style="background:${hexCss(p.color)}"></i>${p.name.replace(/[<>&]/g, '')}${p.id === m.host ? ' <em>host</em>' : ''}${p.id === NET.id ? ' <em>you</em>' : ''}</li>`).join('') + `<li class="ai">+ ${m.seats - m.players.length} AI riders fill the empty seats</li>`;
        const cfg = $('#lbCfg');
        cfg.innerHTML = '';
        const host = NET.isHost && m.state === 'lobby';
        const row = (label, items, cur, set) => { const d = document.createElement('div'); d.className = 'lbCfgRow'; d.innerHTML = `<b>${label}</b>`; for (const [k, l] of items) {
            const b = document.createElement('button');
            b.className = 'chip';
            b.textContent = l;
            b.setAttribute('aria-pressed', k === cur);
            b.disabled = !host;
            b.onclick = () => set(k);
            d.append(b);
        } cfg.append(d); };
        row('Map', Object.keys(MAPS).map(k => [k, MAPS[k].name]), m.map, k => netSend({ t: 'cfg', map: k }));
        row('Laps', [[3, '3 laps'], [5, '5 laps']], m.laps, k => netSend({ t: 'cfg', laps: k }));
        $('#lbStart').hidden = !host;
        $('#lbNote').textContent = m.state !== 'lobby' ? 'A race is running in this room. You will join the next one.' : NET.isHost ? 'You are the host. Start whenever you are ready.' : 'Waiting for the host to start the race…';
    }
    function netGo(m) {
        NET.inRace = true;
        NET.over = false;
        NET.seed = m.seed | 0;
        NET.isHost = m.host === NET.id;
        NET.host = m.host;
        NET.grid = m.grid;
        NET.names = {};
        for (const p of m.players)
            NET.names[p.id] = p;
        $('#lobby').hidden = true;
        S.map = m.map;
        S.laps = m.laps;
        startRace(true);
    }
    /* peers = other real players, shown from server snapshots with ~110 ms interpolation */
    function makePeer(id, x, z) {
        const info = NET.names[id] || { name: 'Rider', color: 0xffffff }, obj = buildBike(info.color), u = obj.userData;
        u.rider.traverse(o => { if (o.isMesh && o.material.color && o.material.color.getHex() === 0x1d2a44)
            o.material = new THREE.MeshStandardMaterial({ color: info.color, roughness: .6 }); });
        const lab = labelSprite(info.name, hexCss(info.color));
        lab.position.y = 2.6;
        lab.scale.set(3.2, .8, 1);
        obj.add(lab);
        addGlows(obj, u.hw, u.hl, u.lightY);
        addHeadPool(obj, u);
        scene.add(obj);
        place(obj, x, 0, z, 0);
        const p = { peer: true, id, n: info.name, c: info.color, obj, u, lab, x, z, s: raceS(z), v: 0, lat: 0, buf: [], done: false, time: 0, out: false, fallen: false, fig: null, anim: null, roCD: 0, bx: x, bz: z };
        NET.peers.set(id, p);
        return p;
    }
    function removePeer(id) { const p = NET.peers.get(id); if (!p)
        return; scene.remove(p.obj); if (p.fig)
        scene.remove(p.fig); NET.peers.delete(id); }
    function clearPeers() { for (const id of [...NET.peers.keys()])
        removePeer(id); }
    function netSnap(m) {
        const now = performance.now();
        for (const row of m.p || []) {
            const id = row[0];
            if (id === NET.id)
                continue;
            let p = NET.peers.get(id);
            if (!p && NET.inRace && RACE.on)
                p = makePeer(id, row[1], RACE.z0 - row[2]);
            if (!p)
                continue;
            p.buf.push({ t: now, d: row.slice(1) });
            if (p.buf.length > 24)
                p.buf.shift();
        }
        if (m.ai && !NET.isHost && RACE.on)
            for (let i = 0; i < m.ai.length && i < RACE.riders.length; i++) {
                const r = RACE.riders[i];
                if (!r.puppet)
                    continue;
                r.buf = r.buf || [];
                r.buf.push({ t: now, d: m.ai[i] });
                if (r.buf.length > 24)
                    r.buf.shift();
            }
    }
    /* render peers NET_INTERP ms in the past so there is always a future sample to interpolate toward;
       this cushion must exceed the server's 50 ms broadcast tick plus internet jitter (esp. on a free host).
       when a packet is late (the newest sample is already older than render time), dead-reckon forward along
       the track at the last known speed for up to NET_EXTRAP ms instead of freezing then snapping. */
    const NET_INTERP = 150, NET_EXTRAP = 250;
    function sample(buf) {
        if (!buf || !buf.length)
            return null;
        const rt = performance.now() - NET_INTERP;
        const last = buf[buf.length - 1];
        if (rt >= last.t) {
            const ahead = Math.min(rt - last.t, NET_EXTRAP) / 1000, d = last.d.slice();
            d[1] = d[1] + d[2] * ahead;
            return d;
        }
        let a = buf[0], b = null;
        for (let k = buf.length - 1; k >= 0; k--) {
            if (buf[k].t <= rt) {
                a = buf[k];
                b = buf[k + 1] || null;
                break;
            }
        }
        if (!b)
            return a.d;
        const u = clamp((rt - a.t) / Math.max(1, b.t - a.t), 0, 1), d = a.d.slice();
        for (const k of [0, 1, 2, 3])
            d[k] = a.d[k] + (b.d[k] - a.d[k]) * u;
        return d;
    }
    /* d = [x, s, v, lat, flags, fx, fy, fs, bx, bs, roll, rx, ry, anim] ; flags 1 fallen 2 finished 4 busted/out 8 nitro */
    function renderRemote(e, d, dt) {
        const u = e.u, fallen = (d[4] & 1) !== 0;
        e.x = d[0];
        e.s = d[1];
        e.z = RACE.z0 - d[1];
        e.v = d[2];
        e.lat = d[3];
        if (fallen) {
            if (!e.fig) {
                e.fig = buildRider(e.c);
                e.fig.scale.setScalar(1.15);
                scene.add(e.fig);
            }
            u.rider.visible = false;
            e.bx = d[8];
            e.bz = RACE.z0 - d[9];
            place(e.obj, d[8], 0, RACE.z0 - d[9], .4 * Math.sign(d[10] || 1), 0);
            e.obj.rotation.z = d[10];
            place(e.fig, d[5], d[6] + .66, RACE.z0 - d[7], d[12], d[11]);
        }
        else {
            if (e.fig) {
                scene.remove(e.fig);
                e.fig = null;
            }
            u.rider.visible = true;
            // smooth the drawn position across sample boundaries / dead-reckoning hand-offs; snap on a big correction so it never rubber-bands
            if (e.dx === undefined || Math.abs(e.x - e.dx) > 8 || Math.abs(e.z - e.dz) > 8) {
                e.dx = e.x;
                e.dz = e.z;
            }
            else {
                e.dx = damp(e.dx, e.x, 18, dt);
                e.dz = damp(e.dz, e.z, 18, dt);
            }
            place(e.obj, e.dx, 0, e.dz, -Math.atan2(e.lat, Math.max(e.v, 6)) * .9);
            u.shell.rotation.z = -clamp(e.lat / 12, -1, 1) * .5;
            for (const w of u.wheels)
                w.rotation.x -= e.v * dt / u.wr;
        }
        const an = d[13] | 0;
        if (an && !e.anim)
            riderAnim(e, Math.sign(an), KINDS[Math.abs(an)] || 'punch');
        stepAnim(e, u.rider, dt);
        if (e.lab)
            e.lab.visible = camera.position.distanceToSquared(e.obj.position) > 64;
        return fallen;
    }
    function myState() {
        const f = P.fall, fl = (f ? 1 : 0) | (RACE.pdone ? 2 : 0) | (RACE.busted ? 4 : 0) | (P.nitroOn ? 8 : 0);
        const an = P.anim && P.anim.t < .12 ? (KINDS.indexOf(P.anim.kind) * P.anim.side) : 0;
        return f ? [P.x, raceS(P.z), P.speed, P.lat, fl, f.fx, f.fy, raceS(f.fz), f.bx, raceS(f.bz), f.roll, f.rx, f.ry, an] : [P.x, raceS(P.z), P.speed, P.lat, fl, 0, 0, 0, 0, 0, 0, 0, 0, an];
    }
    function aiState(r) {
        const f = r.fall, fl = (f ? 1 : 0) | (r.done ? 2 : 0) | (r.out ? 4 : 0) | (r.nitroOn ? 8 : 0), an = r.anim && r.anim.t < .12 ? (KINDS.indexOf(r.anim.kind) * r.anim.side) : 0;
        const b = f ? [r.x, raceS(r.z), r.v, r.lat, fl, f.fx, f.fy, raceS(f.fz), f.bx, raceS(f.bz), f.roll, f.rx, f.ry, an] : [r.x, raceS(r.z), r.v, r.lat, fl, 0, 0, 0, 0, 0, 0, 0, 0, an];
        return b.concat([r.time || 0, r.wanted || 0, r.speedMul || 1]);
    }
    function netFrame(dt) {
        if (!RACE.on || !NET.inRace && !NET.peers.size)
            return;
        NET.sendT -= dt;
        if (NET.inRace && NET.sendT <= 0) {
            NET.sendT = .05;
            netSend({ t: 's', d: myState() });
        }
        if (NET.isHost && NET.inRace) {
            NET.aiT -= dt;
            if (NET.aiT <= 0) {
                NET.aiT = .1;
                netSend({ t: 'ai', r: RACE.riders.map(aiState) });
            }
        }
        for (const p of NET.peers.values()) {
            const d = sample(p.buf);
            if (!d)
                continue;
            const fallen = renderRemote(p, d, dt);
            p.fallen = fallen;
            p.done = p.done || (d[4] & 2) !== 0;
            p.roCD -= dt;
            if (S.count > 0 || P.crashed || S.drive === 'foot' || P.invuln > 0)
                continue;
            const pu = P.obj.userData;
            if (fallen) {
                if (Math.abs(P.speed) > 6 && Math.abs(P.x - d[5]) < .75 && Math.abs(P.z - (RACE.z0 - d[7])) < 1.3 && p.roCD <= 0) {
                    p.roCD = .8;
                    netSend({ t: 'hit', to: p.id, amt: 0, dir: Math.sign(d[5] - P.x) || 1, k: 'runover' });
                    P.speed *= .9;
                    pop(`You ran over ${p.n}!`);
                }
                continue;
            }
            if (Math.abs(P.x - p.x) < pu.hw + .4 && Math.abs(P.z - p.z) < pu.hl + 1) {
                const rel = Math.abs(P.speed - p.v);
                if (rel > 7 && P.z > p.z) {
                    playerFall(P.lat, -P.speed, Math.sign(P.x - p.x) || 1, `You rear-ended ${p.n}!`);
                }
                else {
                    const sx = Math.sign(P.x - p.x) || 1;
                    P.x += sx * .3;
                    P.lat += sx * 2;
                    trauma = Math.min(1, trauma + .1);
                }
            }
        }
        for (const r of RACE.riders) {
            if (!r.puppet || r.out)
                continue;
            const d = sample(r.buf);
            if (!d)
                continue;
            if (d[4] & 4) {
                r.out = true;
                scene.remove(r.obj);
                if (r.fig)
                    scene.remove(r.fig);
                r.fall = null;
                continue;
            }
            const fallen = renderRemote(r, d, dt);
            r.done = (d[4] & 2) !== 0;
            r.time = d[14] || 0;
            r.wanted = d[15] || 0;
            r.speedMul = d[16] || 1;
            r.nitroOn = (d[4] & 8) !== 0;
            r.fall = fallen ? { puppet: true, st: 'remote', fx: d[5], fy: d[6], fz: RACE.z0 - d[7], bx: d[8], bz: RACE.z0 - d[9], fig: r.fig, hitCD: (r.fall && r.fall.hitCD) || 0 } : null;
        }
    }
    function netHit(m) {
        const who = (NET.peers.get(m.from) || {}).n || 'A rider';
        if (m.to === NET.id) {
            if (m.k === 'runover') {
                if (P.fall)
                    knockFig(P, m.dir * 3, -25, who);
                return;
            }
            if (P.crashed || S.drive === 'foot' || VEH[S.drive].kind !== 'bike')
                return;
            hitEnt(P, m.amt, m.dir, true);
            pop(m.ai !== undefined ? `${(RACE.riders[m.ai] || {}).n || 'A rider'} ${m.k === 'kick' ? 'kicked' : 'punched'} you!` : `${who} ${m.k === 'kick' ? 'kicked' : m.k === 'baton' ? 'hit' : 'punched'} you!`, 'bad');
            return;
        }
        if (typeof m.to === 'string' && m.to.startsWith('ai:') && NET.isHost) {
            const r = RACE.riders[+m.to.slice(3)];
            if (!r || r.out)
                return;
            if (m.k === 'runover') {
                if (r.fall)
                    knockFig(r, m.dir * 3, -25, who);
            }
            else if (!r.fall)
                hitEnt(r, m.amt, m.dir, true);
        }
    }
    function pkgReward() { RACE.taken++; P.speedMul = Math.min(1.6, (P.speedMul || 1) + .06); S.heat = (S.heat || 0) + 1; S.cash += 600; S.wanted = Math.min(maxW(), Math.ceil(S.wanted) + 1); beep(880, .2); pop(`Package delivered · bike +6% top speed · +$600 · +1 star`, 'bad'); }
    function netPkg(m) {
        const c = RACE.cps[m.i];
        if (!c)
            return;
        c.taken = true;
        c.g.visible = false;
        if (m.by === NET.id)
            pkgReward();
        else if (typeof m.by === 'string' && m.by.startsWith('ai:')) {
            const r = RACE.riders[+m.by.slice(3)];
            if (r) {
                if (NET.isHost) {
                    r.speedMul += .06;
                    riderStar(r, 'illegal package');
                }
                pop(`${r.n} grabbed the package · their bike is faster`, 'bad');
            }
        }
        else {
            const p = NET.peers.get(m.by);
            pop(`${p ? p.n : 'A rider'} grabbed the package · their bike is faster`, 'bad');
        }
    }
    function takeOverAI() { for (const r of RACE.riders) {
        if (!r.puppet)
            continue;
        r.puppet = false;
        if (r.fig) {
            scene.remove(r.fig);
            r.fig = null;
        }
        r.fall = null;
        if (!r.out) {
            r.u.rider.visible = true;
            r.obj.rotation.z = 0;
        }
        r.laneT = r.x;
        r.react = 0;
        r.distract = -3;
        r.cool = 0;
    } }
    /* ---------- run control ---------- */
    function resetPlayer() {
        P.x = S.mode === 'menu' ? SAME[SAME.length - 1] + .15 : 1.75;
        P.speed = 0;
        P.revHold = 0;
        P.lat = 0;
        P.nitro = 1;
        P.nitroEmpty = false;
        P.nitroOn = false;
        P.wasN = false;
        P.score = 0;
        P.dist = 0;
        P.crashed = false;
        P.invuln = 0;
        P.near = 0;
        P.crashes = 0;
        S.done = false;
        S.raceT = 0;
        P.yaw = 0;
        P.obj.rotation.set(0, 0, 0);
        place(P.obj, P.x, 0, P.z, 0);
        P.obj.userData.shell.rotation.set(0, 0, 0);
        P.obj.visible = true;
        P.driver.visible = false;
        if (P.obj.userData.rider)
            P.obj.userData.rider.visible = true;
    }
    function startRun() {
        endRace();
        S.name = ($('#name').value || 'Player 1').trim().slice(0, 14) || 'Player 1';
        saveSettings();
        audioInit();
        $('#menu').hidden = true;
        $('#hud').hidden = false;
        $('#pause').hidden = true;
        $('#touch').hidden = !coarse;
        $('#hint').style.opacity = 1;
        setTimeout(() => $('#hint').style.opacity = 0, 9000);
        S.mode = 'play';
        P.z = Math.round(focusZ);
        focusZ = P.z;
        makePlayer();
        resetPlayer();
        clearPolice();
        ZONE.clear();
        ZONE.nextZ = P.z - 700;
        S.wanted = 0;
        S.heat = 0;
        S.cash = 0;
        MIS.state = 'idle';
        MIS.nextZ = P.z - 350;
        clearMarkers();
        initTraffic();
        makeBots(0);
        startRoam();
        S.count = 3;
        lastBeep = 4;
        camX = P.x;
    }
    function toMenu(keepNet) { if (keepNet !== true && NET.on)
        netLeave(); endRace(); S.mode = 'menu'; ZONE.clear(); clearPolice(); clearMarkers(); S.wanted = 0; $('#hMission').hidden = true; $('#hPrompt').hidden = true; $('#menu').hidden = false; $('#hud').hidden = true; $('#pause').hidden = true; $('#touch').hidden = true; $('#speedfx').style.opacity = 0; makeBots(0); makePlayer(); resetPlayer(); initTraffic(); $('#center').innerHTML = ''; {
        const bz = $('#busted');
        if (bz) {
            bz.hidden = true;
            bz.className = '';
        }
    } if (typeof showSetup === 'function')
        showSetup(false); }
    function setPause(on) { if (on && S.mode !== 'play')
        return; S.mode = on ? 'paused' : 'play'; if (on) {
        renderPauseStats();
        const r = $('#resume');
        if (r)
            setTimeout(() => { try {
                r.focus({ preventScroll: true });
            }
            catch (e) { } }, 0);
    } $('#pause').hidden = !on; if (AUD.ctx) {
        on ? AUD.ctx.suspend().catch(() => { }) : AUD.ctx.resume().catch(() => { });
    } }
    // fill the pause card with this run's live stats so the player sees where they stand
    function renderPauseStats() {
        const el = $('#pStats');
        if (!el)
            return;
        const n = Math.ceil(S.wanted), mx = maxW(), lit = '★'.repeat(Math.min(n, mx)), dim = '★'.repeat(Math.max(0, mx - n));
        const tiles = [{ k: 'Score', v: Math.round(P.score).toLocaleString() }, { k: 'Cash', v: '$' + Math.max(0, Math.round(S.cash)).toLocaleString() }, { k: 'Distance', v: (P.dist / 1000).toFixed(2) + ' km' }, { k: 'Wanted', v: lit + (dim ? '<i>' + dim + '</i>' : ''), cls: ' class="stars"' }];
        el.innerHTML = tiles.map(t => `<div class="pstat"><b${t.cls || ''}>${t.v}</b><span>${t.k}</span></div>`).join('');
    }
    function toggleMute() { AUD.on = !AUD.on; const mb = $('#mute'); if (mb)
        mb.textContent = 'Sound: ' + (AUD.on ? 'on' : 'off'); applyVol(); }
    // master volume (0..1): drives the master gain, kept in sync across the setup and pause sliders; dragging up from zero un-mutes
    function applyVol() { if (AUD.master)
        AUD.master.gain.value = AUD.on ? .55 * S.vol : 0; const pc = Math.round(S.vol * 100); for (const id of ['vol', 'vol2']) {
        const el = $('#' + id);
        if (el && document.activeElement !== el)
            el.value = String(Math.round(S.vol * 100));
    } for (const id of ['volv', 'volv2']) {
        const el = $('#' + id);
        if (el)
            el.textContent = pc + '%';
    } const mb = $('#muteBtn2'); if (mb)
        mb.textContent = (AUD.on && S.vol > 0) ? '🔊' : '🔇'; }
    function setVol(v) { S.vol = Math.max(0, Math.min(1, v)); if (S.vol > 0 && !AUD.on) {
        AUD.on = true;
        const mb = $('#mute');
        if (mb)
            mb.textContent = 'Sound: on';
    } saveSettings(); applyVol(); }
    $('#start').onclick = () => S.gmode === 'fps' ? launchFPS('menu', S.arena, S.side) : S.gmode === 'race' ? (S.online && NET.avail ? openLobby() : startRace()) : startRun();
    // title screen ↔ setup screen (a clean game-style main menu: Play opens the setup, Back returns to the title)
    function showSetup(on) { const h = $('#homeScreen'), s = $('#setupScreen'); if (!h || !s)
        return; h.hidden = !!on; s.hidden = !on; $('#panel').scrollTop = 0; }
    if ($('#homePlay'))
        $('#homePlay').onclick = () => showSetup(true);
    if ($('#setupBack'))
        $('#setupBack').onclick = () => showSetup(false);
    function openLobby() { audioInit(); $('#lobby').hidden = false; lbShow(!!NET.lobby); $('#lbErr').textContent = ''; if (NET.lobby)
        renderLobby(); }
    $('#lbQuick').onclick = () => netJoin('quick');
    $('#lbCreate').onclick = () => netJoin('create');
    $('#lbJoinCode').onclick = () => { const c = $('#lbCode').value.trim().toUpperCase(); if (c.length < 5) {
        $('#lbErr').textContent = 'Enter the 5-character race code.';
        return;
    } netJoin('code', c); };
    $('#lbCode').addEventListener('keydown', e => { if (e.key === 'Enter')
        $('#lbJoinCode').click(); e.stopPropagation(); });
    $('#lbStart').onclick = () => netSend({ t: 'start' });
    $('#lbLeave').onclick = () => { if (NET.on)
        netLeave(); $('#lobby').hidden = true; lbShow(false); };
    profileUI();
    $('#resume').onclick = () => setPause(false);
    $('#restart').onclick = () => { setPause(false); if (RACE.on) {
        endRace();
        startRace();
    }
    else
        startRun(); };
    $('#tomenu').onclick = toMenu;
    if ($('#pview'))
        $('#pview').onclick = () => toggleView();
    /* ---------- mobile: landscape lock, rotate gate, collapsible leaderboard ---------- */
    let _oriPaused = false;
    function hrCheckOrientation() {
        if (!coarse)
            return;
        const portrait = innerHeight > innerWidth;
        document.body.classList.toggle('portrait', portrait);
        if (portrait && S.mode === 'play') {
            _oriPaused = true;
            setPause(true);
        }
        else if (!portrait && _oriPaused && S.mode === 'paused') {
            _oriPaused = false;
            setPause(false);
        }
    }
    if (coarse) {
        document.body.classList.add('mob');
        const hRc = $('#hRacers');
        if (hRc)
            hRc.classList.add('collapsed');
        const lbT = $('#lbToggle');
        if (lbT)
            lbT.onclick = () => { if (hRc) {
                hRc.classList.toggle('collapsed');
                lbT.classList.toggle('on', !hRc.classList.contains('collapsed'));
                hap(8);
            } };
        addEventListener('resize', hrCheckOrientation);
        addEventListener('orientationchange', hrCheckOrientation);
        hrCheckOrientation();
        // Mobile browser parity with the native app: go fullscreen on first tap, then lock landscape.
        // Browsers only allow orientation.lock() while fullscreen, so fullscreen must come first.
        // Graceful no-op where unsupported (e.g. iOS Safari) — the rotate overlay covers that case.
        const orient = () => { try {
            const o = screen.orientation;
            o && o.lock && o.lock('landscape').catch(() => { });
        }
        catch (e) { } };
        const goImmersive = () => {
            const el = document.documentElement;
            const rf = el.requestFullscreen || el.webkitRequestFullscreen;
            try {
                if (rf && !document.fullscreenElement) {
                    const p = rf.call(el);
                    if (p && p.then)
                        p.then(orient).catch(orient);
                    else
                        orient();
                }
                else
                    orient();
            }
            catch (e) {
                orient();
            }
            try {
                const cap = window.Capacitor;
                cap && cap.Plugins && cap.Plugins.ScreenOrientation && cap.Plugins.ScreenOrientation.lock({ orientation: 'landscape' });
            }
            catch (e) { }
        };
        addEventListener('pointerdown', function once() { goImmersive(); removeEventListener('pointerdown', once); }, { once: true });
    }
    if ($('#mute'))
        $('#mute').onclick = toggleMute;
    if ($('#muteBtn2'))
        $('#muteBtn2').onclick = toggleMute;
    $('#pauseBtn').onclick = () => setPause(true);
    if ($('#brBribe'))
        $('#brBribe').onclick = () => bribeChoose(true);
    if ($('#brSurrender'))
        $('#brSurrender').onclick = () => bribeChoose(false);
    for (const id of ['vol', 'vol2']) {
        const el = $('#' + id);
        if (el) {
            el.addEventListener('input', e => setVol(+e.target.value / 100));
            el.addEventListener('keydown', e => e.stopPropagation());
        }
    }
    applyVol();
    let hitstop = 0, slowmo = 1, slowT = 0, trauma = 0, punch = 0, camX = 0, camBack = 0, lastBeep = 4, smokeT = 0;
    function fatalSpeed(k) { const d = VEH[k]; return (d.kind === 'bike' || d.kind === 'auto') ? 13 : (d.kind === 'truck' || d.kind === 'bus') ? 30 : k === 'suv' ? 24 : 22; }
    function eyeOf(D) { return D.kind === 'foot' ? { x: 0, y: 1.62, z: -.2 } : D.kind === 'bus' ? { x: -.7, y: 2.5, z: -5.3 } : D.kind === 'auto' ? { x: 0, y: 1.45, z: -.55 } : D.kind === 'bike' ? { x: 0, y: 1.55, z: .05 } : D.kind === 'truck' ? { x: -.5, y: 3.05, z: -5.5 } : { x: -.36, y: D.ride + D.h + D.ch * .62, z: D.cz - D.cl * .15 }; }
    function toggleView() { S.view = S.view === 'first' ? 'third' : 'first'; pop(S.view === 'first' ? 'First person' : 'Third person'); }
    function impact(t, u, ox, oz) {
        if (t.type === 'moto' && VEH[S.drive].kind !== 'bike') {
            if (!t.dead) {
                knockBiker(t);
                P.speed *= .93;
            }
            return false;
        }
        const vzT = t.dead ? 0 : t.dir * t.v, side = ox < oz * .6;
        if (t.cop && P.copHitCD <= 0) {
            S.wanted = Math.min(maxW(), Math.max(1, S.wanted + 1));
            P.copHitCD = 4;
            pop('Assaulting an officer!', 'bad');
        }
        const rel = side ? Math.abs(P.lat) + Math.abs(-P.speed - vzT) * .12 : Math.abs(-P.speed - vzT);
        const fatal = fatalSpeed(S.drive);
        if (!side && rel >= fatal) {
            crash(t);
            return true;
        }
        const msg = P.bumpCD <= 0;
        P.bumpCD = .7;
        if (side) {
            const sx = Math.sign(P.x - t.x) || 1;
            P.x = t.x + sx * (t.hw + u.hw - .1);
            P.lat = sx * Math.max(3, Math.abs(P.lat) * .6);
            P.speed *= .94;
            trauma = Math.min(1, trauma + .2);
            sparks(t.x + sx * t.hw, .6, P.z, 8);
            sfx(.3, 3200, 900, .3, 'bandpass');
            if (msg)
                pop('Side scrape', 'bad');
            return false;
        }
        const behind = P.z > t.z;
        P.z = t.z + (behind ? 1 : -1) * (t.hl + u.hl - .08);
        if (behind) {
            P.speed = Math.max(0, -vzT * .85);
            if (t.dir < 0 && !t.dead)
                t.v = Math.min(t.want * 1.25, t.v + rel * .35);
            else {
                t.dead = true;
                t.spin = R(-.8, .8);
            }
        }
        else
            P.speed = Math.max(P.speed, -vzT);
        const heavy = rel > fatal * .5;
        P.lat += R(-2, 2) * (heavy ? 1.5 : .6);
        trauma = Math.min(1, trauma + (heavy ? .5 : .25));
        punch += heavy ? 4 : 2;
        sparks(P.x, .7, P.z - u.hl, heavy ? 14 : 6);
        if (heavy)
            for (let i = 0; i < 6; i++)
                smoke.spawn(P.x + R(-.6, .6), .8, P.z - u.hl, R(-1, 1), R(1, 3), R(0, 3), { life: 1.2, s0: 1, s1: 3.5, c0: 0x4a4540, c1: 0x8a8580, a: .5 });
        sfx(heavy ? .6 : .3, heavy ? 1400 : 2200, heavy ? 80 : 300, heavy ? .6 : .35);
        if (msg)
            pop(heavy ? `Heavy hit · ${Math.round(rel * 3.6)} km/h impact` : 'Bump', 'bad');
        return false;
    }
    function crash(t) {
        if (rr() && VEH[S.drive].kind === 'bike') {
            playerFall(P.lat * .5 + R(-2, 2), -P.speed * .8, Math.sign(P.x - t.x) || 1, 'You crashed!');
            t.dead = true;
            t.spin = R(-.6, .6);
            t.v *= .6;
            return;
        }
        const D = VEH[S.drive], u = P.obj.userData;
        P.crashed = true;
        P.crashT = 3.3;
        P.crashes++;
        P.wp.set(P.x, 0, P.z);
        P.wr.set(0, P.yaw, 0);
        const vzP = -P.speed, vzT = t.dir * t.v, rel = Math.abs(vzP - vzT);
        P.wv.set(P.lat * .5 + R(-2, 2), 3 + rel * .11, vzT * .65 + vzP * .3);
        P.wa.set(R(-1, 1) * rel * .07, R(-1, 1) * rel * .05, R(-1, 1) * rel * .09);
        const dr = P.driver;
        dr.visible = true;
        P.dp.set(P.x, u.hgt * .7 + .3, P.z - u.hl * .3);
        P.dry = P.yaw;
        dr.rotation.set(-.4, 0, 0);
        place(dr, P.dp.x, P.dp.y, P.dp.z, P.dry, -.4);
        if (u.rider)
            u.rider.visible = false;
        P.dv.set(P.lat * .4 + R(-2.5, 2.5), 5 + rel * .13, vzP * .82);
        P.da.set(R(-8, -3), R(-3, 3), R(-5, 5));
        t.dead = true;
        t.spin = R(-1, 1) * Math.min(3, rel * .05);
        t.v *= .35;
        explode((P.x + t.x) / 2, 1.2, P.z - u.hl, 1);
        hitstop = .09;
        slowmo = .28;
        slowT = 1.1;
        trauma = Math.min(1, trauma + .85);
        punch += 9;
        sfx(1.4, 2400, 60, .9);
        sfx(.5, 600, 80, .6, 'bandpass');
        if (P.score > best) {
            best = Math.round(P.score);
            try {
                localStorage.setItem('hr-best', best);
            }
            catch (e) { }
        }
        toast(`Fatal crash<small>${t.dir > 0 ? 'Head-on with oncoming traffic' : 'Hit traffic at high speed'} · respawning…</small>`);
        P.speedAtCrash = P.speed;
        P.speed = 0;
    }
    function respawn() {
        if (P.footCrash) {
            P.footCrash = false;
            P.ped.visible = false;
            S.drive = S.veh;
            P.obj = buildVehicle(S.veh);
            scene.add(P.obj);
            attachLights(P.obj);
            P.wp.set(P.dp.x, 0, P.dp.z);
            S.wanted = 0;
            clearPolice();
        }
        const u = P.obj.userData;
        P.crashed = false;
        P.invuln = 2.2;
        P.z = Math.min(P.wp.z, P.dp.z + 5);
        P.x = 1.75;
        P.lat = 0;
        P.speed = Math.max(16, (P.speedAtCrash || 20) * .5);
        P.obj.rotation.set(0, 0, 0);
        u.shell.rotation.set(0, 0, 0);
        place(P.obj, P.x, 0, P.z, 0);
        P.yaw = 0;
        P.driver.visible = false;
        if (u.rider)
            u.rider.visible = true;
        focusZ = P.z;
        for (const t of traffic)
            if (t.dead || (t.z > P.z - 170 && t.z < P.z + 60))
                spawnT(t, focusZ - 760, focusZ - 470, LANES);
        toast('');
        pop('Back on the road');
    }
    /* ---------- Road-Rash style combat: punches, kicks, police batons, balance ---------- */
    function riderAnim(e, side, kind) { e.anim = { side, kind, t: 0 }; }
    function stepAnim(e, rider, dt) {
        const a = e.anim;
        if (!a || !rider)
            return;
        const D = a.kind === 'baton' ? .5 : .42;
        a.t += dt;
        const p = Math.min(1, a.t / D), A = rider.userData.arms, L = rider.userData.legs, i = a.side < 0 ? 0 : 1, j = 1 - i;
        // one continuous curve: 0 -> -1 (wind up) -> +1 (strike) -> 0 (follow-through)
        const ext = p < .3 ? -Math.sin(p / .3 * Math.PI / 2) : p < .62 ? -Math.cos((p - .3) / .32 * Math.PI) : Math.cos((p - .62) / .38 * Math.PI / 2);
        const out = Math.max(0, ext), back = Math.max(0, -ext);
        A.forEach(x => { x.rotation.z = 0; x.rotation.x = 1.25; });
        L.forEach(l => { l.rotation.z = 0; l.rotation.x = 1.45; });
        rider.rotation.y = a.side * ext * .5;
        rider.rotation.z = a.side * out * .12; // torso winds back, twists through the blow, then settles
        if (a.kind === 'kick') {
            L[i].rotation.x = 1.45 + ext * 1.7;
            L[i].rotation.z = a.side * out * 1.25;
            L[j].rotation.x = 1.45 + out * .2; // striking leg snaps up/out, support leg braces
            A[i].rotation.x = 1.25 - back * .6;
            A[j].rotation.z = -a.side * out * .45; // arms counterbalance
        }
        else {
            const reach = a.kind === 'baton' ? 2.1 : 1.35;
            A[i].rotation.x = 1.25 + ext * reach;
            A[i].rotation.z = a.side * out * 1.5 - a.side * back * .35; // lead arm: load, then drive across
            A[j].rotation.z = -a.side * out * .5;
            A[j].rotation.x = 1.25 + out * .15;
            L[i].rotation.x = 1.45 + out * .18; // off arm + crouch load
        }
        if (e.baton)
            e.baton.visible = a.kind === 'baton' || a.t < .05;
        if (a.t > D + .05) {
            e.anim = null;
            A.forEach(x => { x.rotation.z = 0; x.rotation.x = 1.25; });
            L.forEach(l => { l.rotation.z = 0; l.rotation.x = 1.45; });
            rider.rotation.set(rider.rotation.x, 0, 0);
        }
    }
    function hitEnt(t, amt, dir, local) {
        if (!local && t && (t.peer || t.puppet)) {
            netSend({ t: 'hit', to: t.peer ? t.id : 'ai:' + t.idx, amt, dir, k: NET.lastKind || 'punch', ai: NET.aiAtk });
            NET.aiAtk = undefined;
            sfx(.18, 2600, 500, .45, 'bandpass');
            return;
        }
        if (t === P) {
            if (P.crashed)
                return;
            P.bal = Math.min(1.25, (P.bal || 0) + amt);
            P.balDir = dir;
            P.lat += dir * 3;
            trauma = Math.min(1, trauma + .3);
            punch += 3;
        }
        else if (t.cop) {
            t.bal = (t.bal || 0) + amt;
            t.balDir = dir;
            if (t.bal >= 1 && !t.dead) {
                t.dead = true;
                t.spin = R(-1.5, 1.5);
                t.obj.rotation.z = dir * 1.35;
                t.u.bar.forEach(m => m.emissiveIntensity = 0);
                t.u.barGlow && t.u.barGlow.forEach(s => s.visible = false);
                pop('Cop knocked off his bike!');
            }
        }
        else {
            t.bal = Math.min(1.25, (t.bal || 0) + amt);
            t.balDir = dir;
            t.laneT += dir * 1.4;
        }
        sfx(.18, 2600, 500, .45, 'bandpass');
    }
    function fighters() { const L = []; for (const r of RACE.riders)
        if (!r.fall && !r.out)
            L.push({ e: r, x: r.x, z: r.z }); for (const p of NET.peers.values())
        if (!p.fallen && !p.out)
            L.push({ e: p, x: p.x, z: p.z }); for (const c of police)
        if (!c.dead && c.hw < .5)
            L.push({ e: c, x: c.x, z: c.z }); return L; }
    function pickTarget(x, z, self, list) { let best = null, bs = 1e9; for (const f of list) {
        if (f.e === self)
            continue;
        const d = Math.abs(f.x - x), dz = Math.abs(f.z - z);
        if (d < .3 || d > 2.4 || dz > 1.9)
            continue;
        const sc = d + dz * .6;
        if (sc < bs) {
            bs = sc;
            best = f;
        }
    } return best; }
    function playerAttack() {
        if (raceLocked() || S.mode !== 'play' || P.crashed || S.drive === 'foot' || VEH[S.drive].kind !== 'bike' || S.count > 0 || (P.atkCD || 0) > 0)
            return;
        P.atkCD = .42;
        const tg = pickTarget(P.x, P.z, P, fighters()), side = tg ? Math.sign(tg.x - P.x) : (P.lastSide = -(P.lastSide || 1)), d = tg ? Math.abs(tg.x - P.x) : 1, kind = d > 1.35 ? 'kick' : 'punch';
        riderAnim(P, side, kind);
        if (!tg) {
            sfx(.12, 1200, 600, .15, 'bandpass');
            return;
        }
        NET.lastKind = kind;
        hitEnt(tg.e, (kind === 'kick' ? .5 : .38) + (P.lat * side > 2 ? .1 : 0), side);
        sparks((P.x + tg.x) / 2, 1.1, P.z, 4);
        if (tg.e.cop && P.copHitCD <= 0) {
            S.wanted = Math.min(maxW(), Math.max(1, S.wanted + 1));
            P.copHitCD = 3;
            pop('Assaulting an officer! +1 star', 'bad');
        }
        else
            pop(kind === 'kick' ? 'Kick!' : 'Punch!');
    }
    function updateBalance(dt) {
        if (S.drive === 'foot' || VEH[S.drive].kind !== 'bike') {
            P.bal = 0;
        }
        P.atkCD = (P.atkCD || 0) - dt;
        const u = P.obj.userData;
        stepAnim(P, u.rider, dt);
        const el = $('#balBar');
        if (!P.bal || P.bal <= 0 || P.crashed) {
            P.bal = 0;
            if (el)
                el.hidden = true;
            return;
        }
        const st = input.steer * P.balDir;
        P.bal += (st < -.3 ? -1.0 : st > .3 ? .18 : -.28) * dt;
        P.x += P.balDir * P.bal * 3 * dt;
        u.shell.rotation.z += P.balDir * P.bal * .38 + Math.sin(clockT * 17) * P.bal * .16;
        if (el) {
            el.hidden = false;
            el.querySelector('i').style.width = Math.min(100, P.bal * 100) + '%';
            el.querySelector('b').textContent = P.balDir > 0 ? '◀ STEER LEFT TO RECOVER' : 'STEER RIGHT TO RECOVER ▶';
        }
        if (P.bal >= 1) {
            P.bal = 0;
            if (el)
                el.hidden = true;
            playerFall(P.lat, -P.speed, P.balDir, 'Knocked off your bike!');
        }
    }
    function arrestFallen() {
        const f = P.fall, u = P.obj.userData;
        scene.remove(f.fig);
        if (u.rider)
            u.rider.visible = true;
        P.obj.rotation.z = 0;
        P.x = f.bx;
        P.z = f.bz;
        P.fall = null;
        P.crashed = false;
        P.speed = 0;
        caught();
        toast('ARRESTED<small>The police were waiting at your bike</small>');
    }
    function updatePlayerFall(dt) {
        const r = fallStep(P, dt);
        if (P.fall)
            P.dp.set(P.fall.fx, P.fall.fy + .6, P.fall.fz);
        if (r) {
            P.crashed = false;
            P.x = r.x;
            P.z = r.z;
            P.speed = 0;
            P.lat = 0;
            P.invuln = 1.6;
            P.yaw = 0;
            P.obj.rotation.set(0, 0, 0);
            P.obj.userData.shell.rotation.set(0, 0, 0);
            pop('Back on the bike');
        }
    }
    function pop(text, cls = '') { const box = $('#pops'), lb = $('#hR'); if (lb) {
        const r = lb.getBoundingClientRect();
        box.style.top = Math.max(70, r.bottom + 8) + 'px';
    } const d = document.createElement('div'); d.className = 'pop ' + cls; d.textContent = text; box.append(d); while (box.children.length > 4)
        box.firstChild.remove(); setTimeout(() => d.remove(), 2400); }
    function toast(html) { const t = String(html).replace(/<small>/g, ' · ').replace(/<[^>]+>/g, '').trim(); if (t)
        pop(t, 'big'); }
    function updatePlayer(dt) {
        const D = VEH[S.drive], W = WEATHER[S.weather], u = P.obj.userData, grip = W.grip * D.grip;
        if (S.count > 0) {
            P.speed = 0;
        }
        else {
            // once the meter runs out the nitro locks until you release the key and it recharges: an empty meter behaves like a normal vehicle (no boost, no flame)
            if (!input.nitro)
                P.nitroEmpty = false;
            const nitroOn = input.nitro && P.speed > 5 && !P.nitroEmpty && (P.wasN ? P.nitro > 0 : P.nitro >= .1);
            if (nitroOn) {
                P.nitro = Math.max(0, P.nitro - .32 * dt);
                if (P.nitro <= 0)
                    P.nitroEmpty = true;
                if (!P.wasN)
                    punch += 6;
                if (rng() < .6)
                    fire.spawn(P.x + R(-.2, .2), .55, P.z + u.hl + .2, R(-.5, .5), R(0, .5), R(6, 12), { life: .25, s0: .5, s1: .15, c0: 0x9fe0ff, c1: 0x2a6bff });
            }
            else
                P.nitro = Math.min(1, P.nitro + .035 * dt);
            P.wasN = nitroOn;
            P.nitroOn = nitroOn;
            const top = D.top * (rr() ? (P.speedMul || 1) : 1) * (nitroOn ? 1.18 : 1);
            const bf = (D.kind === 'truck' ? 18 : 28) * Math.min(1, grip + .15), revTop = D.kind === 'bike' ? 6 : D.kind === 'truck' ? 5.5 : 8.5;
            if (P.speed < 0 || (input.rev && !input.gas && P.speed < .4 && P.revHold > .25)) { // reverse gear
                if (input.gas)
                    P.speed = Math.min(0, P.speed + bf * dt);
                else if (input.rev)
                    P.speed = Math.max(-revTop, P.speed - D.accel * .55 * (1 - (P.speed / revTop) ** 2) * dt - .5 * dt);
                else
                    P.speed = Math.min(0, P.speed + 2.2 * dt);
                P.revHold = input.rev ? P.revHold : 0;
            }
            else {
                if (input.gas)
                    P.speed += D.accel * (nitroOn ? 1.7 : 1) * launchF(P.speed / top) * (1 - (P.speed / top) ** 2) * dt;
                else if (nitroOn)
                    P.speed += D.accel * .8 * dt;
                P.drifting = keys.Space && P.speed > 15 && Math.abs(input.steer) > .2;
                if (input.brake)
                    P.speed -= bf * dt * (P.drifting && !keys.KeyS && !keys.ArrowDown ? .2 : 1);
                P.speed -= (.35 + P.speed * .006 + (input.gas ? 0 : 1.2)) * dt;
                P.speed = Math.max(0, P.speed);
                P.revHold = input.rev && P.speed < .4 ? (P.revHold || 0) + dt : 0;
            }
        }
        const asp = Math.abs(P.speed), sf = clamp(asp / (P.speed < 0 ? 5 : 12), 0, 1), hs = 1 / (1 + asp / 70);
        const latT = input.steer * 13.5 * D.handling * sf * (.5 + .5 * hs) * (P.drifting ? 1.9 : 1);
        P.lat = damp(P.lat, latT, (P.drifting ? 11 : 7) * grip, dt);
        if (P.drifting && rng() < .7)
            smoke.spawn(P.x + R(-.3, .3), .3, P.z + u.hl, R(-1, 1), R(.5, 1.5), R(1, 3), { life: .9, s0: .6, s1: 2.4, c0: 0xcfcfcf, c1: 0x9a9a9a, a: .35 });
        P.x += P.lat * dt + clamp(curvAt(-P.z + PATH.S0) * P.speed * P.speed * .05, -2.6, 2.6) * dt;
        P.z -= P.speed * dt;
        P.dist += Math.max(0, P.speed) * dt;
        const lim = RW.half + .15 - u.hw;
        if (Math.abs(P.x) > lim) {
            const s = Math.sign(P.x);
            P.x = s * lim;
            if (Math.abs(P.lat) > 2.5) {
                trauma = Math.min(1, trauma + .22);
                sfx(.25, 3000, 800, .25, 'bandpass');
            }
            P.lat *= -.25;
            P.speed *= 1 - .7 * dt;
            if (P.speed > 8 && rng() < .7)
                sparks(s * (lim + u.hw), .5, P.z, 3);
        }
        P.yaw = -Math.atan2(P.lat * (P.speed < 0 ? -1 : 1), Math.max(asp, 6)) * .9;
        if (u.rev)
            u.rev.visible = P.speed < -.05 || (input.rev && P.speed < .4 && S.count <= 0);
        place(P.obj, P.x, 0, P.z, P.yaw);
        const acc = input.gas && S.count <= 0 ? 1 : input.brake ? -1 : 0;
        P.pitch = damp(P.pitch, acc * .018, 4, dt);
        if (D.kind === 'bike') {
            u.shell.rotation.z = -clamp(P.lat / 12, -1, 1) * .55;
            u.shell.rotation.x = P.pitch * 2;
        }
        else {
            u.shell.rotation.z = clamp((latT - P.lat) * .008, -.05, .05);
            u.shell.rotation.x = P.pitch;
        }
        for (const w of u.wheels)
            w.rotation.x -= P.speed * dt / u.wr;
        P.bumpCD -= dt;
        if (P.invuln > 0) {
            P.invuln -= dt;
            P.obj.visible = Math.floor(P.invuln * 10) % 2 === 0 || P.invuln <= 0;
        }
        if (S.count <= 0 && P.invuln <= 0) {
            for (const t of traffic) {
                const oz = t.hl + u.hl - .1 - Math.abs(t.z - P.z), ox = t.hw + u.hw - .12 - Math.abs(t.x - P.x);
                if (oz > 0 && ox > 0 && impact(t, u, ox, oz))
                    return;
            }
        }
        // near misses + score
        const onc = P.x < -.3;
        for (const t of traffic) {
            const rel = t.z - P.z;
            if (t.prev < 0 && rel >= 0 && !t.dead && P.speed > 20) {
                const gap = Math.abs(t.x - P.x) - t.hw - u.hw;
                if (gap < 1.05) {
                    const pts = Math.round((t.dir > 0 ? 500 : 250) * (1 + P.speed / 60));
                    P.score += pts;
                    P.near++;
                    P.nitro = Math.min(1, P.nitro + .14);
                    trauma = Math.min(1, trauma + .1);
                    punch += 2.5;
                    pop(`${t.dir > 0 ? 'Oncoming near miss' : 'Near miss'} +${pts}`);
                    S.cash += Math.round(pts / 10);
                    sfx(.35, 1800, 400, .35, 'bandpass');
                }
            }
            t.prev = rel;
        }
        if (S.count <= 0 && !S.done)
            P.score += Math.max(0, P.speed) * dt * .3 * (onc ? 2 : 1);
        $('#hMult').hidden = !onc || P.speed < 15;
    }
    function updateCrash(dt, rdt) {
        const o = P.obj, d = P.driver, w = P.wp, q = P.dp;
        if (!P.footCrash) {
            w.addScaledVector(P.wv, dt);
            P.wv.y -= 22 * dt;
            P.wr.x += P.wa.x * dt;
            P.wr.y += P.wa.y * dt;
            P.wr.z += P.wa.z * dt;
            if (w.y < 0) {
                w.y = 0;
                P.wv.y = Math.abs(P.wv.y) > 1.5 ? -P.wv.y * .3 : 0;
                P.wv.x *= .8;
                P.wv.z *= .8;
                P.wa.multiplyScalar(.7);
            }
            if (w.y < .05) {
                const f = Math.exp(-1.6 * dt);
                P.wv.x *= f;
                P.wv.z *= f;
                P.wa.multiplyScalar(Math.exp(-2 * dt));
            }
            if (Math.abs(w.x) > RW.half - .6) {
                w.x = Math.sign(w.x) * (RW.half - .6);
                P.wv.x *= -.4;
            }
            o.rotation.z = P.wr.z;
            place(o, w.x, w.y, w.z, P.wr.y, P.wr.x);
        }
        q.addScaledVector(P.dv, dt);
        P.dv.y -= 18 * dt;
        const sp = P.dv.length();
        if (sp > 1.2) {
            d.rotation.x += P.da.x * dt;
            P.dry += P.da.y * dt;
            d.rotation.z += P.da.z * dt;
            const a = d.userData;
            a.arms.forEach((m, i) => m.rotation.x = Math.sin(clockT * 18 + i * 2) * 1.6);
            a.legs.forEach((m, i) => m.rotation.x = Math.sin(clockT * 15 + i * 3) * 1.1);
        }
        else {
            d.rotation.x = damp(d.rotation.x, -Math.PI / 2, 4, dt);
            d.rotation.z = damp(d.rotation.z, 0, 4, dt);
        }
        if (q.y < .15) {
            q.y = .15;
            P.dv.y = Math.abs(P.dv.y) > 2 ? -P.dv.y * .35 : 0;
            P.da.multiplyScalar(.6);
            const f = Math.exp(-2.2 * dt);
            P.dv.x *= f;
            P.dv.z *= f;
            if (sp > 4 && rng() < .3)
                smoke.spawn(q.x, .3, q.z, 0, 1, 0, { life: .8, s0: .6, s1: 2, c0: 0x8a7a68, a: .4 });
        }
        if (Math.abs(q.x) > RW.half - .2) {
            q.x = Math.sign(q.x) * (RW.half - .2);
            P.dv.x *= -.4;
        }
        place(d, q.x, q.y, q.z, P.dry, d.rotation.x);
        smokeT -= dt;
        if (!P.footCrash && smokeT <= 0) {
            smokeT = .07;
            smoke.spawn(w.x + R(-.5, .5), w.y + 1, w.z, R(-.5, .5), R(2, 4), R(-.5, .5), { life: 2.4, s0: 1.2, s1: 5, c0: 0x2a2622, c1: 0x55504a, a: .55, drag: .3 });
            if (rng() < .5)
                fire.spawn(w.x, w.y + .8, w.z, 0, R(1, 3), 0, { life: .45, s0: 1.2, s1: .4, c0: 0xffc060, c1: 0xff3a10 });
        }
        P.crashT -= rdt;
        if (P.crashT <= 0)
            respawn();
    }
    /* ---------- on foot, carjacking, police, jobs ---------- */
    function nearestVehicle() {
        let best = null, bd = 3.2;
        for (const t of [...traffic, ...police]) {
            if (t.dead && !t.parked && !t.cop)
                continue;
            if (t.v > 7)
                continue;
            const dz = Math.max(0, Math.abs(t.z - P.z) - t.hl), dx = Math.max(0, Math.abs(t.x - P.x) - t.hw), d = dz + dx;
            if (d < bd) {
                bd = d;
                best = t;
            }
        }
        return best;
    }
    function actionF() {
        if (raceLocked())
            return;
        if (S.mode !== 'play' || P.crashed || S.count > 0)
            return;
        if (S.drive !== 'foot') {
            if (P.speed > 9) {
                pop('Slow down to get out', 'bad');
                return;
            }
            exitVehicle();
        }
        else {
            const t = nearestVehicle();
            if (t)
                enterVehicle(t);
            else
                pop('No vehicle close enough', 'bad');
        }
    }
    const vehToT = k => k === 'bike' ? 'moto' : TT[k] ? k : 'sedan';
    function exitVehicle() {
        const old = P.obj, u = old.userData;
        old.remove(headSpot, headSpot.target);
        if (u.rider)
            u.rider.visible = false;
        if (!u.tail) {
            equipTraffic(old);
            addGlows(old, u.hw, u.hl, u.lightY);
            addHeadPool(old, u);
        }
        const type = vehToT(S.drive), lane = LANES.reduce((a, b) => Math.abs(b - P.x) < Math.abs(a - P.x) ? b : a);
        traffic.push({ type, p: TT[type], obj: old, u, hw: u.hw, hl: u.hl, x: P.x, lane, z: P.z, v: P.speed, want: 0, dir: -1, dead: true, parked: true, spin: 0, prev: 0, lc: null, lcTo: null, blinkT: 0, cool: 0, honk: 0, acc: 0, yaw: P.yaw });
        const side = P.x > 0 ? -1 : 1;
        P.x = clamp(P.x + side * (u.hw + .8), -RW.half, RW.half);
        P.z += 0;
        P.speed = 0;
        P.lat = 0;
        P.fvx = P.fvz = 0;
        P.fyaw = 0;
        S.drive = 'foot';
        P.obj = P.ped;
        P.ped.visible = true;
        place(P.ped, P.x, .66, P.z, 0, 0);
        sfx(.15, 900, 300, .25);
    }
    function enterVehicle(t) {
        const cop = !!t.cop;
        if (cop)
            police.splice(police.indexOf(t), 1);
        else
            traffic.splice(traffic.indexOf(t), 1);
        if (!t.parked) {
            ejectDriver(t);
            const add = cop ? 2 : 1;
            S.wanted = Math.min(maxW(), S.wanted + add);
            pop(cop ? 'Stole a police car! +2 stars' : 'Carjacked! +1 star', 'bad');
            horn(4);
            if (!cop)
                addTrafficCar();
        }
        P.ped.visible = false;
        P.obj = t.obj;
        S.drive = cop ? 'police' : t.type === 'moto' ? 'moto' : t.type;
        const u = P.obj.userData;
        if (u.rider)
            u.rider.visible = true;
        attachLights(P.obj);
        for (const m of u.ind || [])
            m.emissiveIntensity = 0;
        if (u.tail)
            u.tail.emissiveIntensity = tailBase;
        P.x = clamp(t.x, -(RW.half - .5), RW.half - .5);
        P.z = t.z;
        P.speed = t.dir < 0 ? Math.min(t.v, 6) : 0;
        P.lat = 0;
        P.yaw = 0;
        P.invuln = 1;
        P.obj.rotation.set(0, 0, 0);
        u.shell.rotation.set(0, 0, 0);
        sfx(.2, 600, 1800, .3, 'bandpass');
    }
    function addTrafficCar() {
        const type = wtype(), obj = buildTrafficVeh(type, pick(PALETTE)), u = obj.userData;
        equipTraffic(obj);
        addGlows(obj, u.hw, u.hl, u.lightY);
        addHeadPool(obj, u);
        scene.add(obj);
        const t = { type, p: TT[type], obj, u, hw: u.hw, hl: u.hl, x: 0, lane: 0, z: 0, v: 0, want: 0, dir: -1, dead: false, spin: 0, prev: 0, lc: null, lcTo: null, blinkT: 0, cool: 0, honk: 0, acc: 0, yaw: 0 };
        traffic.push(t);
        spawnT(t, focusZ - 760, focusZ - 470, trafficLanes());
    }
    /* ejected drivers and other people on the road */
    const npcs = [];
    function throwPerson(x, y, z, vx, vy, vz, color, down) { const f = buildRider(color); f.scale.setScalar(1.2); scene.add(f); npcs.push({ f, x, y, z, vx, vy, vz, rx: 0, ry: R(0, 6), rz: 0, ax: R(-9, 9), az: R(-9, 9), life: down ? 14 : 9, run: vx > 0 ? 1 : -1, down }); }
    function knockBiker(t) {
        const n0 = npcs.length;
        let ref = null;
        screamAt(t.x, t.z, false, () => { if (!ref)
            ref = npcs[n0]; return ref ? { x: ref.x, z: ref.z } : { x: t.x, z: t.z }; });
        hitVO(t.x, t.z, true);
        t.dead = true;
        t.spin = R(-2.5, 2.5);
        t.v *= .4;
        const side = Math.sign(t.x - P.x) || 1;
        t.obj.rotation.z = side * 1.35;
        if (t.u.rider)
            t.u.rider.visible = false;
        throwPerson(t.x, 1.2, t.z, side * R(3, 6) + P.lat * .4, R(4, 7) + P.speed * .1, -P.speed * .75, pick([0x8a2b2b, 0x2b4a8a, 0x3a3a3a, 0x6a5a2b]), true);
        trauma = Math.min(1, trauma + .3);
        sfx(.45, 1500, 180, .55);
        sparks(t.x, .5, t.z, 12);
        pop('Biker down!', 'bad');
        if (S.wanted < 1) {
            VO.prevW = 1;
            S.wanted = 1;
            pop('Hit and run: +1 star', 'bad');
            radioSay('hitrun', true);
        }
    }
    function ejectDriver(t) {
        const n0 = npcs.length;
        let ref = null;
        screamAt(t.x, t.z, false, () => { if (!ref)
            ref = npcs[n0]; return ref ? { x: ref.x, z: ref.z } : { x: t.x, z: t.z }; });
        const f = buildRider(pick([0x8a2b2b, 0x2b6a4a, 0x6a4a8a, 0x7a6a3a, 0x335577]));
        f.scale.setScalar(1.2);
        scene.add(f);
        const side = t.x > P.x ? 1 : -1;
        npcs.push({ f, x: t.x + side * (t.hw + .4), y: 1.1, z: t.z, vx: side * R(4, 7), vy: R(3, 5), vz: R(-1, 1), rx: 0, ry: R(0, 6), rz: 0, ax: R(-6, 6), az: R(-6, 6), life: 9, run: side });
    }
    function updateNPCs(dt) {
        for (let i = npcs.length - 1; i >= 0; i--) {
            const n = npcs[i];
            n.life -= dt;
            if (n.y > 0 || n.vy > 0) {
                n.x += n.vx * dt;
                n.y += n.vy * dt;
                n.z += n.vz * dt;
                n.vy -= 18 * dt;
                n.rx += n.ax * dt;
                n.rz += n.az * dt;
                if (n.y <= 0) {
                    n.y = 0;
                    n.vy = 0;
                    n.vx *= .3;
                }
            }
            else if (n.down) {
                n.rx = damp(n.rx, -Math.PI / 2, 5, dt);
                n.rz = damp(n.rz, 0, 5, dt);
            }
            else {
                n.rx = damp(n.rx, 0, 6, dt);
                n.rz = damp(n.rz, 0, 6, dt);
                if (n.life < 7.5) {
                    n.x += n.run * 5 * dt;
                    n.ry = n.run > 0 ? -Math.PI / 2 : Math.PI / 2;
                    const ph = clockT * 12;
                    n.f.userData.legs.forEach((l, k) => l.rotation.x = Math.sin(ph + k * Math.PI) * .9);
                    n.f.userData.arms.forEach((a, k) => a.rotation.x = -Math.sin(ph + k * Math.PI) * .9);
                }
            }
            n.f.rotation.z = n.rz;
            place(n.f, n.x, n.y + .66, n.z, n.ry, n.rx);
            if (n.life <= 0 || Math.abs(n.x) > 40) {
                scene.remove(n.f);
                npcs.splice(i, 1);
            }
        }
    }
    /* walking */
    function updateFoot(dt) {
        const sp = input.nitro ? 7.6 : 3.9;
        let vx = input.steer * sp, vz = ((input.brake ? 1 : 0) - (input.gas ? 1 : 0)) * sp;
        const L = Math.hypot(vx, vz);
        if (L > sp) {
            vx *= sp / L;
            vz *= sp / L;
        }
        if (S.count > 0) {
            vx = vz = 0;
        }
        P.fvx = damp(P.fvx, vx, 10, dt);
        P.fvz = damp(P.fvz, vz, 10, dt);
        P.x = clamp(P.x + P.fvx * dt, -(RW.half + .6), RW.half + .6);
        P.z += P.fvz * dt;
        const spd = Math.hypot(P.fvx, P.fvz);
        P.speed = Math.max(0, -P.fvz);
        P.lat = 0;
        P.dist += Math.max(0, -P.fvz * dt);
        if (spd > .3)
            P.fyaw = Math.atan2(-P.fvx, -P.fvz);
        P.step += spd * dt * 2.4;
        const a = Math.min(1, spd / 4) * .85, u = P.ped.userData;
        u.legs.forEach((l, k) => l.rotation.x = Math.sin(P.step + k * Math.PI) * a);
        u.arms.forEach((m, k) => m.rotation.x = -Math.sin(P.step + k * Math.PI) * a * .9);
        place(P.ped, P.x, .66, P.z, P.fyaw, 0);
        P.ped.visible = S.view !== 'first';
        for (const t of [...traffic, ...police]) {
            if (Math.abs(t.z - P.z) < t.hl + .35 && Math.abs(t.x - P.x) < t.hw + .35) {
                const v = t.dead ? 0 : t.v;
                if (v > 4) {
                    footHit(t, v);
                    return;
                }
                P.x += Math.sign(P.x - t.x || 1) * .08;
            }
        }
    }
    function footHit(t, v) {
        P.crashed = true;
        P.footCrash = true;
        P.crashT = 3.3;
        P.crashes++;
        P.ped.visible = false;
        const d = P.driver;
        d.visible = true;
        P.dp.set(P.x, 1.1, P.z);
        P.dry = P.fyaw;
        P.dv.set(R(-3, 3), 4 + v * .25, t.dir * v * .9);
        P.da.set(R(-10, -4), R(-4, 4), R(-6, 6));
        d.rotation.set(-.3, 0, 0);
        trauma = Math.min(1, trauma + .6);
        hitstop = .07;
        slowmo = .3;
        slowT = 1;
        sfx(.4, 1200, 120, .7);
        horn(5);
        S.cash = Math.max(0, S.cash - 100);
        S.wanted = 0;
        clearPolice();
        MIS.fail('You were run over');
        $('#center').className = 'big wasted';
        toast('Wasted<small>Hospital bill: $100</small>');
    }
    /* police */
    const police = [];
    let copCD = 0, sirenT = 0;
    function clearPolice() { for (const c of police)
        scene.remove(c.obj); police.length = 0; S.evadeT = 0; }
    function spawnCop() {
        const obj = (rr() ? S.wanted <= 2 : rng() < .45) ? buildPoliceBike() : buildPolice(), u = obj.userData;
        equipTraffic(obj);
        addGlows(obj, u.hw, u.hl, u.lightY);
        addHeadPool(obj, u);
        scene.add(obj);
        const ahead = rng() < .2 && S.wanted >= 3;
        const c = { cop: true, type: 'police', p: TT.police, obj, u, hw: u.hw, hl: u.hl, x: pick(SAME), z: ahead ? P.z - R(260, 340) : P.z + R(170, 260), v: ahead ? 10 : Math.max(25, P.speed + 6), want: 30, dir: -1, dead: false, spin: 0, yaw: 0, deadT: 0, lane: 0, lc: null, lcTo: null, prev: 0 };
        c.lane = c.x;
        police.push(c);
    }
    /* ---------- police chasing AI riders (packages / pedestrians) ---------- */
    function riderStar(r, why) { if (r.out)
        return; r.wanted = Math.min(6, Math.ceil(r.wanted || 0) + 1); r.evadeT = 0; if (Math.abs(r.z - P.z) < 250)
        pop(`${r.n} is wanted ${'★'.repeat(r.wanted)}${why ? ' · ' + why : ''}`); }
    function spawnRiderCop(r) {
        const bike = r.wanted <= 2, obj = bike ? buildPoliceBike() : buildPolice(), u = obj.userData;
        equipTraffic(obj);
        addGlows(obj, u.hw, u.hl, u.lightY);
        addHeadPool(obj, u);
        scene.add(obj);
        const x = pick(SAME);
        police.push({ cop: true, tgt: r, type: 'police', p: TT.police, obj, u, hw: u.hw, hl: u.hl, x, z: r.z + R(150, 240), v: Math.max(25, r.v + 6), want: 30, dir: -1, dead: false, spin: 0, yaw: 0, deadT: 0, lane: x, lc: null, lcTo: null, prev: 0 });
    }
    function riderCopVoice(dt) {
        VO.rcT = (VO.rcT ?? R(3, 6)) - dt;
        if (VO.rcT > 0 || !AUD.ctx || !AUD.on || P.fall)
            return;
        VO.rcT = R(5, 10);
        const t = AUD.ctx.currentTime;
        if (t < VO.busy + 1)
            return;
        let best = null, bd = 380;
        for (const c of police) {
            if (!c.tgt || c.dead || c.retire || !(c.tgt.wanted > 0) || c.tgt.out)
                continue;
            const d = Math.hypot(c.x - P.x, c.z - P.z);
            if (d < bd) {
                bd = d;
                best = c;
            }
        }
        if (best)
            playLine(best, 'chatter');
    }
    function riderCopsSpawn(dt) {
        if (NET.inRace && !NET.isHost)
            return;
        riderCopVoice(dt);
        let total = police.filter(c => c.tgt && !c.dead && !c.retire).length;
        for (const r of RACE.riders) {
            if (r.out)
                continue;
            r.copCD = (r.copCD || 0) - dt;
            const mine = police.filter(c => c.tgt === r && !c.dead && !c.retire);
            if (r.wanted > 2)
                for (const c of mine)
                    if (c.hw < .5)
                        c.retire = true;
            if (r.wanted > 0 && !r.fall && mine.filter(c => !c.retire).length < Math.min(6, Math.ceil(r.wanted)) && r.copCD <= 0 && total < 8) {
                spawnRiderCop(r);
                total++;
                r.copCD = R(1.5, 3);
            }
            // evading
            if (r.wanted > 0) {
                const near = mine.some(c => Math.hypot(c.x - r.x, c.z - r.z) < 220);
                if (!near) {
                    r.evadeT = (r.evadeT || 0) + dt;
                    if (r.evadeT > 10) {
                        r.wanted = Math.max(0, Math.ceil(r.wanted) - 1);
                        r.evadeT = 0;
                    }
                }
                else
                    r.evadeT = 0;
            }
            // arrest when they come off the bike next to their police
            // a rider who has crossed the finish line (r.done) can no longer be arrested
            if (!r.done && r.fall && r.wanted > 0 && (r.fall.st === 'up' || r.fall.st === 'run' || r.fall.st === 'lift') && mine.some(c => c.v < 6 && Math.hypot(c.x - r.fall.fx, c.z - r.fall.fz) < 7)) {
                r.arrT = (r.arrT || 0) + dt;
                if (r.arrT > .9)
                    arrestRider(r);
            }
            else
                r.arrT = 0;
        }
    }
    function arrestRider(r) {
        if (Math.abs(r.z - P.z) < 300) {
            const c = nearestCopTo(r.x, r.z, 60, c => c.tgt === r);
            if (c)
                sayLine(arrestKey(), c);
        }
        r.out = true;
        r.wanted = 0;
        scene.remove(r.obj);
        if (r.fall) {
            scene.remove(r.fall.fig);
            r.fall = null;
        }
        for (const c of police)
            if (c.tgt === r)
                c.retire = true;
        pop(`${r.n} was arrested · out of the race!`, 'bad');
    }
    // keep police from stacking on each other: a lateral push away from any nearby cop, plus a following-gap speed cap when another cop is just ahead in the same lane
    function copGap(c) {
        let bias = 0, vCap = 1e9;
        for (const o of police) {
            if (o === c || o.dead)
                continue;
            const dx = c.x - o.x, dz = c.z - o.z, ax = Math.abs(dx), az = Math.abs(dz);
            if (az > c.hl + o.hl + 9 || ax > c.hw + o.hw + 3)
                continue;
            const wantX = c.hw + o.hw + 2.4;
            if (ax < wantX) {
                const s = dx === 0 ? ((c.z > o.z) ? 1 : -1) : (dx > 0 ? 1 : -1);
                bias += s * (wantX - ax) * .7;
            }
            if (o.z < c.z && ax < c.hw + o.hw + 1.3) {
                const gap = az - (c.hl + o.hl);
                if (gap < 4)
                    vCap = Math.min(vCap, Math.max(0, o.v + (gap - 2) * 2.5));
            }
        }
        return { bias: clamp(bias, -6, 6), vCap };
    }
    function updateRiderCop(c, i, dt) {
        const r = c.tgt, u = c.u;
        if (r.out || r.wanted <= 0 || c.retire) {
            c.v = Math.max(0, c.v - 8 * dt);
            c.z -= c.v * dt;
            place(c.obj, c.x, 0, c.z, 0);
            if (c.z - P.z > 120 || c.z - P.z < -500 || c.v < 1 && Math.abs(c.z - P.z) > 60) {
                scene.remove(c.obj);
                police.splice(i, 1);
            }
            return;
        }
        const dz = c.z - r.z, top = (c.hw < .5 ? VEH.bike.top : 83) * (r.speedMul || 1);
        let tv, tx;
        if (r.fall) {
            const k = police.filter(o => o.tgt === r).indexOf(c), tzz = r.fall.bz + 4 + k * 3.5;
            tx = clamp(r.fall.bx + (k % 2 ? -2.6 : 2.6), -(RW.half - .6), RW.half - .6);
            tv = clamp((c.z - tzz) * 1.3, 0, top);
        }
        else if (c.hw < .5 && Math.abs(dz) < 16) {
            c.side = c.side || (Math.sign(c.x - r.x) || 1);
            tx = r.x + c.side * 1.5;
            tv = r.v + clamp(dz * .9, -6, 9);
        }
        else if (dz > 30) {
            tv = top;
            tx = r.x;
        }
        else if (dz > -4) {
            tv = r.v + (dz > 6 ? 7 : 2);
            tx = r.x;
        }
        else {
            tv = r.v * .6;
            tx = r.x;
        }
        if (dz > 18) {
            const blk = laneBlocked(c.lane, c.z, 24 + c.v * .7, c.hl);
            if (blk) {
                const alt = LANES.filter(l => l !== c.lane && !laneBlocked(l, c.z, 20 + c.v * .6, c.hl + 6));
                if (alt.length)
                    c.lane = alt.reduce((a, b) => Math.abs(b - r.x) < Math.abs(a - r.x) ? b : a);
                else
                    tv = Math.min(tv, blk.dir < 0 ? blk.v : 4);
            }
            tx = damp(c.lane, r.x, .5, 1);
        }
        {
            const sep = copGap(c);
            tx = clamp(tx + sep.bias, -(RW.half - .6), RW.half - .6);
            tv = Math.min(tv, sep.vCap);
        }
        c.v = damp(c.v, Math.min(tv, top * 1.02), tv < c.v ? 2.2 : 1.2, dt);
        const px = c.x;
        c.x = clamp(damp(c.x, tx, 2.6, dt), -(RW.half - .6), RW.half - .6);
        const lat = (c.x - px) / Math.max(dt, 1e-4);
        c.z -= c.v * dt;
        place(c.obj, c.x, 0, c.z, -Math.atan2(lat, Math.max(c.v, 6)) * .9);
        for (const w of u.wheels)
            w.rotation.x -= c.v * dt / u.wr;
        const f = Math.floor(clockT * 8) % 2;
        u.bar[0].emissiveIntensity = f ? 4 : .3;
        u.bar[1].emissiveIntensity = f ? .3 : 4;
        if (c.hw < .5) {
            c.baton = u.baton;
            stepAnim(c, u.rider, dt);
            if (c.bal > 0)
                c.bal -= .5 * dt;
            c.atkCD = (c.atkCD ?? R(1, 2)) - dt;
            if (!r.fall && c.atkCD <= 0 && Math.abs(c.z - r.z) < 1.9) {
                const d = Math.abs(c.x - r.x);
                if (d > .4 && d < 2.4) {
                    const side = Math.sign(r.x - c.x), kind = pick(['baton', 'baton', 'punch', 'kick']);
                    riderAnim(c, -side, kind);
                    c.atkCD = R(1, 1.7);
                    hitEnt(r, kind === 'baton' ? .5 : kind === 'kick' ? .45 : .35, side);
                }
            }
        }
        else if (!r.fall && Math.abs(c.z - r.z) < r.u.hl + c.hl && Math.abs(c.x - r.x) < c.hw + .5) {
            riderFall(r, Math.sign(r.x - c.x) || 1);
            c.v *= .8;
        }
        for (const t of traffic) {
            if (Math.abs(t.z - c.z) < t.hl + c.hl - .1 && Math.abs(t.x - c.x) < t.hw + c.hw - .15) {
                const rel = Math.abs(-c.v - (t.dead ? 0 : t.dir * t.v));
                if (rel > 15) {
                    c.dead = true;
                    c.spin = R(-2, 2);
                    explode(c.x, 1, c.z, .6);
                    t.dead = true;
                    t.spin = R(-1, 1);
                }
                else {
                    c.v = Math.min(c.v, t.dir < 0 ? t.v : 0);
                    c.z = t.z + t.hl + c.hl;
                }
                break;
            }
        }
        if (!P.crashed && S.drive !== 'foot') {
            const pu = P.obj.userData, oz = c.hl + pu.hl - .1 - Math.abs(c.z - P.z), ox = c.hw + pu.hw - .12 - Math.abs(c.x - P.x);
            if (oz > 0 && ox > 0 && P.invuln <= 0) {
                impact(c, pu, ox, oz);
                c.v *= .85;
            }
        }
    }
    function updatePolice(dt) {
        {
            const bf = Math.floor(clockT * 8) % 2;
            beaconR.opacity = bf ? 1 : .16;
            beaconB.opacity = bf ? .16 : 1;
        }
        const heat = Math.min(6, S.heat || 0), agg = 1 + heat * .12 + (rr() ? .15 : 0);
        const want = S.wanted <= 0 ? 0 : rr() ? Math.min(6, Math.ceil(S.wanted)) : Math.min(7, Math.ceil(S.wanted) + (S.wanted >= 3 ? 1 : 0) + (heat >= 2 ? 1 : 0) + (heat >= 4 ? 1 : 0));
        copCD -= dt;
        if (rr() && S.wanted > 2)
            for (const c of police)
                if (!c.tgt && c.hw < .5 && !c.dead)
                    c.retire = true;
        if (RACE.on)
            riderCopsSpawn(dt);
        if (police.filter(c => !c.tgt && !c.dead && !c.retire).length < want && copCD <= 0 && !P.crashed) {
            spawnCop();
            copCD = (rr() ? R(1.5, 3) : R(3, 6)) / agg;
        }
        let nearest = 1e9;
        for (let i = police.length - 1; i >= 0; i--) {
            const c = police[i], u = c.u;
            if (c.dead) {
                c.v = damp(c.v, 0, 2, dt);
                c.yaw += c.spin * dt;
                c.spin = damp(c.spin, 0, 1.5, dt);
                c.deadT += dt;
                c.z += c.dir * c.v * dt;
                place(c.obj, c.x, 0, c.z, c.yaw);
                u.bar.forEach(m => m.emissiveIntensity = 0);
                u.barGlow && u.barGlow.forEach(s => s.visible = false);
                if (c.deadT > 12 || c.z - P.z > 300 || c.z - P.z < -600) {
                    scene.remove(c.obj);
                    police.splice(i, 1);
                }
                continue;
            }
            if (c.tgt) {
                updateRiderCop(c, i, dt);
                continue;
            }
            const dz = c.z - P.z, dist = Math.hypot(dz, c.x - P.x);
            nearest = Math.min(nearest, dist);
            const pm = rr() ? (P.speedMul || 1) : 1, top = c.hw < .5 ? (rr() && VEH[S.drive].kind === 'bike' ? VEH.bike.top * pm : Math.max(VEH[S.drive].top * .97, 38)) : Math.max(VEH[S.drive].top * .97, 38) * (1 + heat * .03) * pm;
            let tv, tx;
            if (c.retire) {
                tv = Math.max(0, c.v - 9 * dt);
                tx = c.x;
                if (dz > 90 || dz < -300) {
                    scene.remove(c.obj);
                    police.splice(i, 1);
                    continue;
                }
            }
            else if (P.fall && S.wanted > 0) {
                const k = police.indexOf(c), tzz = P.fall.bz + 4 + k * 3.5;
                tx = clamp(P.fall.bx + (k % 2 ? -2.6 : 2.6), -(RW.half - .6), RW.half - .6);
                tv = clamp((c.z - tzz) * 1.3, 0, top);
            }
            else if (S.wanted <= 0) {
                tv = Math.max(0, c.v - 6 * dt);
                tx = c.x;
                if (dz > 260 || dz < -400) {
                    scene.remove(c.obj);
                    police.splice(i, 1);
                    continue;
                }
            }
            else if (S.drive === 'foot' || P.speed < 3) {
                tv = clamp((dz - 7) * 1.2, 0, top);
                tx = P.x + (P.x > 0 ? -3 : 3);
            }
            else if (c.hw < .5 && Math.abs(dz) < 16 && !P.crashed) {
                c.side = c.side || (Math.sign(c.x - P.x) || 1);
                tx = P.x + c.side * 1.5;
                tv = P.speed + clamp(dz * .9, -6, 9);
            }
            else if (dz > 30) {
                tv = top;
                tx = P.x;
            }
            else if (dz > -4) {
                tv = P.speed + (dz > 6 ? 7 : 2);
                tx = P.x;
            }
            else
                tv = P.speed * .6, tx = P.x;
            // dodge traffic when not right on your tail
            if (dz > 18) {
                const blk = laneBlocked(c.lane, c.z, 24 + c.v * .7, c.hl);
                if (blk) {
                    const alt = LANES.filter(l => l !== c.lane && !laneBlocked(l, c.z, 20 + c.v * .6, c.hl + 6));
                    if (alt.length) {
                        c.lane = alt.reduce((a, b) => Math.abs(b - P.x) < Math.abs(a - P.x) ? b : a);
                    }
                    else
                        tv = Math.min(tv, blk.dir < 0 ? blk.v : 4);
                }
                tx = damp(c.lane, P.x, .5, 1);
            }
            {
                const sep = copGap(c);
                tx = clamp(tx + sep.bias, -(RW.half - .6), RW.half - .6);
                tv = Math.min(tv, sep.vCap);
            }
            c.v = damp(c.v, tv, tv < c.v ? 2.2 : 1.2, dt);
            const px = c.x;
            c.x = clamp(damp(c.x, tx, 2.4 * agg + (Math.abs(dz) < 9 ? heat * .5 : 0), dt), -(RW.half - .6), RW.half - .6);
            const lat = (c.x - px) / Math.max(dt, 1e-4);
            c.z -= c.v * dt;
            place(c.obj, c.x, 0, c.z, -Math.atan2(lat, Math.max(c.v, 6)) * .9);
            for (const w of u.wheels)
                w.rotation.x -= c.v * dt / u.wr;
            const f = Math.floor(clockT * 8) % 2;
            u.bar[0].emissiveIntensity = f ? 4 : .3;
            u.bar[1].emissiveIntensity = f ? .3 : 4;
            if (c.hw < .5) {
                c.baton = u.baton;
                stepAnim(c, u.rider, dt);
                if (c.bal > 0)
                    c.bal -= .5 * dt;
                c.atkCD = (c.atkCD ?? R(1, 2)) - dt;
                if (S.wanted > 0 && !c.retire && !P.crashed && S.drive !== 'foot' && c.atkCD <= 0 && Math.abs(c.z - P.z) < 1.9) {
                    const d = Math.abs(c.x - P.x);
                    if (d > .4 && d < 2.4) {
                        const side = Math.sign(P.x - c.x), kind = pick(['baton', 'baton', 'punch', 'kick']);
                        riderAnim(c, -side, kind);
                        c.atkCD = R(.9, 1.6) / agg;
                        if (rng() < .35)
                            radioSay('close');
                        if (VEH[S.drive].kind === 'bike')
                            hitEnt(P, (kind === 'baton' ? .5 : kind === 'kick' ? .45 : .35) * Math.min(1.4, agg), side);
                        else {
                            trauma = Math.min(1, trauma + .2);
                            sfx(.18, 2600, 500, .45, 'bandpass');
                        }
                        pop(kind === 'baton' ? 'Baton strike!' : kind === 'kick' ? 'Cop kicked you!' : 'Cop punched you!', 'bad');
                    }
                }
            }
            // crash into traffic
            for (const t of traffic) {
                if (Math.abs(t.z - c.z) < t.hl + c.hl - .1 && Math.abs(t.x - c.x) < t.hw + c.hw - .15) {
                    const rel = Math.abs(-c.v - (t.dead ? 0 : t.dir * t.v));
                    if (rel > 15) {
                        c.dead = true;
                        c.spin = R(-2, 2);
                        explode(c.x, 1, c.z, .6);
                        t.dead = true;
                        t.spin = R(-1, 1);
                        pop('Cop car wrecked');
                        copWreckedVO(c);
                    }
                    else {
                        c.v = Math.min(c.v, t.dir < 0 ? t.v : 0);
                        c.z = t.z + t.hl + c.hl;
                    }
                    break;
                }
            }
            // contact with you
            if (!P.crashed && S.drive !== 'foot') {
                const pu = P.obj.userData, oz = c.hl + pu.hl - .1 - Math.abs(c.z - P.z), ox = c.hw + pu.hw - .12 - Math.abs(c.x - P.x);
                if (oz > 0 && ox > 0 && P.invuln <= 0) {
                    if (impact(c, pu, ox, oz))
                        break;
                    c.v *= .85;
                }
            }
        }
        // busted — but once you have crossed the finish line (RACE.pdone) the police can no longer arrest you
        const finished = RACE.on && RACE.pdone;
        if (!finished && P.fall && S.wanted > 0 && P.fall.st === 'lift' && police.some(c => !c.tgt && !c.dead && c.v < 6 && Math.hypot(c.x - P.fall.bx, c.z - P.fall.bz) < 9)) {
            P.arrT = (P.arrT || 0) + dt;
            if (P.arrT > .35) {
                P.arrT = 0;
                arrestFallen();
                return;
            }
        }
        else
            P.arrT = 0;
        if (!finished && S.wanted > 0 && !P.crashed && (S.drive === 'foot' || P.speed < 3) && police.some(c => !c.tgt && !c.dead && Math.abs(c.z - P.z) < 11 && Math.abs(c.x - P.x) < 7)) {
            P.bustT += dt;
            if (P.bustT > 2.2)
                caught();
        }
        else
            P.bustT = Math.max(0, P.bustT - dt);
        // evading
        radioUpdate(dt, nearest);
        if (S.wanted > 0) {
            if (nearest > 220) {
                S.evadeT = (S.evadeT || 0) + dt;
                if (S.evadeT > 10) {
                    S.wanted = Math.max(0, Math.ceil(S.wanted) - 1);
                    S.evadeT = 0;
                    pop(S.wanted ? 'Lost a star' : 'You lost the cops');
                    if (!S.wanted)
                        radioSay('escaped', true);
                }
            }
            else
                S.evadeT = 0;
        }
        sirenUpdate();
    }
    function busted(noVO) {
        P.bustT = 0;
        if (RACE.on && !RACE.busted) {
            RACE.busted = true;
            if (NET.inRace)
                netSend({ t: 'bust' });
            recordRun({ mode: 'race', online: !!RACE.online, laps: RACE.laps, result: 'busted', cash: S.cash });
        }
        const arrester = nearestCopTo(P.x, P.z, 300, c => !c.tgt);
        if (RACE.on && !RACE.pdone)
            setTimeout(() => { RACE.over = 'Busted · race over'; showRaceResults(); }, 900);
        VO.prevW = 0;
        if (!noVO && !(arrester && sayLine(arrestKey(), arrester)))
            radioSay('busted', true);
        const fine = Math.round(S.cash * .2);
        S.cash -= fine;
        S.wanted = 0;
        clearPolice();
        MIS.fail('Busted');
        P.speed = 0;
        bustedFX(fine);
    }
    // the "BUSTED" moment: a beat of slow-mo + camera shake + FOV kick, a red/blue police-light wash and a slamming BUSTED title that fades out after ~2s (reuses the engine's trauma/punch/slowmo; the overlay is pointer-events:none so menus underneath still work)
    function bustedFX(fine) {
        trauma = Math.min(1, trauma + .7);
        punch += 7;
        hitstop = .07;
        slowmo = .32;
        slowT = .85;
        sfx(.6, 500, 200, .4);
        setTimeout(() => sfx(.5, 210, 90, .5), 130);
        const b = $('#busted');
        if (!b)
            return;
        const sub = $('#bustedSub');
        if (sub)
            sub.textContent = fine > 0 ? `Fine: $${fine.toLocaleString()}` : '';
        b.classList.remove('out', 'show');
        b.hidden = false;
        void b.offsetWidth;
        b.classList.add('show');
        clearTimeout(bustedFX._t1);
        clearTimeout(bustedFX._t2);
        bustedFX._t1 = setTimeout(() => b.classList.add('out'), 1900);
        bustedFX._t2 = setTimeout(() => { b.hidden = true; b.classList.remove('show', 'out'); }, 2400);
    }
    // the race-win moment: a positive mirror of the BUSTED slam — a small punch + a rising chime, a gold/green sunburst wash and a slamming podium place (gold/silver/bronze) with the prize money, fading out after ~2.6s before the results panel opens. pointer-events:none so it never blocks clicks.
    function finishFX(pos, pay, time) {
        trauma = Math.min(1, trauma + .5);
        punch += 5;
        hitstop = .05;
        sfx(.5, 660, 990, .5);
        setTimeout(() => sfx(.45, 880, 1320, .5), 150);
        setTimeout(() => sfx(.4, 1046, 1568, .6), 320);
        const f = $('#finish');
        if (!f)
            return;
        const ord = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'][pos - 1] || pos + 'th';
        const col = pos === 1 ? '#ffd23f' : pos === 2 ? '#dfe6ee' : pos === 3 ? '#e4934e' : '#eaf3ff';
        const pl = $('#finPlace');
        if (pl) {
            pl.textContent = ord;
            pl.style.color = col;
            pl.style.textShadow = `0 0 44px ${col}b3,0 8px 26px rgba(0,0,0,.72)`;
        }
        const c = $('#finCash');
        if (c)
            c.innerHTML = `+$${pay.toLocaleString()}` + (time != null ? `<small>${fmtT(time)}</small>` : '');
        f.classList.remove('out', 'show');
        f.hidden = false;
        void f.offsetWidth;
        f.classList.add('show');
        clearTimeout(finishFX._t1);
        clearTimeout(finishFX._t2);
        finishFX._t1 = setTimeout(() => f.classList.add('out'), 2600);
        finishFX._t2 = setTimeout(() => { f.hidden = true; f.classList.remove('show', 'out'); }, 3100);
    }
    function hideFinishFX() { const f = $('#finish'); if (f) {
        f.hidden = true;
        f.classList.remove('show', 'out');
    } clearTimeout(finishFX._t1); clearTimeout(finishFX._t2); }
    /* ---------- bribe the officer: caught with stars in free roam → 10s to pay up (cost scales with stars) or surrender; the cop takes the bribe 50/50 ---------- */
    const BRIBE_PER_STAR = 80;
    const BRIBE_DEEP = 1; // accept/deny replies play at normal pitch (no deepening — keeps them light, not heavy); the radio filter + makeup gain give the police feel and volume
    const BR = { on: false, phase: '', t: 0, wait: 0, cost: 0, stars: 0, afford: false, accepted: false };
    function bribeCost(stars) { return Math.round(stars * BRIBE_PER_STAR); }
    // pick a clip from a set, avoiding whatever played last (VO[key] holds the last index)
    function pickClip(arr, key) { const o = arr.filter(Boolean); if (!o.length)
        return null; let i = Math.floor(rng() * o.length); if (o.length > 1 && i === VO[key])
        i = (i + 1) % o.length; VO[key] = i; return o[i]; }
    // a short squelch / static blip through a 2 kHz bandpass, for the radio feel at the start and end of a transmission
    function radioSquelch(t, dur, vol) { const C = AUD.ctx; if (!C || !AUD.nb)
        return; const s = C.createBufferSource(); s.buffer = AUD.nb; s.loop = true; const bp = C.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2000; bp.Q.value = .9; const g = C.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0006, t + dur); s.connect(bp); bp.connect(g); g.connect(AUD.master); s.start(t, Math.random() * .4); s.stop(t + dur + .03); }
    // speak a bribe-scene line at the given playback rate (sets pitch + speed). radio=true runs it through a gentle walkie-talkie band (highpass+lowpass+mild presence boost+a subtle horn send, no distortion so it can't hurt the ear) with soft squelch static — the cop's accept/deny replies; without it the line is clean — the player's offer. Returns its length in seconds, or null when muted / not loaded
    function bribeSay(buf, rate, radio) {
        if (!AUD.ctx || !AUD.on || !buf)
            return null;
        const C = AUD.ctx, t = C.currentTime, s = C.createBufferSource();
        s.buffer = buf;
        const r = rate && rate > 0 ? rate : 1;
        s.playbackRate.value = r;
        const dur = buf.duration / r;
        if (radio) {
            const hp = C.createBiquadFilter();
            hp.type = 'highpass';
            hp.frequency.value = 400;
            hp.Q.value = .7;
            const pk = C.createBiquadFilter();
            pk.type = 'peaking';
            pk.frequency.value = 1700;
            pk.gain.value = 3;
            pk.Q.value = .9;
            const lp = C.createBiquadFilter();
            lp.type = 'lowpass';
            lp.frequency.value = 3000;
            lp.Q.value = .7;
            const horn = C.createDelay(.05);
            horn.delayTime.value = .0026;
            const hfb = C.createGain();
            hfb.gain.value = .12;
            const hsend = C.createGain();
            hsend.gain.value = .18;
            const g = C.createGain();
            g.gain.value = 1;
            s.connect(hp);
            hp.connect(pk);
            pk.connect(lp);
            lp.connect(g);
            lp.connect(horn);
            horn.connect(hfb);
            hfb.connect(horn);
            horn.connect(hsend);
            hsend.connect(g);
            g.connect(AUD.master);
            radioSquelch(t, .03, .025);
            radioSquelch(t + .05 + dur, .04, .02);
        }
        else {
            const g = C.createGain();
            g.gain.value = 1;
            s.connect(g);
            g.connect(AUD.master);
        }
        try {
            if (VO.cur)
                VO.cur.stop();
        }
        catch (e) { }
        s.start(t + .04);
        VO.cur = s;
        return dur;
    }
    // offer a bribe in both Highway Rush (ROAM) and solo Road Race (RACE); online races stay instant so the 10s freeze can't desync the other players
    function bribeEligible() { return (ROAM.on || RACE.on) && !NET.inRace && !BR.on && S.wanted > 0; }
    function caught() { if (bribeEligible())
        offerBribe();
    else
        busted(); }
    function offerBribe() {
        if (BR.on)
            return;
        BR.on = true;
        BR.phase = 'choice';
        BR.t = 10;
        BR.accepted = false;
        BR.stars = Math.max(1, Math.ceil(S.wanted));
        BR.cost = bribeCost(BR.stars);
        BR.afford = S.cash >= BR.cost;
        S.mode = 'bribe';
        P.speed = 0;
        P.bustT = 0;
        $('#brStars').textContent = '★'.repeat(BR.stars);
        $('#brDemand').innerHTML = `The officer wants <b>$${BR.cost.toLocaleString()}</b> to look the other way.`;
        const bb = $('#brBribe');
        bb.disabled = !BR.afford;
        bb.innerHTML = BR.afford ? `Bribe · $${BR.cost.toLocaleString()} <small>(1)</small>` : `Can't afford · $${BR.cost.toLocaleString()}`;
        $('#brStatus').textContent = '';
        $('#brChoice').hidden = false;
        $('#brBar').style.width = '100%';
        $('#bribe').hidden = false;
    }
    function bribeChoose(v) {
        if (!BR.on || BR.phase !== 'choice')
            return;
        if (v) {
            if (!BR.afford)
                return;
            BR.phase = 'offer';
            $('#brChoice').hidden = true;
            $('#brStatus').textContent = 'You slip the officer some cash…';
            BR.wait = 1.3;
        }
        else {
            closeBribe();
            S.mode = 'play';
            busted();
        }
    }
    function startVerdict() { BR.accepted = rng() < .5; BR.phase = 'verdict'; const buf = BR.accepted ? pickClip(VO.accept, 'lastAccept') : pickClip(VO.deny, 'lastDeny'); const d = bribeSay(buf, BRIBE_DEEP, true); BR.wait = Math.max(1.5, (d || 1.9) + .45); $('#brStatus').textContent = BR.accepted ? '💰 The officer takes it…' : '🚔 The officer refuses…'; }
    function acceptBribe() { S.cash = Math.max(0, Math.round(S.cash - BR.cost)); S.wanted = 0; VO.prevW = 0; S.evadeT = 0; clearPolice(); closeBribe(); S.mode = 'play'; P.bustT = 0; toast(`Officer looked the other way<small>−$${BR.cost.toLocaleString()}</small>`); }
    function denyBribe() { closeBribe(); S.mode = 'play'; busted(true); }
    function closeBribe() { const el = $('#bribe'); if (el)
        el.hidden = true; BR.on = false; BR.phase = ''; }
    function bribeTick(dt) {
        if (!BR.on)
            return;
        if (BR.phase === 'choice') {
            BR.t -= dt;
            const f = Math.max(0, BR.t / 10);
            const bar = $('#brBar');
            if (bar)
                bar.style.width = (f * 100) + '%';
            if (BR.t <= 0)
                bribeChoose(false);
        }
        else if (BR.phase === 'offer') {
            BR.wait -= dt;
            if (BR.wait <= 0)
                startVerdict();
        }
        else if (BR.phase === 'verdict') {
            BR.wait -= dt;
            if (BR.wait <= 0) {
                BR.phase = 'done';
                if (BR.accepted)
                    acceptBribe();
                else
                    denyBribe();
            }
        }
    }
    // drive the siren pool: find every active cop (chasing you OR chasing another rider), assign the nearest to the voices, and position each by distance (volume + tone), lateral offset (pan) and closing speed (pitch doppler)
    function sirenUpdate() {
        const C = AUD.ctx, pool = AUD.sirens;
        if (!C || !pool)
            return;
        const t = C.currentTime;
        const live = AUD.on && S.mode === 'play', px = P.x, pz = (P.crashed && P.fall) ? P.fall.fz : P.z, cand = [];
        if (live)
            for (const c of police) {
                if (c.dead || c.retire)
                    continue;
                if (c.tgt ? (c.tgt.wanted > 0 && !c.tgt.out) : S.wanted > 0) {
                    const dx = c.x - px, d = Math.hypot(dx, c.z - pz);
                    if (d < 650)
                        cand.push({ d, dx, vr: (c.z > pz ? 1 : -1) * (c.v - P.speed) });
                }
            }
        cand.sort((a, b) => a.d - b.d);
        for (let i = 0; i < pool.length; i++) {
            const v = pool[i], s = cand[i];
            if (!s) {
                v.g.gain.setTargetAtTime(0, t, .15);
                continue;
            }
            const d = Math.max(5, s.d), g = .09 / (1 + Math.pow(d / 22, 1.6)), fc = Math.max(450, 2800 * Math.exp(-d / 230));
            v.g.gain.setTargetAtTime(g, t, .12);
            v.f.frequency.setTargetAtTime(fc, t, .12);
            if (v.pan.pan)
                v.pan.pan.setTargetAtTime(clamp(s.dx / 20, -1, 1) * .8, t, .12);
            v.o.detune.setTargetAtTime(clamp(s.vr * 12, -180, 180), t, .2);
        }
    }
    /* jobs */
    const MIS = { state: 'idle', nextZ: -350, start: null, end: null, type: null, t: 0, target: 0, reward: 0,
        fail(why) { if (this.state !== 'active')
            return; this.state = 'idle'; clearMarkers(); this.nextZ = P.z - 600; $('#hMission').hidden = true; pop('Job failed: ' + why, 'bad'); } };
    const markerMat = c => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: .38, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    function makeMarker(color, tall) {
        const g = new THREE.Group();
        const m = markerMat(color);
        g.add(new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.6, tall ? 70 : 5, 24, 1, true).translate(0, tall ? 35 : 2.5, 0), m));
        const ar = new THREE.Mesh(new THREE.ConeGeometry(.9, 1.6, 4).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color, fog: false }));
        ar.position.y = 6.5;
        g.add(ar);
        g.userData.ar = ar;
        scene.add(g);
        return g;
    }
    function clearMarkers() { for (const k of ['start', 'end'])
        if (MIS[k]) {
            scene.remove(MIS[k].g);
            MIS[k] = null;
        } }
    function updateMission(dt) {
        if (RACE.on)
            return;
        const M = MIS, hm = $('#hMission');
        if (M.state === 'idle') {
            if (!M.start && P.z < M.nextZ) {
                const z = P.z - R(380, 480), x = pick(SAME);
                M.start = { g: makeMarker(0xffd23f, false), x, z };
                M.type = rng() < .6 ? 'courier' : 'hot';
            }
            if (M.start) {
                const m = M.start;
                place(m.g, m.x, 0, m.z, 0, 0);
                m.g.userData.ar.position.y = 6.5 + Math.sin(clockT * 3) * .4;
                m.g.userData.ar.rotation.y += dt * 2;
                if (S.drive !== 'foot' && !P.crashed && Math.abs(P.z - m.z) < 4 && Math.abs(P.x - m.x) < 4.5) {
                    const dist = R(1800, 2800);
                    M.target = P.z - dist;
                    M.t = Math.round(dist / (M.type === 'hot' ? 31 : 29)) + 12;
                    M.reward = Math.round(dist / 10 / 50) * 50 * (M.type === 'hot' ? 3 : 1) + 250;
                    scene.remove(m.g);
                    M.start = null;
                    M.end = { g: makeMarker(0xff4d4d, true), x: 0, z: M.target };
                    M.state = 'active';
                    if (M.type === 'hot') {
                        S.wanted = Math.max(S.wanted, 2);
                        pop('Hot delivery — the cops are onto you', 'bad');
                    }
                    else
                        pop('Courier job: deliver the package');
                    beep(660, .2);
                }
                else if (P.z < m.z - 60) {
                    scene.remove(m.g);
                    M.start = null;
                    M.nextZ = P.z - 500;
                }
            }
            hm.hidden = true;
            return;
        }
        // active job
        M.t -= dt;
        const m = M.end;
        place(m.g, m.x, 0, m.z, 0, 0);
        m.g.userData.ar.position.y = 6.5 + Math.sin(clockT * 3) * .4;
        const left = Math.max(0, P.z - M.target);
        hm.hidden = false;
        hm.textContent = `${M.type === 'hot' ? 'Hot delivery' : 'Courier'} · ${(left / 1000).toFixed(2)} km · ${Math.floor(Math.max(0, M.t) / 60)}:${String(Math.floor(Math.max(0, M.t) % 60)).padStart(2, '0')} · $${M.reward.toLocaleString()}`;
        hm.style.color = M.t < 10 ? '#ff6b6b' : '';
        if (P.z <= M.target && !P.crashed) {
            if (M.type === 'hot') {
                S.heat = (S.heat || 0) + 1;
                pop('Illegal delivery done · the police are getting aggressive', 'bad');
            }
            S.cash += M.reward;
            M.state = 'idle';
            clearMarkers();
            M.nextZ = P.z - 700;
            hm.hidden = true;
            toast(`Job done!<small>+$${M.reward.toLocaleString()}</small>`);
            beep(880, .25);
            setTimeout(() => { if (!P.crashed)
                $('#center').innerHTML = ''; }, 2200);
        }
        else if (M.t <= 0)
            M.fail('Out of time');
    }
    function promptUpdate() {
        const h = $('#hPrompt');
        let t = '';
        if (S.mode === 'play' && !P.crashed && S.count <= 0) {
            if (S.drive === 'foot') {
                const v = nearestVehicle();
                t = v ? (v.parked ? 'Press F to get in' : v.cop ? 'Press F to steal the police car' : 'Press F to carjack') : '';
            }
            else if (P.speed < 4 && P.speed >= 0 && P.bustT <= 0)
                t = 'Press F to get out';
            if (ZONE.m && Math.abs(P.z - ZONE.z) < 40 && Math.abs(P.x - ZONE.x) < 7 && S.drive !== 'foot')
                t = 'Stop inside the blue ring to enter the Strike Zone';
            else if (S.drive !== 'foot') {
                const J = JN.find(J => !J.decided && J.s + P.z < 320 && J.s + P.z > 0);
                if (J && !t)
                    t = `Junction in ${Math.round(J.s + P.z)} m — ${J.sides.includes('L') ? 'far-left lane turns left' : ''}${J.sides.length > 1 ? ' · ' : ''}${J.sides.includes('R') ? 'right lane turns right' : ''}`;
            }
        }
        h.hidden = !t;
        if (t)
            h.textContent = coarse ? t.replace('Press F', 'Tap F') : t;
    }
    /* ---------- camera ---------- */
    const look = new THREE.Vector3(), camR = { x: 0, z: 0 }, _cw = new THREE.Vector3();
    function updateCamera(dt, rdt) {
        const D = VEH[S.drive];
        let cx, cy, cz, lx, ly, lz;
        if (S.mode === 'menu') {
            const r = 6.5 + D.l * .55, a = clockT * .18;
            cx = P.x + Math.cos(a) * r;
            cy = 1.4 + D.hgt * .7;
            cz = P.z + Math.sin(a) * r;
            lx = P.x;
            ly = D.hgt * .45;
            lz = P.z;
            camera.fov = 50;
        }
        else if (P.crashed) {
            const q = P.dp;
            cx = q.x * .4 + 3.5;
            cy = q.y + 4.5;
            cz = q.z + 11;
            lx = q.x;
            ly = q.y;
            lz = q.z;
            camera.fov = damp(camera.fov, 55, 3, rdt);
        }
        else {
            camX = damp(camX, P.x * .88, 6, rdt);
            camBack = damp(camBack, Math.abs(P.speed) * .028, 2, rdt);
            const u = P.obj.userData, first = S.view === 'first', rear = input.rear;
            if (u.rider)
                u.rider.visible = !first;
            if (u.roof)
                u.roof.visible = !first;
            // in first person, hide your own car body (shell + wheels) so you get a clean cockpit road view instead of staring at your own hood and fenders; bikes keep their handlebar view
            const fpHide = first && D.kind !== 'bike' && D.kind !== 'foot';
            if (u.shell && u.rider === undefined)
                u.shell.visible = !fpHide;
            if (u.wheels)
                for (const w of u.wheels)
                    w.visible = !fpHide;
            if (first) {
                const e = eyeOf(D), dir = rear ? 1 : -1;
                cx = P.x + e.x;
                cy = e.y;
                cz = P.z + e.z;
                lx = P.x + e.x + P.lat * .25 * -dir;
                ly = e.y - .3;
                lz = P.z + e.z + dir * 30;
            }
            else {
                const back = (5 + D.l * .55) + camBack, up = 1.35 + D.hgt * .55;
                if (rear) {
                    cx = camX;
                    cy = up * 1.45 + .6;
                    cz = P.z - back * 1.15 - u.hl * .3;
                    lx = P.x;
                    ly = D.hgt * .3;
                    lz = P.z + 30;
                }
                else {
                    cx = camX;
                    cy = up;
                    cz = P.z + back;
                    lx = P.x * .95 + P.lat * .12;
                    ly = D.hgt * .45;
                    lz = P.z - 14;
                }
            }
            camera.fov = (S.view === 'first' ? 70 : 60) + clamp(P.speed / 90, 0, 1.2) * (rear ? 6 : 15) + punch;
        }
        camR.x = cx;
        camR.z = cz;
        toWorld(cx, cy, cz, _cw);
        toWorld(lx, ly, lz, look);
        if (P.crashed && S.mode === 'play')
            camera.position.lerp(_cw, 1 - Math.exp(-3 * rdt));
        else
            camera.position.copy(_cw);
        punch *= Math.exp(-rdt / .22);
        trauma = Math.max(0, trauma - 1.4 * rdt);
        const base = S.mode === 'play' && !P.crashed ? clamp((P.speed - 55) / 40, 0, 1) * .08 : 0;
        const sh = trauma * trauma + base * base;
        if (sh > 0) {
            camera.position.x += Math.sin(clockT * 37.1) * sh * .6;
            camera.position.y += Math.sin(clockT * 41.7 + 1) * sh * .45;
        }
        camera.lookAt(look);
        if (S.mode === 'play' && !P.crashed && S.view === 'first' && VEH[S.drive].kind === 'bike')
            camera.rotation.z += P.obj.userData.shell.rotation.z * .8;
        if (sh > 0)
            camera.rotation.z += Math.sin(clockT * 29.3 + 2) * sh * .04;
        camera.updateProjectionMatrix();
        sky.position.copy(camera.position);
        sunDir.set(Math.cos(TIMES[S.time].el * Math.PI / 180) * Math.sin(TIMES[S.time].az * Math.PI / 180), Math.sin(TIMES[S.time].el * Math.PI / 180), -Math.cos(TIMES[S.time].el * Math.PI / 180) * Math.cos(TIMES[S.time].az * Math.PI / 180)).normalize();
        sun.position.set(camera.position.x + sunDir.x * 160, sunDir.y * 160, camera.position.z + sunDir.z * 160);
        sun.target.position.set(camera.position.x, 0, camera.position.z);
    }
    /* ---------- atmosphere ---------- */
    let nightK = 0;
    function applyAtmos() {
        const T = TIMES[S.time], W = WEATHER[S.weather];
        const top = new THREE.Color(T.top), hor = new THREE.Color(T.hor), fogc = new THREE.Color(T.fog);
        if (W.tint) {
            const g = new THREE.Color(W.tint).multiplyScalar(T.lum);
            top.lerp(g, W.mix);
            hor.lerp(g, W.mix);
            fogc.lerp(g, Math.min(1, W.mix * 1.15));
        }
        hor.lerp(fogc, .45);
        skyMat.uniforms.top.value.copy(top);
        skyMat.uniforms.hor.value.copy(hor);
        skyMat.uniforms.bot.value.copy(fogc).multiplyScalar(.8);
        skyMat.uniforms.sunCol.value.set(T.sun).multiplyScalar(W.precip || S.weather === 'fog' ? .15 : T.night ? .5 : 1);
        skyMat.uniforms.sunSharp.value = T.night ? 2200 : 600;
        const nf = T.night > .9 ? .62 : 1;
        scene.fog = new THREE.Fog(fogc, W.near * nf, W.far * nf);
        sun.color.set(T.sun);
        sun.intensity = T.sunI * W.sunK;
        hemi.color.copy(top).lerp(new THREE.Color(0xffffff), .5);
        hemi.groundColor.set(MAPS[S.map].ground).multiplyScalar(.35);
        hemi.intensity = T.amb * W.ambK * 1.25;
        renderer.toneMappingExposure = T.exp;
        if (scene.environment)
            scene.environmentIntensity = clamp(.38 - .3 * T.night, .08, .38) * W.ambK; // dim the IBL fill at night and in heavy weather
        nightK = clamp(T.night + W.dark * (T.night > 0 ? 1 : .4), 0, 1);
        const nk = clamp(T.night + W.dark * .6, 0, 1);
        headSpot.intensity = nk * 1800;
        headMat.emissiveIntensity = .4 + nk * 2.5;
        tailMat.emissiveIntensity = .6 + nk * 2;
        tailBase = tailMat.emissiveIntensity;
        glowW.opacity = nk * .85;
        glowR.opacity = nk * .7;
        lampMat.emissiveIntensity = T.night > .4 ? 3 : 0;
        poolMat.opacity = T.night > .4 ? T.night * .55 : 0;
        vpoolMat.opacity = nk * .32;
        buildingMat.emissiveIntensity = T.night * 4;
        facadeMat.emissiveIntensity = T.night * 4;
        const bfog = T.night <= .4;
        if (buildingMat.fog !== bfog) {
            buildingMat.fog = bfog;
            buildingMat.needsUpdate = true;
        }
        if (facadeMat.fog !== bfog) {
            facadeMat.fog = bfog;
            facadeMat.needsUpdate = true;
        }
        stars.material.opacity = T.night > .9 && !W.precip && S.weather !== 'fog' ? .9 : 0;
        roadMat.roughness = W.wet ? .92 - W.wet * .62 : .92;
        roadMat.metalness = W.wet * .3;
        roadMat.color.setScalar(1 - W.wet * .25);
    }
    /* ---------- HUD ---------- */
    const hS = $('#hScore'), hD = $('#hDist'), hB = $('#hBest'), hSp = $('#hSpd'), hN = $('#hNitro'), hR = $('#hRacers'), fx = $('#speedfx'), spvNeedle = $('#spvNeedle'), boostBtn = $('.tboost');
    const SPV_MAX = 320;
    // draw the speedometer dial: ticks every 20 km/h, bold majors + labels every 40, redline from 260
    function buildSpeedo() {
        const g = $('#spvTicks');
        if (!g)
            return;
        const NS = 'http://www.w3.org/2000/svg';
        for (let v = 0; v <= SPV_MAX; v += 20) {
            const a = (-120 + v / SPV_MAX * 240) * Math.PI / 180, si = Math.sin(a), co = Math.cos(a), maj = v % 40 === 0, r1 = maj ? 58 : 64;
            const ln = document.createElementNS(NS, 'line');
            ln.setAttribute('x1', (80 + 72 * si).toFixed(1));
            ln.setAttribute('y1', (80 - 72 * co).toFixed(1));
            ln.setAttribute('x2', (80 + r1 * si).toFixed(1));
            ln.setAttribute('y2', (80 - r1 * co).toFixed(1));
            ln.setAttribute('class', (maj ? 'maj' : '') + (v >= 260 ? ' red' : ''));
            g.appendChild(ln);
            if (maj) {
                const tx = document.createElementNS(NS, 'text');
                tx.setAttribute('x', (80 + 47 * si).toFixed(1));
                tx.setAttribute('y', (80 - 47 * co).toFixed(1));
                tx.textContent = String(v);
                g.appendChild(tx);
            }
        }
    }
    buildSpeedo();
    let hudT = 0;
    function updateHud(rdt) {
        const kmh = Math.round(Math.abs(P.speed) * 3.6);
        hSp.textContent = P.speed < -.05 ? 'R ' + kmh : String(kmh);
        hN.style.transform = `scaleX(${P.nitro})`;
        if (boostBtn) {
            boostBtn.style.setProperty('--nf', P.nitro.toFixed(3));
            boostBtn.classList.toggle('full', P.nitro >= .999);
        }
        if (spvNeedle)
            spvNeedle.setAttribute('transform', `rotate(${(-120 + Math.min(kmh, SPV_MAX) / SPV_MAX * 240).toFixed(1)} 80 80)`);
        fx.style.opacity = S.mode === 'play' && !P.crashed ? clamp((P.speed - 45) / 45, 0, 1) * .28 + (P.wasN ? .18 : 0) : 0;
        hudT -= rdt;
        if (hudT > 0)
            return;
        hudT = .12;
        hS.textContent = Math.round(P.score).toLocaleString();
        $('#hCash').textContent = '$' + String(Math.max(0, Math.round(S.cash))).padStart(8, '0');
        const st = $('#hStars');
        st.innerHTML = '<b>' + '★'.repeat(Math.ceil(S.wanted)) + '</b>' + '★'.repeat(Math.max(0, maxW() - Math.ceil(S.wanted)));
        st.classList.toggle('flash', S.wanted > 0 && S.evadeT > 1);
        hD.textContent = (P.dist / 1000).toFixed(2) + ' km';
        hB.textContent = 'best ' + Math.max(best, Math.round(P.score)).toLocaleString();
        if (RACE.on) {
            const st = raceStandings(), ps = totS(P);
            hR.hidden = false;
            hR.innerHTML = '';
            let pos = 1;
            st.forEach((r, i) => { if (r.me)
                pos = i + 1; const li = document.createElement('li'); if (r.me)
                li.className = 'me';
            else if (r.down || r.out)
                li.className = 'dead'; if (i < 3)
                li.classList.add('top3'); const a = document.createElement('span'); a.textContent = `${i + 1}. ${r.n}`; const b = document.createElement('span'); const g = Math.round(r.s - ps); b.textContent = r.me ? 'you' : r.out ? 'arrested' : r.done ? fmtT(r.time) : r.down ? 'down' : (g > 0 ? '+' : '') + g + ' m'; li.append(a, b); hR.append(li); });
            const hm = $('#hMission');
            hm.hidden = false;
            hm.textContent = RACE.pdone ? `Finished P${pos} · ${fmtT(RACE.ptime)}` : `Lap ${Math.min(P.lap + 1, RACE.laps)}/${RACE.laps} · P${pos}/${st.length} · ${Math.max(0, (RACE.L * RACE.laps - ps) / 1000).toFixed(2)} km to go · ${fmtT(RACE.t)} · packages ${RACE.taken}${P.speedMul > 1.001 ? ` · bike +${Math.round((P.speedMul - 1) * 100)}%` : ''}`;
            return;
        }
        hR.hidden = !RACE.on && !bots.length;
        if (hR.hidden)
            return;
        const list = [{ n: S.name, z: P.z, me: true }, ...bots.map(b => ({ n: b.name, z: b.z, dead: b.dead }))].sort((a, b) => a.z - b.z);
        hR.innerHTML = '';
        list.forEach((r, i) => { const li = document.createElement('li'); if (r.me)
            li.className = 'me';
        else if (r.dead)
            li.className = 'dead'; if (i < 3)
            li.classList.add('top3'); const a = document.createElement('span'); a.textContent = `${i + 1}. ${r.n}`; const b = document.createElement('span'); const g = Math.round(P.z - r.z); b.textContent = r.me ? 'you' : r.dead ? 'wrecked' : (g > 0 ? '+' : '') + g + ' m'; li.append(a, b); hR.append(li); });
    }
    /* ---------- menu UI ---------- */
    function chips(el, obj, key, label = v => obj[v].name, after) { el.innerHTML = ''; for (const k of Object.keys(obj)) {
        const b = document.createElement('button');
        b.className = 'chip';
        b.textContent = label(k);
        b.setAttribute('aria-pressed', S[key] === k);
        b.onclick = () => { S[key] = k; saveSettings(); [...el.children].forEach(c => c.setAttribute('aria-pressed', c === b)); after && after(); };
        el.append(b);
    } }
    function modeUI() {
        const f = S.gmode === 'fps';
        $('#fpsSec').hidden = !f;
        document.querySelectorAll('[data-hw]').forEach(e => e.hidden = f);
        $('#mapLbl').textContent = f ? 'Theme' : 'Map';
        $('#start').textContent = f ? 'Start 5v5 match' : S.gmode === 'race' ? `Start ${S.laps || 3}-lap race (bikes)` : 'Start driving';
        $('#lapSec').hidden = S.gmode !== 'race';
        {
            const rk = $('#raceKind');
            rk.innerHTML = '';
            for (const [k, l] of [[false, 'Solo vs AI'], [true, 'Online']]) {
                const b = document.createElement('button');
                b.className = 'chip';
                b.textContent = l;
                b.setAttribute('aria-pressed', !!S.online === k);
                if (k && !NET.avail)
                    b.disabled = true;
                b.onclick = () => { S.online = k; modeUI(); };
                rk.append(b);
            }
            const on = $('#onlineNote');
            on.hidden = NET.avail;
            on.textContent = 'Online races need the Highway Rush server. Open the game from the website to race real players.';
            if (!NET.avail)
                S.online = false;
            if (S.gmode === 'race' && S.online)
                $('#start').textContent = 'Find an online race';
        }
        {
            const lp = $('#laps');
            lp.innerHTML = '';
            for (const n of [3, 5]) {
                const b = document.createElement('button');
                b.className = 'chip';
                b.textContent = n + ' laps';
                b.setAttribute('aria-pressed', (S.laps || 3) === n);
                b.onclick = () => { S.laps = n; saveSettings(); modeUI(); };
                lp.append(b);
            }
        }
        const ar = $('#arenas');
        ar.innerHTML = '';
        FPS_MAPS[S.map].forEach((m, i) => { const b = document.createElement('button'); b.className = 'chip'; b.textContent = m.name; b.setAttribute('aria-pressed', S.arena === i); b.onclick = () => { S.arena = i; modeUI(); }; ar.append(b); });
        const sd = $('#sides');
        sd.innerHTML = '';
        for (const [k, l] of [['att', 'Attackers'], ['def', 'Defenders']]) {
            const b = document.createElement('button');
            b.className = 'chip';
            b.textContent = l;
            b.setAttribute('aria-pressed', S.side === k);
            b.onclick = () => { S.side = k; modeUI(); };
            sd.append(b);
        }
    }
    function launchFPS(from, arena, side) {
        S.name = ($('#name').value || S.name || 'Player 1').trim().slice(0, 14) || 'Player 1';
        audioInit();
        if (AUD.ctx) {
            AUD.ctx.resume().catch(() => { });
            AUD.eg.gain.value = 0;
            AUD.ng.gain.value = 0;
        }
        if (AUD.sirens)
            for (const v of AUD.sirens)
                v.g.gain.value = 0;
        S.fpsFrom = from;
        S.mode = 'fps';
        for (const id of ['#menu', '#hud', '#pause', '#zone', '#touch'])
            $(id).hidden = true;
        $('#speedfx').style.opacity = 0;
        fps.start({ theme: S.map, map: arena, team: side, name: S.name, from });
    }
    function fpsExit(r) {
        if (S.fpsFrom === 'highway') {
            S.mode = 'play';
            $('#hud').hidden = false;
            $('#touch').hidden = !coarse;
            if (r.won) {
                S.cash += 2000;
                toast('Match won!<small>+$2,000</small>');
                setTimeout(() => { if (!P.crashed)
                    $('#center').innerHTML = ''; }, 2500);
            }
            ZONE.clear();
            ZONE.nextZ = P.z - 1300;
        }
        else {
            S.mode = 'menu';
            toMenu();
        }
    }
    const fps = createFPS({ renderer, canvas, coarse, audio: () => AUD, onExit: fpsExit });
    /* strike zone checkpoints on the highway */
    const ZONE = { m: null, x: 6.6, z: 0, nextZ: -700, arena: 0, side: 'att', clear() { if (this.m) {
            scene.remove(this.m);
            this.m = null;
        } } };
    function zoneMarker() {
        const g = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color: 0x3ee6ff, transparent: true, opacity: .35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
        g.add(new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, 60, 28, 1, true).translate(0, 30, 0), m));
        const ring = new THREE.Mesh(new THREE.RingGeometry(3.4, 4.2, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x3ee6ff, fog: false, side: THREE.DoubleSide }));
        ring.position.y = .12;
        g.add(ring);
        const lab = labelSprite('STRIKE ZONE · 5v5', '#3ee6ff');
        lab.scale.set(9, 2.25, 1);
        lab.position.y = 8;
        g.add(lab);
        scene.add(g);
        return g;
    }
    function updateZone() {
        if (RACE.on)
            return;
        if (S.drive === 'foot' || P.crashed)
            return;
        if (!ZONE.m && P.z < ZONE.nextZ) {
            ZONE.z = P.z - R(500, 650);
            ZONE.x = RW.half - 1.4;
            ZONE.m = zoneMarker();
        }
        if (!ZONE.m)
            return;
        place(ZONE.m, ZONE.x, 0, ZONE.z, 0, 0);
        const near = Math.abs(P.z - ZONE.z) < 7 && Math.abs(P.x - ZONE.x) < 5.5;
        if (near && P.speed < 2.5 && S.count <= 0) {
            openZone();
            return;
        }
        if (P.z < ZONE.z - 70) {
            ZONE.clear();
            ZONE.nextZ = P.z - 900;
        }
    }
    function openZone() { S.mode = 'zone'; if (AUD.ctx) {
        AUD.eg.gain.value = 0;
    } const z = $('#zone'); z.hidden = false; ZONE.arena = 0; ZONE.side = S.side || 'att'; renderZone(); }
    function renderZone() {
        const a = $('#zArenas');
        a.innerHTML = '';
        FPS_MAPS[S.map].forEach((m, i) => { const b = document.createElement('button'); b.className = 'chip'; b.textContent = m.name; b.setAttribute('aria-pressed', ZONE.arena === i); b.onclick = () => { ZONE.arena = i; renderZone(); }; a.append(b); });
        const sd = $('#zSides');
        sd.innerHTML = '';
        for (const [k, l] of [['att', 'Attackers'], ['def', 'Defenders']]) {
            const b = document.createElement('button');
            b.className = 'chip';
            b.textContent = l;
            b.setAttribute('aria-pressed', ZONE.side === k);
            b.onclick = () => { ZONE.side = k; renderZone(); };
            sd.append(b);
        }
    }
    $('#zGo').onclick = () => { $('#zone').hidden = true; launchFPS('highway', ZONE.arena, ZONE.side); };
    $('#zSkip').onclick = () => { $('#zone').hidden = true; ZONE.clear(); ZONE.nextZ = P.z - 900; S.mode = 'play'; };
    function buildMenu() {
        const md = $('#modes');
        md.innerHTML = '';
        for (const [k, l] of [['highway', 'Highway Rush'], ['race', 'Road Race']]) {
            const b = document.createElement('button');
            b.className = 'chip';
            b.textContent = l;
            b.setAttribute('aria-pressed', S.gmode === k);
            b.onclick = () => { S.gmode = k; [...md.children].forEach(c => c.setAttribute('aria-pressed', c === b)); modeUI(); };
            md.append(b);
        }
        const cars = $('#cars');
        cars.innerHTML = '';
        for (const [k, d] of Object.entries(VEH)) {
            if (d.menu === false)
                continue;
            const b = document.createElement('button');
            b.className = 'car';
            b.setAttribute('aria-pressed', S.veh === k);
            const st = (n, v) => `<div class="stat">${n}<i style="--v:${Math.round(clamp(v, 0, 1) * 100)}%"></i></div>`;
            b.innerHTML = `<strong>${d.name}</strong>${st('Speed', d.top / 90)}${st('Accel', d.accel / 15)}${st('Handling', d.handling / 1.25)}`;
            b.onclick = () => { const was = lanesFor(S.veh); S.veh = S.drive = k; saveSettings(); [...cars.children].forEach(c => c.setAttribute('aria-pressed', c === b)); makePlayer(); if (lanesFor(k) !== was) {
                buildEnv(S.map);
                applyAtmos();
            }
            else
                resetPlayer(); };
            cars.append(b);
        }
        chips($('#maps'), MAPS, 'map', undefined, () => { buildEnv(S.map); applyAtmos(); S.arena = 0; modeUI(); });
        modeUI();
        chips($('#times'), TIMES, 'time', undefined, applyAtmos);
        chips($('#weathers'), WEATHER, 'weather', undefined, applyAtmos);
        const gh = { 0: { name: 'None' }, 2: { name: '2' }, 3: { name: '3' }, 5: { name: '5' } };
        const ge = $('#ghosts');
        ge.innerHTML = '';
        for (const k of Object.keys(gh)) {
            const b = document.createElement('button');
            b.className = 'chip';
            b.textContent = gh[k].name;
            b.setAttribute('aria-pressed', S.ghosts == k);
            b.onclick = () => { S.ghosts = +k; saveSettings(); [...ge.children].forEach(c => c.setAttribute('aria-pressed', c === b)); };
            ge.append(b);
        }
        const DL = { light: 'Light', normal: 'Normal', heavy: 'Heavy', rush: 'Rush hour' }, de = $('#dens');
        de.innerHTML = '';
        for (const k of Object.keys(DL)) {
            const b = document.createElement('button');
            b.className = 'chip';
            b.textContent = DL[k];
            b.setAttribute('aria-pressed', S.density === k);
            b.onclick = () => { S.density = k; saveSettings(); [...de.children].forEach(c => c.setAttribute('aria-pressed', c === b)); makeTraffic(trafficCount()); initTraffic(); };
            de.append(b);
        }
        $('#name').value = S.name;
    }
    /* ---------- loop ---------- */
    buildMenu();
    makePlayer();
    makeTraffic(trafficCount());
    buildEnv(S.map);
    applyAtmos();
    $('#loading').hidden = true;
    let last = performance.now();
    function frame(now) {
        requestAnimationFrame(frame);
        const rdt = Math.min(.05, (now - last) / 1000);
        last = now;
        if (coarse) {
            hrCheckOrientation();
            adaptRes(rdt);
        }
        if (fps.active()) {
            fps.frame(rdt);
            return;
        }
        if (S.mode === 'bribe') {
            bribeTick(rdt);
            renderer.render(scene, camera);
            return;
        }
        if (S.mode === 'paused' || S.mode === 'zone') {
            renderer.render(scene, camera);
            return;
        }
        let dt = rdt * slowmo;
        if (hitstop > 0) {
            hitstop -= rdt;
            dt = 0;
        }
        if (slowT > 0)
            slowT -= rdt;
        else
            slowmo = damp(slowmo, 1, 3, rdt);
        clockT += rdt;
        readInput(rdt);
        if (S.mode === 'play') {
            if (S.count > 0) {
                S.count -= rdt;
                const n = S.count > 0 ? Math.ceil(S.count) : 0;
                if (n !== lastBeep) {
                    lastBeep = n;
                    if (n > 0) {
                        $('#center').textContent = n;
                        beep(440);
                    }
                    else {
                        $('#center').textContent = 'GO!';
                        beep(880, .35);
                        setTimeout(() => { if (!P.crashed && $('#center').textContent === 'GO!')
                            $('#center').textContent = ''; }, 800);
                    }
                }
            }
            if (P.crashed) {
                if (P.fall)
                    updatePlayerFall(dt);
                else
                    updateCrash(dt, rdt);
            }
            else if (S.drive === 'foot')
                updateFoot(dt);
            else
                updatePlayer(dt);
            updateBalance(dt);
            P.copHitCD -= dt;
            updatePolice(dt);
            updateNPCs(dt);
            focusZ = P.crashed ? P.dp.z : P.z;
            if (S.count <= 0 && !S.done)
                S.raceT += rdt;
            updateBots(dt);
            updateRace(dt);
            netFrame(dt);
            updateRoam(dt);
            updateScreams();
        }
        else {
            place(P.obj, P.x, 0, P.z, 0);
            focusZ = P.z;
        }
        updateTraffic(dt);
        updateWorld();
        updateCamera(dt, rdt);
        fire.update(dt);
        smoke.update(dt);
        updatePrecip(dt);
        flash.intensity *= Math.exp(-rdt * 6);
        if (S.mode === 'play') {
            updateHud(rdt);
            promptUpdate();
        }
        audioUpdate();
        enginesUpdate();
        if (S.mode !== 'play' && AUD.sirens)
            for (const v of AUD.sirens)
                v.g.gain.value = 0;
        renderer.render(scene, camera);
    }
    requestAnimationFrame(frame);
    if (new URLSearchParams(location.search).has('debug'))
        window.__hr = { P, S, RACE, NET, police, traffic, raceS, hitEnt, playerAttack };
}
