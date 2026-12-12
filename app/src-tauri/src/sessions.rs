//! Reads the state of local Claude Code sessions, as server.mjs does. Nothing leaves this machine.
//! The session files are internal to Claude Code and can change: anything unexpected is skipped, never fatal.

use serde::Serialize;
use serde_json::Value;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub const LOOK_COUNT: u32 = 30; // 10 colors × 3 patterns
pub const ACCESSORY_COUNT: u32 = 10;
pub const FRESH_MS: f64 = 30.0 * 60e3;
pub const SLEEP_MS: f64 = 2.0 * 3600e3;
const KEEP_MS: f64 = 7.0 * 864e5;
const MAX_SESSION_FILE: u64 = 64 << 10;
const MAX_FILES: usize = 500;
const TITLE_RECHECK_MS: f64 = 3000.0;

pub fn now_ms() -> f64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0.0, |d| d.as_secs_f64() * 1000.0)
}

fn ms(t: SystemTime) -> Option<f64> {
    t.duration_since(UNIX_EPOCH).ok().map(|d| d.as_secs_f64() * 1000.0)
}

// ---------- Where things are ----------

pub struct Paths {
    pub sessions: PathBuf,
    pub transcripts: PathBuf,
    pub memory: PathBuf,
    /// The memory of the browser version, read once so that projects keep their colors.
    pub legacy_memory: PathBuf,
}

impl Paths {
    pub fn from_env() -> Option<Self> {
        let var = |k: &str| std::env::var_os(k).filter(|v| !v.is_empty()).map(PathBuf::from);
        let home = std::env::home_dir()?;
        let claude = var("FLUFFICE_CLAUDE_DIR").or_else(|| var("CLAUDE_CONFIG_DIR")).unwrap_or_else(|| home.join(".claude"));
        let own = var("FLUFFICE_HOME").unwrap_or_else(|| home.join(".fluffice"));
        Some(Self::at(&claude, &own))
    }

    pub fn at(claude: &Path, own: &Path) -> Self {
        Self {
            sessions: claude.join("sessions"),
            transcripts: claude.join("projects"),
            memory: own.join("strip.json"),
            legacy_memory: own.join("memory.json"),
        }
    }
}

// ---------- Text from files we do not trust ----------

/// Names come from folders and transcripts: no control, invisible or reversing characters, and a bounded length.
pub fn clean(text: &str, max: usize) -> String {
    let kept: String = text.chars().take(2000).filter(|c| !hidden(*c)).collect();
    kept.trim().chars().take(max).collect()
}

fn hidden(c: char) -> bool {
    // Control (Cc), line and paragraph separators (Zl, Zp), and format characters (Cf).
    c.is_control()
        || matches!(c as u32,
            0x2028 | 0x2029 | 0xAD | 0x600..=0x605 | 0x61C | 0x6DD | 0x70F | 0x890..=0x891 | 0x8E2 | 0x180E
            | 0x200B..=0x200F | 0x202A..=0x202E | 0x2060..=0x2064 | 0x2066..=0x206F | 0xFEFF | 0xFFF9..=0xFFFB
            | 0x110BD | 0x110CD | 0x13430..=0x1343F | 0x1BCA0..=0x1BCA3 | 0x1D173..=0x1D17A | 0xE0001 | 0xE0020..=0xE007F)
}

