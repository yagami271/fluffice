// The native strip: plushes on the edge of the Dock or the taskbar, and a felt basket in the corner.
// Out: those with something to tell you, at most five. In the basket: the others.
// A click on a plush brings its session to the front (its Terminal or iTerm tab, or its app) and puts the plush
// in the basket until its session has something new to say. A click on the basket lifts everyone out of it,
// with their names: a click on one opens its session too.
// Nothing is drawn while nothing moves.
import * as THREE from 'three';
import { createAlerts, newsIn } from './alerts.js';
import { ago, buildCreature, colorOf, patternOf } from './creature.js';
import { lang, projectName, T, titleName } from './i18n.js';
import { box, canvasTexture, damp, dispose, fitText, FONT, felt, inkOn, lerp, matte, mesh, swatch } from './util.js';

const tauri = window.__TAURI__;
const demo = !tauri || new URLSearchParams(location.search).has('demo');
const invoke = (cmd, args) => tauri?.core.invoke(cmd, args) ?? Promise.resolve();
const report = (message) => invoke('log', { message: String(message) }).catch(() => {});
addEventListener('error', (e) => report(`${e.message} (${e.filename}:${e.lineno})`));
addEventListener('unhandledrejection', (e) => report(`unhandled: ${e.reason?.stack ?? e.reason}`));
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const PX = 80; // CSS pixels per world unit: a plush stands about 95 px tall
const TILT = 0.17; // the camera looks down a little, as in the office
const GROUND = 3 / PX; // feet rest 3 px above the bottom of the strip
const MAX_OUT = 5; // plushes out at most
const WIDE = 1.75, NARROW = 1.25; // room for a plush holding a sign, or not
const BED = { r: 0.56, tube: 0.16, depth: 0.72 }; // ring radius, roll thickness, how deep it is for its width
const BED_W = 2 * (BED.r + BED.tube);
const PEEK = [[0], [-0.2, 0.2], [0, -0.34, 0.34]]; // heads sticking out of the basket, the newest in the middle
const FAN = { gap: 0.95, y: 1.62, scale: 0.42 }; // the plushes lifted out of the basket, with their names
const WAVE_EVERY = 12, WAVE_FOR = 4, JUMP = calm ? 0.05 : 0.7; // seconds
const SCALE = { ask: 1, done: 1, work: 0.86, rest: 0.82, sleep: 0.78 };
const RANK = { ask: 0, done: 1, work: 2, rest: 3, sleep: 4 };
const SAY = lang === 'fr'
  ? { approval: 'Coucou ! J’ai besoin de ton OK', question: 'Coucou ! J’ai une question' }
  : { approval: 'Hey! I need your OK', question: 'Hey! I have a question' };

// ---------- Scene ----------

const canvas = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
renderer.setClearColor(0x000000, 0);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight('#fff4e6', '#6d5a66', 2.3));
const sun = new THREE.DirectionalLight('#fff0d8', 2.6);
sun.position.set(-4, 7, 9);
scene.add(sun);
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 80);
camera.rotation.x = -TILT;

// ---------- The basket: a round felt bed, sage green, with running stitches ----------

