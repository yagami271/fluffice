// The native strip: plushes on the edge of the Dock or the taskbar, and a toy chest in the corner.
// Out: those with something to tell you, at most five. In the chest: the others, and those you put away with a click.
// Nothing is drawn while nothing moves.
import * as THREE from 'three';
import { ago, buildCreature, colorOf, patternOf } from './creature.js';
import { lang, projectName, T, titleName } from './i18n.js';
import { box, canvasTexture, damp, dispose, FONT, lerp, matte, mesh } from './util.js';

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
const MAX_OUT = 5, PEEK = 3; // plushes out at most, heads sticking out of the chest
const WIDE = 1.75, NARROW = 1.25; // room for a plush holding a sign, or not
const CHEST = { w: 1.5, h: 0.62, d: 0.9 };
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

// ---------- The toy chest ----------

const chest = (() => {
  const g = new THREE.Group();
  scene.add(g);
  box(CHEST.w, CHEST.h, CHEST.d, 0.06, matte('#d8ae7c'), g, [0, CHEST.h / 2, 0]);
  const inside = mesh(new THREE.PlaneGeometry(CHEST.w - 0.14, CHEST.d - 0.14), matte('#4a2f1f'), g, [0, CHEST.h + 0.003, 0], false);
  inside.rotation.x = -Math.PI / 2;
  const hinge = new THREE.Group();
  hinge.position.set(0, CHEST.h, -CHEST.d / 2);
  hinge.rotation.x = -2.0; // open, leaning back
  g.add(hinge);
  box(CHEST.w + 0.06, 0.07, CHEST.d, 0.03, matte('#8a5f3c'), hinge, [0, 0, CHEST.d / 2]);
  const tex = canvasTexture(256, 128, () => {});
  mesh(new THREE.PlaneGeometry(0.7, 0.35), new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.9 }), g, [0, CHEST.h / 2, CHEST.d / 2 + 0.004], false);
  let drawn = '';
  return {
    g,
    // How many are inside. Saffron when one of them needs you.
    count(n, hot) {
      const key = `${n}|${hot}`;
      if (key === drawn) return;
      drawn = key;
      tex.redraw((ctx, w, h) => {
        if (!n) return;
        ctx.fillStyle = hot ? '#ffb92a' : '#fff1d6';
        ctx.beginPath(); ctx.roundRect(8, 8, w - 16, h - 16, 34); ctx.fill();
        ctx.fillStyle = hot ? '#2e1a00' : '#4a2f1f';
        ctx.font = `800 82px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(n), w / 2, h / 2 + 4);
      });
    },
  };
})();

// ---------- Layout ----------

let halfWidth = 1, chestX = 0;
function resize() {
  const w = innerWidth, h = innerHeight;
  halfWidth = w / 2 / PX;
  const halfHeight = h / 2 / PX;
  Object.assign(camera, { left: -halfWidth, right: halfWidth, top: halfHeight, bottom: -halfHeight });
  // Put the ground on the bottom edge: with the camera tilted, solve for its height.
  const z = 30;
  camera.position.set(0, (halfHeight - GROUND + z * Math.sin(TILT)) / Math.cos(TILT), z);
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(w, h, false);
  chestX = halfWidth - 0.4 - CHEST.w / 2;
  chest.g.position.x = chestX;
}

const roomFor = () => Math.max(1, Math.min(MAX_OUT, Math.floor((2 * halfWidth - CHEST.w - 1) / WIDE)));
const signed = (mood) => mood === 'ask' || mood === 'done';
const order = (a, b) => RANK[a.mood] - RANK[b.mood] || a.since - b.since || (a.id < b.id ? -1 : 1);

// ---------- Plushes ----------

const bubbles = document.getElementById('bubbles');
let sessions = new Map();
const actors = new Map();

function makeActor(s, from) {
  const c = buildCreature(s);
  scene.add(c.root);
  const bubble = Object.assign(document.createElement('div'), { className: 'bubble' });
  bubbles.append(bubble);
  const a = { id: s.id, s, c, bubble, x: from.x, y: from.y, scale: from.s, to: from, zone: null, path: null, mood: null, moodAt: 0, busy: 0 };
  actors.set(s.id, a);
  return a;
}

function drop(a) {
  scene.remove(a.c.root);
  dispose(a.c.root);
  a.bubble.remove();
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

function cheer(a) {
  if (calm) return;
  a.c.cheer();
  a.busy = Math.max(a.busy, 1.2);
}

// Moves a plush to its zone. Between the row and the chest it jumps.
function place(s, zone, to) {
  let a = actors.get(s.id);
  const fresh = !a;
  if (fresh) a = makeActor(s, zone === 'out' ? { x: chestX, y: 0.1, s: 0.3 } : to);
  const crossing = !fresh && (a.zone === 'out') !== (zone === 'out');
  if ((fresh && zone === 'out') || crossing) a.path = { from: { x: a.x, y: a.y, s: a.scale }, u: 0 };
  a.s = s; a.zone = zone; a.to = to;
  setMood(a, zone === 'out' ? s.mood : s.mood === 'ask' ? 'wait' : s.mood === 'sleep' ? 'sleep' : 'rest');
  drawSign(a);
}

function arrange() {
  const list = [...sessions.values()];
  const out = list.filter((s) => s.mood === 'ask' || (!s.tucked && (s.mood === 'done' || s.mood === 'work'))).sort(order).slice(0, roomFor());
  const outside = new Set(out.map((s) => s.id));
  const inside = list.filter((s) => !outside.has(s.id)).sort((a, b) => RANK[a.mood] - RANK[b.mood] || b.since - a.since);
  let edge = chestX - CHEST.w / 2 - 0.25;
  for (const s of out) {
    const w = signed(s.mood) ? WIDE : NARROW;
    place(s, 'out', { x: edge - w / 2, y: 0, s: SCALE[s.mood] });
    edge -= w;
  }
  inside.forEach((s, k) => place(s, k < PEEK ? 'peek' : 'inside', k < PEEK ? { x: chestX + (k - 1) * 0.42, y: 0.27, s: 0.5 } : { x: chestX, y: 0.05, s: 0.001 }));
  chest.count(inside.length, inside.some((s) => s.mood === 'ask'));
  // A session that ended jumps into the chest, then leaves.
  for (const a of actors.values()) {
    if (sessions.has(a.id) || a.zone === 'leaving') continue;
    if (a.zone !== 'out') { drop(a); continue; }
    a.zone = 'leaving'; a.to = { x: chestX, y: 0.05, s: 0.001 }; a.path = { from: { x: a.x, y: a.y, s: a.scale }, u: 0 };
  }
}

const debug = new URLSearchParams(location.search).has('debug');
function show(list) {
  sessions = new Map(list.map((s) => [s.id, s]));
  arrange();
  kick();
  if (debug) report(`shown: ${[...actors.values()].map((a) => `${a.s.project || '-'}/${a.s.mood}${a.s.tucked ? '*' : ''}→${a.zone}`).join(', ') || 'nobody'}`);
}

// ---------- Clicks ----------

const v = new THREE.Vector3();
const toScreen = (x, y) => { v.set(x, y, 0).project(camera); return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight]; };
let boxes = [], sent = '';

function measure() {
  boxes = [...actors.values()].filter((a) => a.zone === 'out' && !a.path).map((a) => {
    const half = (signed(a.mood) ? 0.72 : 0.55) * a.scale, top = (a.c.height + 0.4) * a.scale;
    const [x0, y1] = toScreen(a.x - half, 0), [x1, y0] = toScreen(a.x + half, top);
    return { a, rect: [x0, y0, x1 - x0, y1 - y0].map(Math.round) };
  });
  const json = JSON.stringify(boxes.map((b) => b.rect));
  if (json !== sent) { sent = json; invoke('set_hitboxes', { boxes: boxes.map((b) => b.rect) }).catch(report); }
}

const hit = (e) => boxes.find(({ rect: [x, y, w, h] }) => e.clientX >= x && e.clientX <= x + w && e.clientY >= y && e.clientY <= y + h)?.a;
addEventListener('pointermove', (e) => document.body.classList.toggle('over', !!hit(e)));
addEventListener('pointerleave', () => document.body.classList.remove('over'));
addEventListener('click', (e) => {
  const a = hit(e);
  if (!a) return;
  // A plush that needs you stays out: it waves again.
  if (a.s.mood === 'ask') { a.moodAt = performance.now(); cheer(a); kick(); return; }
  const s = { ...a.s, tucked: true, mood: a.s.mood === 'done' ? 'rest' : a.s.mood };
  sessions.set(s.id, s);
  if (!demo) invoke('tuck', { id: s.id }).catch(report);
  arrange();
  kick();
});

// ---------- Animation: only while something moves ----------

const waving = (a, now) => a.zone === 'out' && a.s.mood === 'ask' && ((now - a.moodAt) / 1000) % WAVE_EVERY < WAVE_FOR;
const near = (a) => Math.abs(a.x - a.to.x) + Math.abs(a.y - a.to.y) + Math.abs(a.scale - a.to.s) < 0.003;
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
  for (const a of [...actors.values()]) {
    a.busy = Math.max(0, a.busy - dt);
    if (a.path) {
      a.path.u = Math.min(1, a.path.u + dt / JUMP);
      const u = a.path.u, e = u * u * (3 - 2 * u), f = a.path.from;
      a.x = lerp(f.x, a.to.x, e);
      a.y = lerp(f.y, a.to.y, e) + Math.sin(Math.PI * u) * 1.1;
      a.scale = lerp(f.s, a.to.s, e);
      a.c.root.rotation.y = Math.sin(Math.PI * u) * 0.6 * Math.sign(a.to.x - f.x || 1);
      if (u >= 1) {
        a.path = null;
        a.c.root.rotation.y = 0;
        if (a.zone === 'leaving') { drop(a); continue; }
        if (a.zone === 'out') cheer(a);
      }
    } else {
      a.x = damp(a.x, a.to.x, 9, dt); a.y = damp(a.y, a.to.y, 9, dt); a.scale = damp(a.scale, a.to.s, 9, dt);
    }
    // Between two waves, a plush that needs you holds its sign with both paws, quietly.
    const wave = waving(a, now);
    if (a.zone === 'out' && a.s.mood === 'ask') a.c.setMood(wave ? 'ask' : 'done');
    if (wave && ((now - a.moodAt) / 1000) % WAVE_EVERY < dt) cheer(a);
    a.c.root.position.set(a.x, a.y, 0);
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
  }
  measure();
  renderer.render(scene, camera);
  const lively = [...actors.values()].some((a) => a.path || a.busy > 0 || waving(a, now) || !near(a));
  if (lively) { setTimeout(() => requestAnimationFrame(frame), 1000 / 30); return; }
  // At rest: draw nothing until the next wave or the next change.
  running = false;
  const asks = [...actors.values()].filter((a) => a.zone === 'out' && a.s.mood === 'ask');
  if (asks.length) {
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
].map((s) => ({ app: 'terminal', tucked: false, ...s }));

await document.fonts.load('800 40px "Bricolage Grotesque"').catch(() => {});
addEventListener('resize', () => { resize(); arrange(); kick(); });
resize();
if (demo) {
  // For checking the layout from the console: who is out, who is in the chest.
  window.strip = { zones: () => [...actors.values()].map((a) => ({ id: a.id, mood: a.s.mood, zone: a.zone, x: +a.to.x.toFixed(2) })), click: (id) => actors.get(id) };
  show(SAMPLES);
} else {
  await tauri.event.listen('sessions', (e) => show(e.payload));
  show(JSON.parse(await invoke('sessions')));
}
