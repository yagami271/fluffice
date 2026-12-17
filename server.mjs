#!/usr/bin/env node
// Reads the state of local Claude Code sessions and streams it to the page. Nothing leaves this machine.
import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { decorate, repairMemory } from './public/js/assign.js';

const SELF = fileURLToPath(import.meta.url);
const ROOT = path.dirname(SELF);
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const PORT = Number(process.env.PORT || 4747);
const CLAUDE = process.env.FLUFFICE_CLAUDE_DIR || process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const SESSIONS = path.join(CLAUDE, 'sessions');
const TRANSCRIPTS = path.join(CLAUDE, 'projects');
// The desktop app keeps a file per session, even after it has stopped the session's process.
const DESKTOP = process.env.FLUFFICE_DESKTOP_DIR || (process.platform === 'win32' ? path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Claude')
  : process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support', 'Claude') : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'Claude'));
const APP_SESSIONS = path.join(DESKTOP, 'claude-code-sessions');
const APP_DAYS = 7;
// The end of the last answer is shown in the bubble. FLUFFICE_NO_SUMMARY=1 keeps every word of the sessions off the page.
const SUMMARIES = process.env.FLUFFICE_NO_SUMMARY !== '1';
const HOME = process.env.FLUFFICE_HOME || path.join(os.homedir(), '.fluffice');
const MEMORY = path.join(HOME, 'memory.json');
const PIDFILE = path.join(HOME, 'server.pid');
const PUBLIC = path.join(ROOT, 'public');
const ORIGIN = `http://localhost:${PORT}`;
const ALLOWED_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
const ALLOWED_ORIGINS = new Set([...ALLOWED_HOSTS].map((h) => `http://${h}`));
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

const args = new Set(process.argv.slice(2));
const FRENCH = /^fr\b/i.test(Intl.DateTimeFormat().resolvedOptions().locale);
const say = (en, fr) => console.log(FRENCH ? fr : en);

// Statuses written by Claude Code. "waiting" gives its reason in waitingFor.
const STATES = new Map(Object.entries({ busy: 'work', shell: 'work', waiting: 'ask', idle: 'idle' }));
const needOf = (waitingFor) => (waitingFor === 'input needed' ? 'question' : 'approval');

// ---------- Memory (looks, desks, sessions already seen) ----------

const memory = (() => {
  try { return repairMemory(JSON.parse(fs.readFileSync(MEMORY, 'utf8'))); } catch { return repairMemory(null); }
})();
let saved = JSON.stringify(memory);

function saveMemory() {
  const json = JSON.stringify(memory);
  if (json === saved) return;
  saved = json;
  try {
    fs.mkdirSync(HOME, { recursive: true, mode: 0o700 });
    fs.writeFileSync(`${MEMORY}.tmp`, json, { mode: 0o600 });
    fs.renameSync(`${MEMORY}.tmp`, MEMORY);
  } catch (e) { console.error(`Could not save memory: ${e.message}`); }
}

// ---------- Session titles and last words ----------
// Claude Code writes a title in the transcript. Only the end of the file is read: the title, and the last answer
// of Claude for the bubble. What the user wrote is never read.

const titles = new Map();
const TITLE_FIELDS = new Map(Object.entries({ 'custom-title': 'customTitle', 'ai-title': 'aiTitle' }));

// Names come from folders and transcripts, whose content is not trusted: no control, invisible or reversing characters.
const clean = (text, max) => (typeof text === 'string' ? [...text.slice(0, 2000).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').trim()].slice(0, max).join('') : '');
// Markdown read as plain text, on one line.
const plain = (text) => text.replace(/```[\s\S]*?```/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^\s*[-*+]\s+/gm, '· ').replace(/[*_`#>|]+|-{3,}|={3,}/g, ' ').replace(/\s+/g, ' ');
const SAID_MAX = 420;

function saidIn(rec) {
  if (rec?.type !== 'assistant' || rec.isSidechain || !Array.isArray(rec.message?.content)) return '';
  const text = rec.message.content.filter((b) => b?.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n');
  if (!text) return '';
  const all = clean(plain(text.slice(0, 6000)), SAID_MAX + 1);
  return all.length > SAID_MAX ? `${all.slice(0, all.lastIndexOf(' ', SAID_MAX - 1)).replace(/[\s,;:·]+$/, '')}…` : all;
}

function transcriptOf(id, cwd) {
  const direct = path.join(TRANSCRIPTS, cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${id}.jsonl`);
  if (fs.existsSync(direct)) return direct;
  try {
    for (const dir of fs.readdirSync(TRANSCRIPTS)) {
      const file = path.join(TRANSCRIPTS, dir, `${id}.jsonl`);
      if (fs.existsSync(file)) return file;
    }
  } catch { /* no transcript yet */ }
  return null;
}

function scanTail(file, size) {
  const fd = fs.openSync(file, 'r');
  let said = '';
  try {
    for (const span of [256 << 10, 2 << 20, 16 << 20]) {
      const len = Math.min(span, size), buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, size - len);
      const lines = buf.toString('utf8').split('\n');
      const found = {};
      for (let i = lines.length - 1; i >= 0; i--) {
        const title = lines[i].includes('-title"'), answer = SUMMARIES && !said && lines[i].startsWith('{"') && lines[i].includes('"type":"assistant"');
        if (!title && !answer) continue;
        let rec;
        try { rec = JSON.parse(lines[i]); } catch { continue; }
        if (answer) said = saidIn(rec);
        const value = clean(rec?.[TITLE_FIELDS.get(rec?.type)], 120);
        if (value && !found[rec.type]) found[rec.type] = value;
      }
      const title = found['custom-title'] || found['ai-title'];
      if (title || len === size) return { title: title || null, said };
    }
  } finally { fs.closeSync(fd); }
  return { title: null, said };
}

// Title and last answer of a transcript, read again only when the file changes.
function tailOf(id, cwd) {
  const now = Date.now();
  const c = titles.get(id) ?? { file: null, mtime: 0, checked: 0, title: null, said: '' };
  titles.set(id, c);
  if (now - c.checked < 3000) return c;
  c.checked = now;
  try {
    c.file ??= transcriptOf(id, cwd);
    if (!c.file) return c;
    const st = fs.statSync(c.file);
    if (st.mtimeMs !== c.mtime) { c.mtime = st.mtimeMs; const t = scanTail(c.file, st.size); c.title = t.title || c.title; c.said = t.said || c.said; }
  } catch { c.file = null; }
  return c;
}

// ---------- Sessions kept by the desktop app ----------
// Internal to the app and undocumented as well: anything unexpected is skipped, never fatal.

const APP_ID = /^local_[\w-]{1,64}$/, CLI_ID = /^[\w-]{1,64}$/;
const appFiles = new Map();
let appCache = { at: 0, list: [] };

function appSession(s) {
  if (s === null || typeof s !== 'object' || s.isArchived === true || !APP_ID.test(s.sessionId ?? '') || typeof s.cwd !== 'string') return null;
  const cli = [s.lastAssistantCliSessionId, s.cliSessionId].find((v) => typeof v === 'string' && CLI_ID.test(v));
  const at = time(s.lastTurnEdgeAt) ?? time(s.lastActivityAt);
  if (!cli || !at) return null;
  // The summary the app writes after each turn, if it is about the last answer.
  const sum = s.postTurnSummary, fresh = sum !== null && typeof sum === 'object' && (s.postTurnSummaryFor === undefined || s.postTurnSummaryFor === s.lastAssistantUuid);
  const needs = fresh ? clean(sum.needs_action, 300) : '';
  return {
    appId: s.sessionId, cli, cwd: s.cwd, title: clean(s.title, 120), at, startedAt: time(s.createdAt) ?? at, seenAt: time(s.lastFocusedAt) ?? 0,
    blocked: fresh && sum.status_category === 'blocked' && !!needs, summary: SUMMARIES && fresh ? needs || clean(sum.status_detail, 300) : '',
  };
}

function readAppSessions() {
  const now = Date.now();
  if (now - appCache.at < 2000) return appCache.list;
  const dirs = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(d, e.name)); } catch { return []; } };
  const list = [], here = new Set();
  for (const dir of dirs(APP_SESSIONS).flatMap(dirs)) {
    let names;
    try { names = fs.readdirSync(dir); } catch { continue; }
    for (const name of names) {
      if (!/^local_[\w-]{1,64}\.json$/.test(name)) continue;
      const file = path.join(dir, name);
      try {
        const st = fs.statSync(file);
        if (!st.isFile() || st.size > 8 << 20 || now - st.mtimeMs > APP_DAYS * 864e5) continue;
        here.add(file);
        let c = appFiles.get(file);
        if (c?.mtime !== st.mtimeMs) { c = { mtime: st.mtimeMs, data: null }; appFiles.set(file, c); c.data = appSession(JSON.parse(fs.readFileSync(file, 'utf8'))); }
        if (c.data && now - c.data.at < APP_DAYS * 864e5) list.push(c.data);
      } catch { /* skipped */ }
    }
  }
  for (const f of appFiles.keys()) if (!here.has(f)) appFiles.delete(f);
  appCache = { at: now, list };
  return list;
}