const basket = (() => {
  const g = new THREE.Group();
  const body = new THREE.Group(); // what squashes when a plush lands
  g.add(body);
  scene.add(g);
  const oval = (m) => { m.scale.z = BED.depth; return m; };
  oval(mesh(new THREE.CylinderGeometry(BED.r + BED.tube * 0.8, BED.r + BED.tube * 0.6, 0.12, 48), felt('#7f9b7b'), body, [0, 0.06, 0], false));
  oval(mesh(new THREE.CylinderGeometry(BED.r - 0.02, BED.r - 0.02, 0.05, 40), felt('#eee1ca'), body, [0, 0.13, 0], false));
  const rollY = BED.tube + 0.05;
  const roll = mesh(new THREE.TorusGeometry(BED.r, BED.tube, 18, 64), felt('#9db797'), body, [0, rollY, 0], false);
  roll.rotation.x = Math.PI / 2;
  roll.scale.y = BED.depth; // after the turn, its y is the depth

  const n = 40, stitches = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.011, 0.05, 2, 6), matte('#f7efe0'), n);
  const o = new THREE.Object3D(), up = new THREE.Vector3(0, 1, 0), along = new THREE.Vector3(), round = BED.r + BED.tube * 0.5;
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    o.position.set(Math.cos(t) * round, rollY + BED.tube * 0.9, Math.sin(t) * round * BED.depth);
    o.quaternion.setFromUnitVectors(up, along.set(-Math.sin(t), 0, Math.cos(t) * BED.depth).normalize());
    o.updateMatrix();
    stitches.setMatrixAt(i, o.matrix);
  }
  body.add(stitches);

  // A fabric label sewn on the front: how many you cannot see.
  const tex = canvasTexture(192, 120, () => {});
  const tag = mesh(new THREE.PlaneGeometry(0.34, 0.21), new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.95 }), body, null, false);
  const at = 0.6, far = BED.r + BED.tube;
  tag.position.set(Math.sin(at) * far, rollY - 0.01, Math.cos(at) * far * BED.depth + 0.07);
  tag.rotation.set(0, Math.atan2(Math.sin(at) * BED.depth, Math.cos(at)), -0.12);
  tag.visible = false;
  let drawn = '';

  let pouf = 0;
  return {
    g,
    // Saffron when one of those inside needs you.
    label(count, hot) {
      const key = `${count}|${hot}`;
      if (key === drawn) return;
      drawn = key;
      tag.visible = count > 0;
      if (!count) return;
      tex.redraw((ctx, w, h) => {
        ctx.fillStyle = hot ? '#ffb92a' : '#f8f0e1';
        ctx.beginPath(); ctx.roundRect(4, 4, w - 8, h - 8, 24); ctx.fill();
        ctx.setLineDash([9, 7]); ctx.lineWidth = 4; ctx.strokeStyle = hot ? 'rgba(90,50,0,.45)' : 'rgba(120,96,70,.45)';
        ctx.beginPath(); ctx.roundRect(16, 16, w - 32, h - 32, 14); ctx.stroke();
        ctx.fillStyle = hot ? '#2e1a00' : '#4d3b2c';
        ctx.font = `800 ${count < 100 ? 64 : 50}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(`+${count}`, w / 2, h / 2 + 3);
      });
    },
    bounce() { if (!calm) pouf = 1; },
    // How far the heads inside sink while it squashes.
    sink: () => (1 - body.scale.y) * 0.6,
    // Squash, stretch, settle. True while it still moves.
    update(dt) {
      if (pouf <= 0) return false;
      pouf = Math.max(0, pouf - dt / 0.45);
      const k = Math.sin((1 - pouf) * Math.PI * 2) * pouf;
      body.scale.set(1 + 0.07 * k, 1 - 0.12 * k, 1 + 0.07 * k);
      return pouf > 0;
    },
  };
})();

// ---------- Layout ----------

let halfWidth = 1, bedX = 0;
function resize() {
  const w = innerWidth, h = innerHeight;
  halfWidth = w / 2 / PX;
  const halfHeight = h / 2 / PX;
  Object.assign(camera, { left: -halfWidth, right: halfWidth, top: halfHeight, bottom: -halfHeight });
  // Put the ground on the bottom edge: with the camera tilted, solve for its height.
  const z = 30;
  camera.position.set(0, (halfHeight - GROUND + z * Math.sin(TILT)) / Math.cos(TILT), z);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(); // places on screen are worked out before the first drawing
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(w, h, false);
  bedX = halfWidth - 0.35 - BED_W / 2;
  basket.g.position.x = bedX;
}

const roomFor = () => Math.max(1, Math.min(MAX_OUT, Math.floor((2 * halfWidth - BED_W - 1) / WIDE)));
const fanRoom = () => Math.max(1, Math.floor((bedX + halfWidth - 0.6) / FAN.gap) + 1);
const signed = (mood) => mood === 'ask' || mood === 'done';
const order = (a, b) => RANK[a.mood] - RANK[b.mood] || a.since - b.since || (a.id < b.id ? -1 : 1);
const side = (zone) => (zone === 'out' || zone === 'leaving' ? 'out' : zone === 'fan' ? 'fan' : 'in');

// ---------- Plushes ----------

const bubbles = document.getElementById('bubbles');
const names = document.getElementById('names');
const panel = document.getElementById('fan');
const busy = document.getElementById('busy');
let sessions = new Map(), fanOpen = false, inBasket = 0, busyInside = 0;
const actors = new Map();

function makeActor(s, from) {
  const c = buildCreature(s);
  scene.add(c.root);
  const bubble = Object.assign(document.createElement('div'), { className: 'bubble' });
  bubbles.append(bubble);
  const a = { id: s.id, s, c, bubble, name: null, x: from.x, y: from.y, z: from.z ?? 0, tilt: from.tilt ?? 0, scale: from.s, to: from, zone: null, path: null, mood: null, moodAt: 0, busy: 0 };
  actors.set(s.id, a);
  return a;
}

function drop(a) {
  scene.remove(a.c.root);
  dispose(a.c.root);
  a.bubble.remove();
  a.name?.remove();
  actors.delete(a.id);
}

function setMood(a, mood) {
  if (mood === a.mood) return;
  a.mood = mood;
  a.c.setMood(mood);
  a.moodAt = performance.now();
  a.busy = 1.5; // let the pose settle
}

function drawSign(a) {
  if (a.zone !== 'out' || !signed(a.s.mood)) return;
  const s = a.s, when = s.mood === 'done' ? ago(Date.now() - s.since) : T.now;
  a.c.sign.draw({ project: projectName(s), title: titleName(s), color: colorOf(s.look), pattern: patternOf(s.look), need: s.need }, s.mood, when);
}

// Its project, and what it was doing, under a plush lifted out of the basket.
function nameTag(a) {
  if (!a.name) {
    a.name = Object.assign(document.createElement('div'), { className: 'name' });
    a.name.append(document.createElement('b'), document.createElement('small'));
    names.append(a.name);
  }
  const [project, title] = a.name.children;
  project.textContent = projectName(a.s);
  title.textContent = titleName(a.s);
}

// A plush at work types on its laptop. You see the back of the lid, in its project's colors and with
// its name; the screen lights its face. Turned a little, so that it reads as a laptop and not as a sign.
function laptop(a) {
  const g = new THREE.Group(), shell = matte('#d9dde2', { roughness: 0.45, metalness: 0.25 });
  box(0.6, 0.03, 0.36, 0.014, shell, g, [0, 0, 0]);
  const deck = mesh(new THREE.PlaneGeometry(0.54, 0.3), new THREE.MeshStandardMaterial({ map: keyboard(), roughness: 0.7 }), g, [0, 0.0155, -0.02], false);
  deck.rotation.set(-Math.PI / 2, 0, Math.PI);
  const hinge = new THREE.Group();
  hinge.position.set(0, 0.012, 0.17);
  hinge.rotation.x = 0.22; // the lid leans away from the plush
  g.add(hinge);
  box(0.6, 0.36, 0.022, 0.018, shell, hinge, [0, 0.18, 0]);
  const screen = mesh(new THREE.PlaneGeometry(0.54, 0.31), new THREE.MeshBasicMaterial({ color: '#d6ebff', toneMapped: false }), hinge, [0, 0.185, -0.0125], false);
  screen.rotation.y = Math.PI;
  mesh(new THREE.PlaneGeometry(0.56, 0.33), new THREE.MeshStandardMaterial({ map: lidLabel(a.s), roughness: 0.8 }), hinge, [0, 0.18, 0.0125], false);
  // The screen's light, spilling over the top of the lid onto the face.
  const halo = canvasTexture(64, 64, (ctx, w, h) => {
    const grad = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    grad.addColorStop(0, 'rgba(170,215,255,.9)'); grad.addColorStop(1, 'rgba(170,215,255,0)');
    ctx.fillStyle = grad; ctx.fillRect(0, 0, w, h);
  });
  mesh(new THREE.PlaneGeometry(0.95, 0.6), new THREE.MeshBasicMaterial({ map: halo, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), g, [0, 0.4, 0.02], false);
  const source = new THREE.Object3D();
  source.position.set(0, 0.2, -0.04);
  g.add(source);
  g.userData.source = source;
  g.position.set(0, 0.34, 0.55);
  g.rotation.y = 0.32;
  a.c.root.add(g);
  return g;
}

function keyboard() {
  return canvasTexture(192, 108, (ctx, w, h) => {
    ctx.fillStyle = '#cfd4da'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#3b4049';
    for (let row = 0; row < 4; row++) for (let col = 0; col < 12; col++) { ctx.beginPath(); ctx.roundRect(10 + col * 14.5, 8 + row * 14, 11.5, 11, 2); ctx.fill(); }
    ctx.fillStyle = '#bcc2c9'; ctx.beginPath(); ctx.roundRect(w / 2 - 28, 70, 56, 32, 5); ctx.fill();
  });
}

function lidLabel(s) {
  const color = colorOf(s.look), name = projectName(s);
  return canvasTexture(340, 200, (ctx, w, h) => {
    ctx.beginPath(); ctx.roundRect(0, 0, w, h, 22); ctx.clip();
    swatch(ctx, 0, 0, w, h, color, patternOf(s.look));
    ctx.fillStyle = inkOn(color); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const fit = fitText(ctx, name, { width: w - 30, size: 118, min: 52, weight: 800, split: 80 });
    fit.lines.forEach((line, i) => ctx.fillText(line, w / 2, h / 2 + (i - (fit.lines.length - 1) / 2) * fit.size * 0.96 + 6));
  });
}

// The screens' light on the faces: a few lights moved from plush to plush, always as many, so that nothing recompiles.
const screenLights = Array.from({ length: MAX_OUT }, () => {
  const light = new THREE.PointLight('#cfe6ff', 0, 1.1, 2);
  scene.add(light);
  return light;
});
function lightFaces() {
  const lit = [...actors.values()].filter((a) => a.laptop?.visible && a.zone === 'out' && !a.path);
  screenLights.forEach((light, i) => {
    const a = lit[i];
    light.intensity = a ? 0.08 * a.scale : 0;
    if (!a) return;
    a.c.root.updateMatrixWorld(true);
    light.position.setFromMatrixPosition(a.laptop.userData.source.matrixWorld);
  });
}

// Typing dots over the basket: how many of those inside are still at work.
function drawBusy() {
  const on = busyInside > 0 && !fanOpen;
  busy.classList.toggle('on', on);
  if (!on) return;
  busy.lastElementChild.textContent = busyInside > 1 ? String(busyInside) : '';
  const [x, y] = toScreen(bedX - 0.3, 0.98);
  busy.style.left = `${x}px`; busy.style.top = `${y}px`;
}

function cheer(a) {
  if (calm) return;
  a.c.cheer();
  a.busy = Math.max(a.busy, 1.2);
}

// Moves a plush to its zone. Between the row, the basket and the lifted row it jumps.
function place(s, zone, to, delay = 0) {
  let a = actors.get(s.id);
  const fresh = !a;
  if (fresh) a = makeActor(s, side(zone) === 'in' ? to : { x: bedX, y: 0.1, s: 0.3 });
  if (fresh ? side(zone) !== 'in' : side(a.zone) !== side(zone)) a.path = { from: { x: a.x, y: a.y, z: a.z, s: a.scale }, u: -delay };
  a.s = s; a.zone = zone; a.to = { z: 0, tilt: 0, ...to };
  const pose = zone === 'out' ? (s.mood === 'sleep' ? 'rest' : s.mood)
    : zone === 'fan' ? (s.mood === 'work' ? 'work' : 'wait')
    : s.mood === 'ask' ? 'wait' : s.mood === 'sleep' ? 'sleep' : 'rest';
  setMood(a, pose);
  const typing = s.mood === 'work' && side(zone) !== 'in';
  if (typing && !a.laptop) a.laptop = laptop(a);
  if (a.laptop) a.laptop.visible = typing;
  drawSign(a);
  if (zone === 'fan') nameTag(a);
}

function arrange() {
  const list = [...sessions.values()];
  const out = list.filter((s) => !s.tucked && (s.mood === 'ask' || s.mood === 'done' || s.mood === 'work')).sort(order).slice(0, roomFor());
  const outside = new Set(out.map((s) => s.id));
  const inside = list.filter((s) => !outside.has(s.id)).sort((a, b) => RANK[a.mood] - RANK[b.mood] || b.since - a.since);
  inBasket = inside.length;
  busyInside = inside.filter((s) => s.mood === 'work').length;
  if (!inside.length) fanOpen = false;
  let edge = bedX - BED_W / 2 - 0.25;
  for (const s of out) {
    const w = signed(s.mood) ? WIDE : NARROW;
    place(s, 'out', { x: edge - w / 2, y: 0, s: SCALE[s.mood] });
    edge -= w;
  }
  const lifted = fanOpen ? Math.min(inside.length, fanRoom()) : 0;
  const peeking = Math.min(PEEK.length, inside.length - lifted);
  inside.forEach((s, k) => {
    if (k < lifted) return place(s, 'fan', { x: bedX - k * FAN.gap, y: FAN.y, s: FAN.scale }, k * 0.06);
    const p = k - lifted;
    if (p >= peeking) return place(s, 'inside', { x: bedX, y: 0.05, s: 0.001 });
    const x = PEEK[peeking - 1][p];
    place(s, 'peek', { x: bedX + x, y: 0.1, s: 0.5, z: x ? -0.06 : 0.04, tilt: -x * 0.4 });
  });
  basket.label(inside.length - lifted - peeking, inside.some((s) => s.mood === 'ask'));
  drawBusy();
  // A session that ended jumps into the basket, then leaves.
  for (const a of actors.values()) {
    if (sessions.has(a.id) || a.zone === 'leaving') continue;
    if (side(a.zone) === 'in') { drop(a); continue; }
    a.zone = 'leaving'; a.to = { x: bedX, y: 0.05, z: 0, tilt: 0, s: 0.001 }; a.path = { from: { x: a.x, y: a.y, z: a.z, s: a.scale }, u: 0 };
  }
}

const debug = new URLSearchParams(location.search).has('debug');
// The demo stays silent: a web page has no business making noise on its own.
const alerts = demo ? null : createAlerts({ onPlay: (name, state) => { if (debug) report(`sound: ${name} (${state})`); } });
const moods = new Map(); // as last heard, to tell what is new

function show(list) {
  const news = newsIn(moods, list);
  moods.clear();
  for (const s of list) moods.set(s.id, s.mood);
  sessions = new Map(list.map((s) => [s.id, s]));
  arrange();
  kick();
  for (const s of news) alerts?.alert(s.mood, { look: s.look, x: actors.get(s.id)?.to.x }).catch(report);
  if (debug) report(`shown: ${[...actors.values()].map((a) => `${a.s.project || '-'}/${a.s.mood}${a.s.tucked ? '*' : ''}→${a.zone}`).join(', ') || 'nobody'}`);
}

// ---------- Clicks ----------

const v = new THREE.Vector3();
const toScreen = (x, y) => { v.set(x, y, 0).project(camera); return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight]; };
let boxes = [], sent = '', basketRect = null, panelRect = null;

// Where the cursor catches clicks; everywhere else they go to the window below.
function measure() {
  boxes = [...actors.values()].filter((a) => (a.zone === 'out' || a.zone === 'fan') && !a.path).map((a) => {
    const half = (signed(a.mood) ? 0.72 : 0.55) * a.scale, top = a.y + (a.c.height + 0.4) * a.scale;
    const [x0, y1] = toScreen(a.x - half, a.y), [x1, y0] = toScreen(a.x + half, top);
    return { a, rect: [x0, y0, x1 - x0, y1 - y0].map(Math.round) };
  });
  const [bx0, by1] = toScreen(bedX - BED_W / 2, 0), [bx1, by0] = toScreen(bedX + BED_W / 2, 0.8);
  basketRect = inBasket ? [bx0, by0, bx1 - bx0, by1 - by0].map(Math.round) : null;
  const rects = [...boxes.map((b) => b.rect), basketRect, panelRect].filter(Boolean);
  const json = JSON.stringify(rects);
  if (json !== sent) { sent = json; invoke('set_hitboxes', { boxes: rects }).catch(report); }
}

// The card behind the lifted plushes, with its tip toward the basket.
function drawPanel() {
  const lifted = [...actors.values()].filter((a) => a.zone === 'fan');
  panel.classList.toggle('on', lifted.length > 0);
  if (!lifted.length) { panelRect = null; return; }
  const xs = lifted.map((a) => a.to.x);
  const [x0, y0] = toScreen(Math.min(...xs) - FAN.gap / 2, FAN.y + 0.66);
  const [x1, y1] = toScreen(Math.max(...xs) + FAN.gap / 2, FAN.y);
  const [bx, top] = toScreen(bedX, 0.8);
  const bottom = y1 + 34;
  Object.assign(panel.style, { left: `${x0}px`, top: `${y0}px`, width: `${x1 - x0}px`, height: `${bottom - y0}px` });
  panel.style.setProperty('--tip', `${Math.max(12, x1 - bx - 8)}px`);
  // Down to the basket, so that the cursor can go from one to the other.
  panelRect = [x0, y0, x1 - x0, Math.max(bottom, top) - y0].map(Math.round);
}

const within = (e, r) => !!r && e.clientX >= r[0] && e.clientX <= r[0] + r[2] && e.clientY >= r[1] && e.clientY <= r[1] + r[3];
const hit = (e) => boxes.find((b) => within(e, b.rect))?.a;

function lift(open) {
  if (open === fanOpen || (open && !inBasket)) return;
  fanOpen = open;
  basket.bounce();
  arrange();
  kick();
}

// Its session comes to the front; the plush goes in the basket.
function open(a) {
  sessions.set(a.id, { ...a.s, tucked: true, mood: a.s.mood === 'done' ? 'rest' : a.s.mood });
  alerts?.pop({ x: a.x }).catch(report);
  if (!demo) invoke('open_session', { id: a.id }).catch(report);
  if (fanOpen) lift(false);
  arrange();
  kick();
}

addEventListener('pointermove', (e) => document.body.classList.toggle('over', !!hit(e) || within(e, basketRect)));
addEventListener('pointerleave', () => document.body.classList.remove('over'));
addEventListener('click', (e) => {
  const a = hit(e);
  if (a) return open(a);
  if (within(e, basketRect)) return lift(!fanOpen);
  if (!within(e, panelRect)) lift(false);
});

// The page only hears the cursor over what catches clicks: the app says when it leaves.
let closing = 0;
function hovered(over) {
  clearTimeout(closing);
  if (!over && fanOpen) closing = setTimeout(() => lift(false), 900);
}

// ---------- Animation: only while something moves ----------

const waving = (a, now) => a.zone === 'out' && a.s.mood === 'ask' && ((now - a.moodAt) / 1000) % WAVE_EVERY < WAVE_FOR;
const near = (a) => Math.abs(a.x - a.to.x) + Math.abs(a.y - a.to.y) + Math.abs(a.z - a.to.z) + Math.abs(a.tilt - a.to.tilt) + Math.abs(a.scale - a.to.s) < 0.003;
let running = false, last = 0, timer = 0;

function kick() {
  clearTimeout(timer);
  if (running) return;
  running = true;
  last = performance.now();
  requestAnimationFrame(frame);
}

function frame() {
  const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000), t = now / 1000;
  last = now;
  const squashing = basket.update(dt), sink = basket.sink();
  for (const a of [...actors.values()]) {
    a.busy = Math.max(0, a.busy - dt);
    if (a.path) {
      a.path.u += dt / JUMP;
      const u = Math.min(1, Math.max(0, a.path.u)), e = u * u * (3 - 2 * u), f = a.path.from;
      // Up and down from the basket is a hop; across the strip, a leap.
      const leap = side(a.zone) === 'fan' || f.y > 1 ? 0.35 : 1.1;
      a.x = lerp(f.x, a.to.x, e);
      a.y = lerp(f.y, a.to.y, e) + Math.sin(Math.PI * u) * leap;
      a.z = lerp(f.z, a.to.z, e);
      a.tilt = lerp(a.tilt, a.to.tilt, e);
      a.scale = lerp(f.s, a.to.s, e);
      a.c.root.rotation.y = Math.sin(Math.PI * u) * 0.6 * Math.sign(a.to.x - f.x || 1);
      if (u >= 1) {
        a.path = null;
        a.c.root.rotation.y = 0;
        if (a.zone === 'leaving') { basket.bounce(); drop(a); continue; }
        if (a.zone === 'out') cheer(a);
        else if (side(a.zone) === 'in') basket.bounce();
      }
    } else {
      a.x = damp(a.x, a.to.x, 9, dt); a.y = damp(a.y, a.to.y, 9, dt); a.z = damp(a.z, a.to.z, 9, dt);
      a.tilt = damp(a.tilt, a.to.tilt, 9, dt); a.scale = damp(a.scale, a.to.s, 9, dt);
    }
    // Between two waves, a plush that needs you holds its sign with both paws, quietly.
    const wave = waving(a, now) && !fanOpen;
    if (a.zone === 'out' && a.s.mood === 'ask') a.c.setMood(wave ? 'ask' : 'done');
    if (wave && ((now - a.moodAt) / 1000) % WAVE_EVERY < dt) cheer(a);
    a.c.root.position.set(a.x, a.y - (a.zone === 'peek' ? sink : 0), a.z);
    a.c.root.rotation.z = a.tilt;
    a.c.root.scale.setScalar(Math.max(a.scale, 0.001));
    a.c.root.visible = a.scale > 0.02;
    a.c.update(dt, t, false, 0);
    const say = SAY[a.s.need ?? 'approval'];
    if (a.bubble.textContent !== say) a.bubble.textContent = say;
    a.bubble.classList.toggle('on', wave && !a.path);
    if (wave) {
      const [bx, by] = toScreen(a.x - 0.15, (a.c.height + 0.42) * a.scale);
      a.bubble.style.left = `${bx}px`; a.bubble.style.top = `${by}px`;
    }
    if (a.name) {
      const shown = a.zone === 'fan' && !a.path;
      a.name.classList.toggle('on', shown);
      if (shown) {
        const [nx, ny] = toScreen(a.x, a.y);
        a.name.style.left = `${nx}px`; a.name.style.top = `${ny + 3}px`;
      }
    }
  }
  drawPanel();
  measure();
  lightFaces();
  renderer.render(scene, camera);
  const lively = squashing || [...actors.values()].some((a) => a.path || a.busy > 0 || waving(a, now) || !near(a));
  if (lively) { setTimeout(() => requestAnimationFrame(frame), 1000 / 30); return; }
  // At rest: draw nothing until the next wave or the next change.
  running = false;
  const asks = [...actors.values()].filter((a) => a.zone === 'out' && a.s.mood === 'ask');
  if (asks.length && !fanOpen) {
    const next = Math.min(...asks.map((a) => WAVE_EVERY * 1000 - ((now - a.moodAt) % (WAVE_EVERY * 1000))));
    timer = setTimeout(kick, next);
  }
}

// "Done 5 min ago" moves on.
setInterval(() => { actors.forEach(drawSign); kick(); }, 60e3);

// ---------- Sessions ----------

const fr = lang === 'fr';
const minutes = (n) => Date.now() - n * 60e3;
const SAMPLES = [
  { id: 'd1', look: 0, acc: 0, mood: 'ask', need: 'approval', project: 'fluffice', title: fr ? 'Prototype natif' : 'Native prototype', since: minutes(2) },
  { id: 'd2', look: 4, acc: 5, mood: 'ask', need: 'question', project: 'shop', title: fr ? 'Panier' : 'Cart', since: minutes(1) },
  { id: 'd3', look: 2, acc: 2, mood: 'done', project: 'api', title: fr ? 'Tests au vert' : 'Green tests', since: minutes(6) },
  { id: 'd4', look: 1, acc: 6, mood: 'work', project: 'docs', title: fr ? 'Relecture' : 'Proofreading', since: minutes(3) },
  { id: 'd5', look: 7, acc: 1, mood: 'work', project: 'infra', title: 'CI', since: minutes(9) },
  { id: 'd6', look: 13, acc: 3, mood: 'rest', project: 'site', title: fr ? 'Refonte' : 'Redesign', since: minutes(40) },
  { id: 'd7', look: 9, acc: 4, mood: 'sleep', project: 'blog', title: 'RSS', since: minutes(300) },
  { id: 'd8', look: 5, acc: 9, mood: 'work', project: 'app', title: 'Login', since: minutes(12) },
  { id: 'd9', look: 16, acc: 7, mood: 'rest', project: 'notes', title: fr ? 'Idées' : 'Ideas', since: minutes(55) },
  { id: 'd10', look: 11, acc: 8, mood: 'sleep', project: 'cli', title: fr ? 'Options' : 'Flags', since: minutes(200) },
  { id: 'd11', look: 23, acc: 0, mood: 'rest', project: 'data', title: 'Export', since: minutes(70) },
].map((s) => ({ app: 'terminal', tucked: false, ...s }));

await document.fonts.load('800 40px "Bricolage Grotesque"').catch(() => {});
addEventListener('resize', () => { resize(); arrange(); kick(); });
resize();
if (demo) {
  // For checking from the console: who is where, and the clicks.
  window.strip = {
    zones: () => [...actors.values()].map((a) => ({ id: a.id, mood: a.s.mood, zone: a.zone, x: +a.to.x.toFixed(2) })),
    tap: (id) => { const a = actors.get(id); if (a) open(a); },
    lift,
    label: () => ({ panel: panel.className, names: [...names.querySelectorAll('.name.on')].map((n) => n.textContent) }),
  };
  show(SAMPLES);
} else {
  await tauri.event.listen('hover', (e) => hovered(e.payload));
  await tauri.event.listen('sessions', (e) => show(e.payload));
  // Turned on or off from the menu bar. Turning it on lets you hear it.
  await tauri.event.listen('sound', (e) => { alerts.set(e.payload); if (e.payload) alerts.alert('done').catch(report); });
  invoke('menu_is', { french: lang === 'fr', sound: alerts.on }).catch(report);
  show(JSON.parse(await invoke('sessions')));
}