fn valid_id(id: &str) -> bool {
    (1..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// Empty string: no project. The page names it in the reader's language.
pub fn project_of(cwd: &str) -> String {
    // A worktree belongs to the project it was made from.
    let flat = cwd.replace('\\', "/");
    let root = flat.find("/.claude/worktrees/").map_or(cwd, |i| &cwd[..i]);
    let base = root.trim_end_matches(['/', '\\']).rsplit(['/', '\\']).next().unwrap_or("");
    let name = clean(base, 60);
    if name.starts_with("scratch-") { String::new() } else { name }
}

// ---------- Processes ----------

#[cfg(unix)]
fn is_alive(pid: u64) -> bool {
    let Ok(pid) = libc::pid_t::try_from(pid) else { return false };
    if pid <= 0 {
        return false;
    }
    // SAFETY: signal 0 only checks that the process exists.
    let found = unsafe { libc::kill(pid, 0) } == 0;
    found || std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM)
}

#[cfg(windows)]
fn is_alive(pid: u64) -> bool {
    use windows_sys::Win32::Foundation::{CloseHandle, ERROR_ACCESS_DENIED, STILL_ACTIVE};
    use windows_sys::Win32::System::Threading::{GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
    let Ok(pid) = u32::try_from(pid) else { return false };
    // SAFETY: the handle is checked, then closed.
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return std::io::Error::last_os_error().raw_os_error() == Some(ERROR_ACCESS_DENIED as i32);
        }
        let mut code = 0u32;
        let ok = GetExitCodeProcess(handle, &mut code) != 0;
        CloseHandle(handle);
        ok && code == STILL_ACTIVE as u32
    }
}

#[cfg(not(any(unix, windows)))]
fn is_alive(_: u64) -> bool {
    true
}

// ---------- Session files ----------

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum State {
    Work,
    Ask,
    Idle,
}

struct SessionFile {
    id: String,
    cwd: String,
    status: Option<String>,
    waiting_for: Option<String>,
    name: Option<String>,
    named_by_user: bool,
    desktop: bool,
    started_at: f64,
    at: f64,
}

fn time(v: Option<&Value>) -> Option<f64> {
    v?.as_f64().filter(|t| t.is_finite() && *t > 0.0)
}

fn read_session(path: &Path) -> Option<SessionFile> {
    let meta = fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() > MAX_SESSION_FILE {
        return None;
    }
    let value: Value = serde_json::from_str(&fs::read_to_string(path).ok()?).ok()?;
    let o = value.as_object()?;
    let id = o.get("sessionId")?.as_str()?;
    let cwd = o.get("cwd")?.as_str()?;
    let pid = o.get("pid")?.as_u64()?;
    if !valid_id(id) || pid == 0 || !is_alive(pid) {
        return None;
    }
    let text = |k: &str| o.get(k).and_then(Value::as_str).map(str::to_owned);
    let started_at = time(o.get("startedAt")).or_else(|| meta.modified().ok().and_then(ms)).unwrap_or(0.0);
    Some(SessionFile {
        id: id.to_owned(),
        cwd: cwd.to_owned(),
        status: text("status"),
        waiting_for: text("waitingFor"),
        name: text("name"),
        named_by_user: text("nameSource").as_deref() != Some("derived"),
        desktop: text("entrypoint").as_deref() == Some("claude-desktop"),
        started_at,
        at: time(o.get("statusUpdatedAt")).or_else(|| time(o.get("updatedAt"))).unwrap_or(started_at),
    })
}

// ---------- Titles ----------
// Claude Code writes a title in the transcript. Only the end of the file is read, and never the messages.

#[derive(Default)]
struct TitleCache {
    file: Option<PathBuf>,
    mtime: Option<SystemTime>,
    checked: f64,
    title: Option<String>,
}

fn transcript_of(transcripts: &Path, id: &str, cwd: &str) -> Option<PathBuf> {
    // Claude Code names the folder after the working directory, every other character as a dash.
    let mut folder = String::new();
    for c in cwd.chars() {
        if c.is_ascii_alphanumeric() {
            folder.push(c);
        } else {
            (0..c.len_utf16()).for_each(|_| folder.push('-'));
        }
    }
    let file = format!("{id}.jsonl");
    let direct = transcripts.join(folder).join(&file);
    if direct.is_file() {
        return Some(direct);
    }
    fs::read_dir(transcripts).ok()?.flatten().take(5000).map(|d| d.path().join(&file)).find(|p| p.is_file())
}