// ---------- Sessions ----------

const previous = new Map();

function isAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

// Empty string: no project. The page names it in the reader's language.
function projectOf(cwd) {
  const name = clean(path.basename(cwd.split(/[\\/]\.claude[\\/]worktrees[\\/]/)[0]), 60);
  return name.startsWith('scratch-') ? '' : name;
}

// The session files are internal to Claude Code and can change: anything unexpected is skipped, never fatal.
const time = (v) => (Number.isFinite(v) && v > 0 ? v : null);
function readSession(file) {
  try {
    const full = path.join(SESSIONS, file), st = fs.statSync(full);
    if (!st.isFile() || st.size > 64 << 10) return null;
    const s = JSON.parse(fs.readFileSync(full, 'utf8'));
    if (typeof s?.sessionId !== 'string' || !/^[\w-]{1,64}$/.test(s.sessionId) || typeof s.cwd !== 'string' || !Number.isInteger(s.pid) || s.pid <= 0 || !isAlive(s.pid)) return null;
    const startedAt = time(s.startedAt) ?? st.mtimeMs;
    return { ...s, startedAt, at: time(s.statusUpdatedAt) ?? time(s.updatedAt) ?? startedAt };
  } catch { return null; }
}

function readSessions() {
  let files;
  try { files = fs.readdirSync(SESSIONS).filter((f) => f.endsWith('.json')); } catch { files = []; }
  const app = readAppSessions(), byApp = new Map(app.map((a) => [a.appId, a])), byCli = new Map(app.map((a) => [a.cli, a]));
  const raw = [], read = new Set();
  // A session of the desktop app keeps the app's id: the same character comes back when the app restarts it.
  const add = (id, cli, cwd, s) => {
    const before = previous.get(id);
    const state = s.state(before), since = before?.state === state ? before.since : s.at;
    if (before && before.state !== 'idle' && state === 'idle') (memory.sessions[id] ??= {}).done = since;
    previous.set(id, { state, since });
    const tail = tailOf(cli, cwd); read.add(cli);
    raw.push({
      id, project: projectOf(cwd), title: s.title || tail.title || '', worked: !!tail.file || !!s.meta, app: s.app, state, need: state === 'ask' ? s.need : null, since, startedAt: s.startedAt,
      unread: !!s.meta && s.meta.seenAt < s.meta.at, seenAt: s.meta?.seenAt ?? 0, link: s.meta?.appId ?? null,
      summary: s.meta?.summary ?? '', said: SUMMARIES ? tail.said : '',
    });
  };
  for (const s of files.map(readSession)) {
    if (!s) continue;
    const meta = APP_ID.test(s.hostSessionId ?? '') ? byApp.get(s.hostSessionId) : byCli.get(s.sessionId);
    const id = APP_ID.test(s.hostSessionId ?? '') ? s.hostSessionId : meta?.appId ?? s.sessionId;
    if (raw.some((o) => o.id === id)) continue;
    const named = s.nameSource !== 'derived' ? clean(s.name, 120) : '';
    add(id, s.sessionId, s.cwd, {
      at: s.at, startedAt: s.startedAt, title: named || meta?.title, meta, app: s.entrypoint === 'claude-desktop' || meta ? 'app' : 'terminal',
      need: meta?.blocked && s.status === 'idle' ? 'question' : needOf(s.waitingFor),
      state(before) {
        // A menu opened by the user is not a request from Claude: the previous state goes on.
        if (s.status === 'waiting' && s.waitingFor === 'dialog open') return before?.state ?? 'idle';
        const state = STATES.get(s.status) ?? 'idle';
        // A turn that ended on a question is idle for Claude Code, but the app knows it waits for you.
        return state === 'idle' && meta?.blocked && meta.at >= s.at - 60e3 ? 'ask' : state;
      },
    });
  }
  // Sessions the app stopped: done, waiting for an answer, or resting.
  for (const a of app) {
    if (raw.some((o) => o.id === a.appId)) continue;
    add(a.appId, a.cli, a.cwd, { at: a.at, startedAt: a.startedAt, title: a.title, meta: a, app: 'app', need: 'question', state: () => (a.blocked ? 'ask' : 'idle') });
  }
  const list = decorate(raw, memory), here = new Set(list.map((s) => s.id));
  for (const id of previous.keys()) if (!here.has(id)) previous.delete(id);
  for (const id of titles.keys()) if (!read.has(id)) titles.delete(id);
  const today = new Date().toISOString().slice(0, 10), limit = Date.now() - 7 * 864e5;
  for (const s of list) memory.sessions[s.id].last = today;
  for (const [id, m] of Object.entries(memory.sessions)) if (!(Date.parse(m.last) >= limit)) delete memory.sessions[id];
  saveMemory();
  return list;
}

