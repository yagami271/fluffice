//! Keeps the page up to date: a change in the session folder shows at once,
//! and every few seconds the clock is checked (a finished session rests after a while, a process can die).

use crate::sessions::{now_ms, Paths, Reader};
use notify::{RecursiveMode, Watcher};
use std::path::Path;
use std::sync::mpsc::{channel, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

const TICK: Duration = Duration::from_secs(4);
const SETTLE: Duration = Duration::from_millis(120);
const SETTLE_AT_MOST: Duration = Duration::from_millis(600);

pub enum Msg {
    Changed,
    Tuck(String),
    Open(String),
}

/// Shared with the commands: the last list sent, and a way to reach the reader.
pub struct Feed {
    pub tx: Mutex<Sender<Msg>>,
    pub latest: Arc<Mutex<String>>,
}

pub fn start(app: AppHandle, paths: Paths) -> Feed {
    let (tx, rx) = channel();
    let latest = Arc::new(Mutex::new(String::from("[]")));
    let feed = Feed { tx: Mutex::new(tx.clone()), latest: latest.clone() };
    std::thread::spawn(move || {
        let mut reader = Reader::new(paths);
        let mut watcher = None;
        let mut sent = String::new();
        loop {
            // The folder may not exist yet: try again until it does.
            if watcher.is_none() {
                watcher = watch(reader.sessions_dir(), tx.clone());
            }
            match rx.recv_timeout(TICK) {
                Ok(msg) => {
                    apply(&mut reader, msg);
                    // Claude Code writes several files in a row: wait for them to settle, but not forever.
                    let until = Instant::now() + SETTLE_AT_MOST;
                    while Instant::now() < until {
                        match rx.recv_timeout(SETTLE) {
                            Ok(more) => apply(&mut reader, more),
                            Err(_) => break,
                        }
                    }
                }
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => break,
            }
            let list = reader.read(now_ms());
            let Ok(json) = serde_json::to_string(&list) else { continue };
            if json != sent {
                sent = json.clone();
                *latest.lock().unwrap() = json;
                let _ = app.emit("sessions", &list);
            }
        }
    });
    feed
}

fn apply(reader: &mut Reader, msg: Msg) {
    match msg {
        Msg::Tuck(id) => _ = reader.tuck(&id, now_ms()),
        Msg::Open(id) => {
            if let Some(pid) = reader.pid_of(&id) {
                std::thread::spawn(move || crate::open::session(pid));
            }
        }
        Msg::Changed => {}
    }
}

fn watch(dir: &Path, tx: Sender<Msg>) -> Option<notify::RecommendedWatcher> {
    if !dir.is_dir() {
        return None;
    }
    let mut watcher = notify::recommended_watcher(move |_: notify::Result<notify::Event>| {
        let _ = tx.send(Msg::Changed);
    })
    .ok()?;
    watcher.watch(dir, RecursiveMode::NonRecursive).ok()?;
    Some(watcher)
}