pub fn scan_title(path: &Path, size: u64) -> Option<String> {
    let mut f = File::open(path).ok()?;
    for span in [256u64 << 10, 2 << 20, 16 << 20] {
        let len = span.min(size);
        f.seek(SeekFrom::Start(size - len)).ok()?;
        let mut buf = vec![0; len as usize];
        f.read_exact(&mut buf).ok()?;
        let text = String::from_utf8_lossy(&buf);
        let (mut custom, mut ai) = (None, None);
        for line in text.lines().rev().filter(|l| l.contains("-title\"")) {
            let Ok(record) = serde_json::from_str::<Value>(line) else { continue };
            let (slot, field) = match record.get("type").and_then(Value::as_str) {
                Some("custom-title") => (&mut custom, "customTitle"),
                Some("ai-title") => (&mut ai, "aiTitle"),
                _ => continue,
            };
            let value = clean(record.get(field).and_then(Value::as_str).unwrap_or(""), 120);
            if slot.is_none() && !value.is_empty() {
                *slot = Some(value);
            }
        }
        let title = custom.or(ai);
        if title.is_some() || len == size {
            return title;
        }
    }
    None
}

// ---------- Memory: looks, and what you have already seen ----------

#[derive(Default, Debug, Clone, PartialEq, Serialize)]
pub struct Memory {
    pub projects: BTreeMap<String, u32>,
    pub sessions: BTreeMap<String, SessionMemory>,
}

#[derive(Default, Debug, Clone, PartialEq, Serialize)]
pub struct SessionMemory {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub acc: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub seen: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub done: Option<f64>,
    /// Put in the basket while its session was in the state that started at this time.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tucked: Option<f64>,
    /// Taken out of the basket while its session was in the state that started at this time.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub out: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last: Option<f64>,
}

impl Memory {
    /// Keeps what makes sense of a saved memory, so that a damaged file never breaks anything.
    pub fn repair(raw: &Value) -> Self {
        let mut memory = Memory::default();
        let within = |v: Option<&Value>, max: u32| v.and_then(Value::as_u64).filter(|n| *n < max as u64).map(|n| n as u32);
        let when = |v: Option<&Value>| v.and_then(Value::as_f64).filter(|t| t.is_finite() && *t >= 0.0);
        if let Some(projects) = raw.get("projects").and_then(Value::as_object) {
            for (name, look) in projects {
                if let Some(look) = within(Some(look), LOOK_COUNT) {
                    memory.projects.insert(name.clone(), look);
                }
            }
        }
        if let Some(sessions) = raw.get("sessions").and_then(Value::as_object) {
            for (id, m) in sessions.iter().filter(|(id, m)| valid_id(id) && m.is_object()) {
                let kept = SessionMemory {
                    acc: within(m.get("acc"), ACCESSORY_COUNT),
                    seen: when(m.get("seen")),
                    done: when(m.get("done")),
                    tucked: when(m.get("tucked")),
                    out: when(m.get("out")),
                    last: when(m.get("last")),
                };
                memory.sessions.insert(id.clone(), kept);
            }
        }
        memory
    }

    fn load(paths: &Paths) -> Self {
        let read = |p: &Path| fs::read_to_string(p).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok());
        if let Some(raw) = read(&paths.memory) {
            return Self::repair(&raw);
        }
        // First start: keep the colors and accessories the browser version gave.
        let mut memory = read(&paths.legacy_memory).map(|raw| Self::repair(&raw)).unwrap_or_default();
        for m in memory.sessions.values_mut() {
            *m = SessionMemory { acc: m.acc, ..Default::default() };
        }
        memory
    }
}

// ---------- What the page receives ----------

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Plush {
    pub id: String,
    pub project: String,
    pub title: String,
    pub app: &'static str,
    /// work, ask, done, rest or sleep.
    pub mood: &'static str,
    /// For ask: approval or question.
    pub need: Option<&'static str>,
    pub since: f64,
    pub look: u32,
    pub acc: u32,
    /// You put it away, and nothing new happened since.
    pub tucked: bool,
    /// You took it out of the basket, and nothing new happened since.
    pub out: bool,
}

struct Raw {
    id: String,
    project: String,
    title: String,
    worked: bool,
    app: &'static str,
    state: State,
    need: Option<&'static str>,
    since: f64,
    started_at: f64,
}

fn mood_of(s: &Raw, m: &SessionMemory, now: f64) -> &'static str {
    match s.state {
        State::Work => "work",
        State::Ask => "ask",
        State::Idle => {
            let age = now - s.since;
            let unseen = m.seen.unwrap_or(0.0) < s.since;
            // A session that never worked has not finished anything.
            if unseen && (m.done == Some(s.since) || (s.worked && age < FRESH_MS)) {
                "done"
            } else if age < SLEEP_MS {
                "rest"
            } else {
                "sleep"
            }
        }
    }
}