const MAX_CLIENTS = 40;
const clients = new Set();
let last = '[]';
function push() {
  let json;
  try { json = JSON.stringify(readSessions()); } catch (e) { console.error(`Could not read the sessions: ${e.message}`); return; }
  if (json === last) return;
  last = json;
  for (const res of clients) res.write(`data: ${json}\n\n`);
}

function markSeen(req, res) {
  if (!ALLOWED_ORIGINS.has(req.headers.origin) || !/^application\/json/.test(req.headers['content-type'] || '')) { res.writeHead(403).end(); return; }
  let body = '';
  req.on('data', (d) => { body += d; if (body.length > 1024) req.destroy(); });
  req.on('end', () => {
    let id;
    try { ({ id } = JSON.parse(body)); } catch { /* unreadable body */ }
    if (typeof id !== 'string' || !Object.hasOwn(memory.sessions, id)) { res.writeHead(404).end(); return; }
    memory.sessions[id].seen = Date.now();
    push();
    res.writeHead(204).end();
  });
}

// Only our own files run in the page, and nothing is loaded from elsewhere.
// The browser hashes the script after turning CRLF into LF: a Windows checkout must hash the same text.
const IMPORT_MAP = /<script type="importmap">([\s\S]*?)<\/script>/.exec(fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8'))[1].replace(/\r\n?/g, '\n');
// A fingerprint of the page's files: a tab left open reloads itself when an update brings new ones.
const BUILD = (() => {
  const h = crypto.createHash('sha256');
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)).forEach((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p); else h.update(path.relative(PUBLIC, p)).update(fs.readFileSync(p));
  });
  walk(PUBLIC);
  return h.digest('hex').slice(0, 16);
})();
const HEADERS = {
  'content-security-policy': `default-src 'none'; script-src 'self' 'sha256-${crypto.createHash('sha256').update(IMPORT_MAP).digest('base64')}'; style-src 'self'; font-src 'self'; connect-src 'self'; img-src 'self' data: blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  'cross-origin-resource-policy': 'same-origin', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY',
};

// A website can make the browser send requests here. It cannot read the answers, but it has no business asking either.
// Following a link to the page is fine.
function fromElsewhere({ headers }, pathname) {
  if (headers.origin !== undefined && !ALLOWED_ORIGINS.has(headers.origin)) return true;
  const site = headers['sec-fetch-site'];
  if (site === undefined || site === 'same-origin' || site === 'none') return false;
  return !(pathname === '/' && headers['sec-fetch-mode'] === 'navigate' && headers['sec-fetch-dest'] === 'document');
}

const server = http.createServer((req, res) => {
  for (const [name, value] of Object.entries(HEADERS)) res.setHeader(name, value);
  if (!ALLOWED_HOSTS.has(req.headers.host)) { res.writeHead(403).end(); return; }
  if (!URL.canParse(req.url, ORIGIN)) { res.writeHead(400).end(); return; }
  const url = new URL(req.url, ORIGIN);
  if (fromElsewhere(req, url.pathname)) { res.writeHead(403).end(); return; }
  if (url.pathname === '/events') {
    if (clients.size >= MAX_CLIENTS) { res.writeHead(503).end(); return; }
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
    res.write(`data: ${last}\nid: ${BUILD}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (url.pathname === '/health') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ app: 'fluffice', version: VERSION, pid: process.pid }));
    return;
  }
  if (url.pathname === '/seen' && req.method === 'POST') { markSeen(req, res); return; }
  const file = path.join(PUBLIC, path.normalize(url.pathname === '/' ? '/index.html' : url.pathname));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, body) => {
    if (err) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  });
});

