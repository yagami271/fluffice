// The native strip: plushes sitting on the edge of the Dock or the taskbar.
// Phase 0 shows sample sessions only. Click a plush to move it to its next state.
import * as THREE from 'three';
import { buildCreature, colorOf, patternOf } from './creature.js';
import { lang, T } from './i18n.js';
import { damp } from './util.js';

const invoke = (cmd, args) => window.__TAURI__?.core.invoke(cmd, args) ?? Promise.resolve();
const report = (message) => invoke('log', { message: String(message) }).catch(() => {});
addEventListener('error', (e) => report(`${e.message} (${e.filename}:${e.lineno})`));
addEventListener('unhandledrejection', (e) => report(`unhandled: ${e.reason?.stack ?? e.reason}`));

const PX = 80; // CSS pixels per world unit: a plush stands about 95 px tall
const TILT = 0.17; // the camera looks down a little, as in the office
const GROUND = 3 / PX; // feet rest 3 px above the bottom of the strip
const SPACING = 2.05, RIGHT_GAP = 1.5;
const WAVE_EVERY = 12, WAVE_FOR = 4; // seconds
const NEXT = { ask: 'done', done: 'work', work: 'sleep', sleep: 'ask' };
const SCALE = { ask: 1, done: 1, work: 0.86, sleep: 0.78 };
const HELLO = lang === 'fr' ? 'Coucou ! J’ai besoin de toi' : 'Hey! I need you';
const fr = lang === 'fr';

const SAMPLES = [
  { look: 0, acc: 0, mood: 'ask', need: 'approval', project: 'fluffice', title: fr ? 'Prototype natif' : 'Native prototype' },
  { look: 2, acc: 2, mood: 'done', project: 'api', title: fr ? 'Tests au vert' : 'Green tests' },
  { look: 1, acc: 6, mood: 'work', project: 'docs', title: fr ? 'Relecture' : 'Proofreading' },
  { look: 13, acc: 3, mood: 'sleep', project: 'site', title: fr ? 'Refonte' : 'Redesign' },
];

// ---------- Scene ----------

const canvas = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
renderer.setClearColor(0x000000, 0);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight('#fff4e6', '#6d5a66', 2.3));
const key = new THREE.DirectionalLight('#fff0d8', 2.6);
key.position.set(-4, 7, 9);
scene.add(key);
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 80);
camera.rotation.x = -TILT;

let halfWidth = 1;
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
  actors.forEach((a, i) => { a.x = halfWidth - RIGHT_GAP - i * SPACING; });
}

// ---------- Plushes ----------

const bubbles = document.getElementById('bubbles');
const actors = SAMPLES.map((s) => {
  const c = buildCreature(s);
  scene.add(c.root);
  const bubble = Object.assign(document.createElement('div'), { className: 'bubble', textContent: HELLO });
  bubbles.append(bubble);
  return { s, c, bubble, x: 0, scale: SCALE[s.mood], mood: null, clock: 0, busy: 0 };
});

function setMood(a, mood) {
  a.mood = mood;
  a.c.setMood(mood);
  a.clock = 0;
  if (mood === 'ask' || mood === 'done') {
    a.c.sign.draw({ project: a.s.project, title: a.s.title, color: colorOf(a.s.look), pattern: patternOf(a.s.look), need: a.s.need }, mood, T.now);
  }
}

function cheer(a) {
  a.c.cheer();
  a.busy = 1.2;
}

// ---------- Where the plushes are, for clicks ----------

const v = new THREE.Vector3();
const toScreen = (x, y) => { v.set(x, y, 0).project(camera); return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight]; };
let boxes = [], sent = '';

function measure() {
  boxes = actors.map((a) => {
    const signed = a.mood === 'ask' || a.mood === 'done';
    const half = (signed ? 0.72 : 0.55) * a.scale, top = (a.c.height + 0.4) * a.scale;
    const [x0, y1] = toScreen(a.x - half, 0), [x1, y0] = toScreen(a.x + half, top);
    return [x0, y0, x1 - x0, y1 - y0].map(Math.round);
  });
  const json = JSON.stringify(boxes);
  if (json !== sent) { sent = json; invoke('set_hitboxes', { boxes }).catch(report); }
}

const hit = (e) => actors.findIndex((_, i) => { const [x, y, w, h] = boxes[i]; return e.clientX >= x && e.clientX <= x + w && e.clientY >= y && e.clientY <= y + h; });
addEventListener('pointermove', (e) => document.body.classList.toggle('over', hit(e) >= 0));
addEventListener('pointerleave', () => document.body.classList.remove('over'));
addEventListener('click', (e) => {
  const i = hit(e);
  if (i < 0) return;
  const a = actors[i];
  setMood(a, NEXT[a.mood]);
  cheer(a);
});

// ---------- Animation ----------
// Few frames: 30 per second while someone waves or hops, 12 otherwise.

let last = performance.now(), t = 0;
function frame() {
  const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000);
  last = now; t += dt;
  for (const a of actors) {
    a.clock += dt;
    a.busy = Math.max(0, a.busy - dt);
    // Between two waves, a plush that needs you holds its sign with both paws, quietly.
    const waving = a.mood === 'ask' && a.clock % WAVE_EVERY < WAVE_FOR;
    if (a.mood === 'ask') a.c.setMood(waving ? 'ask' : 'done');
    if (a.mood === 'ask' && a.clock % WAVE_EVERY < dt) cheer(a);
    a.scale = damp(a.scale, SCALE[a.mood], 8, dt);
    a.c.root.position.set(a.x, 0, 0);
    a.c.root.scale.setScalar(a.scale);
    a.c.update(dt, t, false, 0);
    a.bubble.classList.toggle('on', waving);
    if (waving) {
      const [bx, by] = toScreen(a.x - 0.15, (a.c.height + 0.42) * a.scale);
      a.bubble.style.left = `${bx}px`; a.bubble.style.top = `${by}px`;
    }
  }
  measure();
  renderer.render(scene, camera);
  const lively = actors.some((a) => a.busy > 0 || (a.mood === 'ask' && a.clock % WAVE_EVERY < WAVE_FOR));
  setTimeout(() => requestAnimationFrame(frame), lively ? 1000 / 30 : 1000 / 12);
}

await document.fonts.load('800 40px "Bricolage Grotesque"').catch(() => {});
addEventListener('resize', resize);
resize();
actors.forEach((a) => setMood(a, a.s.mood));
requestAnimationFrame(frame);