fn pick_look(projects: &BTreeMap<String, u32>, live: &HashSet<&str>) -> u32 {
    let mut load = [0u64; LOOK_COUNT as usize];
    for (name, look) in projects {
        load[*look as usize] += if live.contains(name.as_str()) { 100 } else { 1 };
    }
    let least = load.iter().min().copied().unwrap_or(0);
    load.iter().position(|l| *l == least).unwrap_or(0) as u32
}

/// Color and pattern are the project, the accessory is the session. Updates `memory`.
fn decorate(mut list: Vec<Raw>, memory: &mut Memory, now: f64) -> Vec<Plush> {
    list.sort_by(|a, b| a.started_at.total_cmp(&b.started_at).then_with(|| a.id.cmp(&b.id)));
    let live: HashSet<&str> = list.iter().map(|s| s.project.as_str()).collect();
    for s in &list {
        if !memory.projects.contains_key(&s.project) {
            let look = pick_look(&memory.projects, &live);
            memory.projects.insert(s.project.clone(), look);
        }
        if memory.sessions.get(&s.id).and_then(|m| m.acc).is_none() {
            let used: HashSet<u32> = list
                .iter()
                .filter(|o| o.id != s.id && o.project == s.project)
                .filter_map(|o| memory.sessions.get(&o.id).and_then(|m| m.acc))
                .collect();
            let start = memory.projects[&s.project] % ACCESSORY_COUNT;
            let acc = (0..ACCESSORY_COUNT).map(|k| (start + k) % ACCESSORY_COUNT).find(|k| !used.contains(k)).unwrap_or(start);
            memory.sessions.entry(s.id.clone()).or_default().acc = Some(acc);
        }
    }
    list.into_iter()
        .map(|s| {
            let m = memory.sessions.entry(s.id.clone()).or_default();
            let mood = mood_of(&s, m, now);
            Plush {
                look: memory.projects[&s.project],
                acc: m.acc.unwrap_or(0),
                tucked: mood != "ask" && m.tucked == Some(s.since),
                out: m.out == Some(s.since),
                mood,
                need: s.need,
                since: s.since,
                app: s.app,
                title: s.title,
                project: s.project,
                id: s.id,
            }
        })
        .collect()
}

// ---------- The reader ----------

pub struct Reader {
    paths: Paths,
    pub memory: Memory,
    saved: String,
    previous: HashMap<String, (State, f64)>,
    titles: HashMap<String, TitleCache>,
}

impl Reader {
    pub fn new(paths: Paths) -> Self {
        let memory = Memory::load(&paths);
        Self { saved: serde_json::to_string(&memory).unwrap_or_default(), paths, memory, previous: HashMap::new(), titles: HashMap::new() }
    }

    pub fn sessions_dir(&self) -> &Path {
        &self.paths.sessions
    }