// ---------- Command line ----------

// Absolute paths and a trusted folder: this can run from a project folder, whose content is not trusted.
function openBrowser() {
  const [cmd, argv] = process.platform === 'darwin' ? ['/usr/bin/open', [ORIGIN]]
    : process.platform === 'win32' ? [path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe'), ['/c', 'start', '', ORIGIN]] : ['xdg-open', [ORIGIN]];
  spawn(cmd, argv, { stdio: 'ignore', detached: true, cwd: ROOT }).on('error', () => {}).unref();
}

async function health() {
  try {
    const res = await fetch(`http://127.0.0.1:${PORT}/health`, { signal: AbortSignal.timeout(1500) });
    const h = await res.json();
    return h.app === 'fluffice' ? h : null;
  } catch { return null; }
}

function listen() {
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE') say(`Port ${PORT} is used by another program. Try PORT=4800.`, `Le port ${PORT} est utilisé par un autre programme. Essaie PORT=4800.`);
    else console.error(e.message);
    process.exit(1);
  });
  server.listen(PORT, '127.0.0.1', () => {
    try { fs.mkdirSync(HOME, { recursive: true, mode: 0o700 }); fs.writeFileSync(PIDFILE, String(process.pid), { mode: 0o600 }); } catch { /* --stop will not find it */ }
    for (const old of ['token', 'open.html']) fs.rmSync(path.join(HOME, old), { force: true }); // left by 0.1.1
    push(); setInterval(push, 1000);
    say(`Fluffice is open: ${ORIGIN}`, `Fluffice est ouvert : ${ORIGIN}`);
    if (!fs.existsSync(SESSIONS)) say(`No Claude Code session found in ${SESSIONS} yet.`, `Pas encore de session Claude Code dans ${SESSIONS}.`);
    if (!args.has('--no-open')) openBrowser();
  });
}

