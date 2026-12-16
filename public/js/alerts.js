// The app's sounds: the office's two alerts ("done" and "needs you"), and a pop when you click a plush.
// The app runs all day, so the audio only runs while something plays: left on, it would keep the Mac awake.
import { SOUNDS, buildBus } from './sound.js';

const VOLUME = 0.6, RINGS = 2.5; // seconds a sound may last, with its reverb
const GAP = 0.85, BURST = 3, BURST_SPAN = 4; // alerts never overlap, and a burst only plays three
export const isNight = (hour) => hour >= 22 || hour < 8;

// On unless it was turned off.
export function readPref(storage) {
  try { return storage.getItem('fluffice:alerts') !== 'off'; } catch { return true; }
}

// What to play when the list changes: only for a session that just finished, or just started to need you.
export function newsIn(before, list) {
  return list.filter((s) => (s.mood === 'done' || s.mood === 'ask') && !s.tucked && before.has(s.id) && before.get(s.id) !== s.mood);
}

export function createAlerts({ storage = localStorage, Context = window.AudioContext, hour = () => new Date().getHours(), onPlay = () => {} } = {}) {
  let on = readPref(storage), ctx = null, bus = null, sleep = 0, nextAlert = 0, recent = [];

  async function play(name, { look = 0, x = 0 } = {}, alert = false) {
    if (!on) return;
    if (!ctx) { ctx = new Context(); bus = buildBus(ctx, ctx.destination); }
    clearTimeout(sleep);
    if (ctx.state !== 'running') await ctx.resume();
    if (!on) return;
    const now = ctx.currentTime;
    let at = now + 0.03;
    if (alert) {
      recent = recent.filter((t) => now - t < BURST_SPAN);
      if (recent.length >= BURST) { rest(nextAlert - now); return; }
      recent.push(now);
      at = Math.max(at, nextAlert);
      nextAlert = at + GAP;
    }
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.max(-0.6, Math.min(0.6, x / 12));
    pan.connect(bus.input);
    bus.master.gain.value = VOLUME * (isNight(hour()) ? 0.5 : 1);
    SOUNDS[name](ctx, pan, at, look, Math.random());
    onPlay(name, ctx.state);
    rest(Math.max(at, nextAlert) - now);
  }

  function rest(wait) {
    clearTimeout(sleep);
    sleep = setTimeout(() => ctx?.suspend().then(() => onPlay('silence', ctx.state)), (Math.max(0, wait) + RINGS) * 1000);
  }

  return {
    get on() { return on; },
    set(value) {
      on = value;
      try { storage.setItem('fluffice:alerts', on ? 'on' : 'off'); } catch { /* no storage: until the app closes */ }
      if (!on) { clearTimeout(sleep); nextAlert = 0; ctx?.suspend(); }
    },
    alert: (name, opts) => play(name, opts, true),
    pop: (opts) => play('pop', opts),
  };
}