    pub fn read(&mut self, now: f64) -> Vec<Plush> {
        let mut names: Vec<PathBuf> = match fs::read_dir(&self.paths.sessions) {
            Ok(dir) => dir.flatten().map(|d| d.path()).filter(|p| p.extension().is_some_and(|e| e == "json")).take(MAX_FILES).collect(),
            Err(_) => Vec::new(),
        };
        names.sort();
        let mut raw: Vec<Raw> = Vec::new();
        for s in names.iter().filter_map(|p| read_session(p)) {
            if raw.iter().any(|o| o.id == s.id) {
                continue;
            }
            let before = self.previous.get(&s.id).copied();
            // A menu opened by the user is not a request from Claude: the previous state goes on.
            let menu = s.status.as_deref() == Some("waiting") && s.waiting_for.as_deref() == Some("dialog open");
            let state = if menu {
                before.map_or(State::Idle, |b| b.0)
            } else {
                match s.status.as_deref() {
                    Some("busy" | "shell") => State::Work,
                    Some("waiting") => State::Ask,
                    _ => State::Idle,
                }
            };
            let since = match before {
                Some((st, since)) if st == state => since,
                _ => s.at,
            };
            if before.is_some_and(|(st, _)| st != State::Idle) && state == State::Idle {
                self.memory.sessions.entry(s.id.clone()).or_default().done = Some(since);
            }
            self.previous.insert(s.id.clone(), (state, since));
            let found = self.title_of(&s.id, &s.cwd, now);
            let named = if s.named_by_user { s.name.as_deref().map(|n| clean(n, 120)).unwrap_or_default() } else { String::new() };
            raw.push(Raw {
                worked: self.titles.get(&s.id).is_some_and(|t| t.file.is_some()),
                title: if named.is_empty() { found.unwrap_or_default() } else { named },
                project: project_of(&s.cwd),
                app: if s.desktop { "app" } else { "terminal" },
                need: (state == State::Ask).then(|| if s.waiting_for.as_deref() == Some("input needed") { "question" } else { "approval" }),
                id: s.id,
                state,
                since,
                started_at: s.started_at,
            });
        }
        let list = decorate(raw, &mut self.memory, now);
        let here: HashSet<&str> = list.iter().map(|s| s.id.as_str()).collect();
        self.previous.retain(|id, _| here.contains(id.as_str()));
        self.titles.retain(|id, _| here.contains(id.as_str()));
        for s in &list {
            self.memory.sessions.entry(s.id.clone()).or_default().last = Some(now);
        }
        self.memory.sessions.retain(|_, m| m.last.is_some_and(|t| t >= now - KEEP_MS));
        self.save();
        list
    }

    /// You clicked it: it goes in the toy chest until its session has something new to say.
    pub fn tuck(&mut self, id: &str, now: f64) -> bool {
        let Some((state, since)) = self.previous.get(id).copied() else { return false };
        let m = self.memory.sessions.entry(id.to_owned()).or_default();
        m.seen = Some(now);
        m.out = None;
        if state != State::Ask {
            m.tucked = Some(since);
        }
        true
    }

    /// A click on a head in the basket: the plush comes out until its session moves on, or you put it back.
    pub fn untuck(&mut self, id: &str) -> bool {
        let Some((_, since)) = self.previous.get(id).copied() else { return false };
        let m = self.memory.sessions.entry(id.to_owned()).or_default();
        m.tucked = None;
        m.out = Some(since);
        true
    }

    fn title_of(&mut self, id: &str, cwd: &str, now: f64) -> Option<String> {
        let transcripts = &self.paths.transcripts;
        let c = self.titles.entry(id.to_owned()).or_default();
        if now - c.checked < TITLE_RECHECK_MS {
            return c.title.clone();
        }
        c.checked = now;
        if c.file.is_none() {
            c.file = transcript_of(transcripts, id, cwd);
        }
        let file = c.file.clone()?;
        match fs::metadata(&file) {
            Ok(meta) => {
                let mtime = meta.modified().ok();
                if mtime != c.mtime {
                    c.mtime = mtime;
                    if let Some(title) = scan_title(&file, meta.len()) {
                        c.title = Some(title);
                    }
                }
            }
            Err(_) => c.file = None,
        }
        c.title.clone()
    }

    fn save(&mut self) {
        let Ok(json) = serde_json::to_string(&self.memory) else { return };
        if json == self.saved {
            return;
        }
        match write_private(&self.paths.memory, &json) {
            Ok(()) => self.saved = json,
            Err(e) => eprintln!("Could not save memory: {e}"),
        }
    }
}

/// Written whole or not at all, readable by this account only.
fn write_private(path: &Path, text: &str) -> std::io::Result<()> {
    let dir = path.parent().unwrap_or(Path::new("."));
    let mut builder = fs::DirBuilder::new();
    builder.recursive(true);
    let mut options = fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
        builder.mode(0o700);
        options.mode(0o600);
    }
    builder.create(dir)?;
    let tmp = path.with_extension("json.tmp");
    std::io::Write::write_all(&mut options.open(&tmp)?, text.as_bytes())?;
    fs::rename(&tmp, path)
}

#[cfg(test)]
mod tests;