// Only a server that has the pid we saved is ours to stop.
function stop(running) {
  let pid = null;
  try { pid = Number(fs.readFileSync(PIDFILE, 'utf8')); } catch { /* never started */ }
  if (!running || running.pid !== pid) return false;
  try { process.kill(pid); } catch { return false; }
  fs.rmSync(PIDFILE, { force: true });
  return true;
}

function isOlder(version) {
  const [a, b] = [version, VERSION].map((v) => String(v).split('.').map(Number));
  const i = [0, 1, 2].find((k) => a[k] !== b[k]);
  return i !== undefined && a[i] < b[i];
}

function startInBackground(open) {
  spawn(process.execPath, [SELF, ...(open ? [] : ['--no-open'])], { detached: true, stdio: 'ignore', cwd: ROOT }).unref();
}

if (args.has('--help') || args.has('-h')) {
  console.log(`fluffice ${VERSION}

  fluffice               start and open the office in your browser
  fluffice --no-open     start without opening the browser
  fluffice --background  start in the background if it is not running yet
  fluffice --stop        stop the office running in the background

  PORT=4800 fluffice     use another port`);
} else if (args.has('--version')) {
  console.log(VERSION);
} else {
  const running = await health();
  if (args.has('--stop')) {
    if (stop(running)) say('Fluffice stopped.', 'Fluffice est arrêté.');
    else say('Fluffice is not running.', 'Fluffice ne tourne pas.');
  } else if (args.has('--background')) {
    // Called when a Claude Code session starts: stays silent, and opens the browser only the very first time.
    const open = args.has('--open') || !fs.existsSync(MEMORY);
    if (!running) startInBackground(open);
    else if (isOlder(running.version) && stop(running)) { await new Promise((r) => setTimeout(r, 400)); startInBackground(args.has('--open')); }
    else if (args.has('--open')) openBrowser();
  } else if (running) {
    say(`Fluffice is already open: ${ORIGIN}`, `Fluffice est déjà ouvert : ${ORIGIN}`);
    if (!args.has('--no-open')) openBrowser();
  } else listen();
}
