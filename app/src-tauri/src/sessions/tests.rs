// What a booby-trapped project, a damaged file or an odd session could try, and the life of a session.
use super::*;
use serde_json::json;

struct Env {
    dir: tempfile::TempDir,
}

impl Env {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        for d in ["claude/sessions", "claude/projects/-x-p", "own", "outside"] {
            fs::create_dir_all(dir.path().join(d)).unwrap();
        }
        Env { dir }
    }
    fn at(&self, p: &str) -> PathBuf {
        self.dir.path().join(p)
    }
    fn reader(&self) -> Reader {
        Reader::new(Paths::at(&self.at("claude"), &self.at("own")))
    }
    fn raw(&self, n: u32, text: &str) {
        fs::write(self.at(&format!("claude/sessions/{n}.json")), text).unwrap();
    }
    /// A live session of this very process, working in /x/p, with fields replaced by `extra`.
    fn session(&self, n: u32, extra: Value) {
        let mut s = json!({ "pid": std::process::id(), "sessionId": format!("s{n}"), "cwd": "/x/p", "startedAt": 1, "status": "busy", "statusUpdatedAt": 1000, "entrypoint": "cli" });
        if let (Some(base), Some(more)) = (s.as_object_mut(), extra.as_object()) {
            base.extend(more.clone());
        }
        self.raw(n, &s.to_string());
    }
    fn title(&self, id: &str, kind: &str, text: &str) {
        let field = if kind == "custom-title" { "customTitle" } else { "aiTitle" };
        let line = json!({ "type": kind, field: text }).to_string();
        let file = self.at(&format!("claude/projects/-x-p/{id}.jsonl"));
        let before = fs::read_to_string(&file).unwrap_or_default();
        fs::write(file, format!("{before}{line}\n")).unwrap();
    }
}

fn by_id(list: &[Plush], id: &str) -> Plush {
    list.iter().find(|s| s.id == id).cloned().unwrap_or_else(|| panic!("{id} missing"))
}

#[test]
fn names_hold_no_invisible_or_reversing_characters() {
    assert_eq!(clean("safe\u{202E}gnp.exe\u{200B}\u{7}", 120), "safegnp.exe");
    assert_eq!(clean("  a\u{2028}b\u{FEFF}  ", 120), "ab");
    assert_eq!(clean(&"é".repeat(5000), 120).chars().count(), 120);
}

#[test]
fn a_project_is_its_folder_and_a_worktree_belongs_to_its_project() {
    assert_eq!(project_of("/x/p"), "p");
    assert_eq!(project_of("/x/p/"), "p");
    assert_eq!(project_of("/x/p/.claude/worktrees/feature"), "p");
    assert_eq!(project_of("C:\\Users\\me\\shop\\.claude\\worktrees\\x"), "shop");
    assert_eq!(project_of("/tmp/scratch-42"), "");
}

#[test]
fn an_unexpected_session_file_is_skipped_and_the_others_still_show() {
    let env = Env::new();
    env.session(1, json!({ "sessionId": "good" }));
    let odd = [
        json!({ "cwd": 5 }),
        json!({ "sessionId": { "a": 1 } }),
        json!({ "sessionId": "../../x" }),
        json!({ "pid": "x" }),
        json!({ "pid": -1 }),
        json!({ "pid": 4_000_000 }),
    ];
    for (i, o) in odd.into_iter().enumerate() {
        env.session(10 + i as u32, o);
    }
    for (i, text) in ["null", "[1]", "{oops", &" ".repeat(200_000), "\u{0}\u{ff}"].iter().enumerate() {
        env.raw(30 + i as u32, text);
    }
    env.session(40, json!({ "sessionId": "dates", "startedAt": "x", "statusUpdatedAt": null, "name": { "a": 1 }, "nameSource": "user" }));
    let list = env.reader().read(5000.0);
    let mut ids: Vec<_> = list.iter().map(|s| s.id.as_str()).collect();
    ids.sort();
    assert_eq!(ids, ["dates", "good"]);
    assert!(list.iter().all(|s| s.since.is_finite()));
}

#[test]
fn a_project_can_have_any_folder_name() {
    let env = Env::new();
    for (i, p) in ["constructor", "__proto__", "toString", ""].iter().enumerate() {
        env.session(i as u32, json!({ "cwd": format!("/x/{p}") }));
    }
    env.session(9, json!({ "status": "constructor" }));
    let list = env.reader().read(5000.0);
    assert_eq!(list.len(), 5);
    assert!(list.iter().all(|s| s.look < LOOK_COUNT && s.acc < ACCESSORY_COUNT));
    assert_eq!(by_id(&list, "s9").mood, "rest");
}

#[test]
fn a_session_id_cannot_reach_a_file_elsewhere() {
    let env = Env::new();
    fs::write(env.at("outside/secret.jsonl"), "{\"type\":\"ai-title\",\"aiTitle\":\"LEAKED\"}\n").unwrap();
    env.session(1, json!({ "sessionId": "../../../outside/secret" }));
    let list = env.reader().read(5000.0);
    assert!(list.is_empty());
}

#[test]
fn titles_come_from_the_transcript_end_and_a_given_name_wins() {
    let env = Env::new();
    env.session(1, json!({}));
    env.title("s1", "ai-title", &"A".repeat(2_000_000));
    env.session(2, json!({}));
    env.title("s2", "ai-title", "safe\u{202E}gnp.exe\u{200B}\u{7}");
    env.session(3, json!({}));
    env.title("s3", "custom-title", "Mine");
    env.title("s3", "ai-title", "Guessed later");
    env.session(4, json!({ "name": "Given", "nameSource": "user" }));
    env.title("s4", "ai-title", "Guessed");
    env.session(5, json!({ "name": "derived name", "nameSource": "derived" }));
    let list = env.reader().read(5000.0);
    assert_eq!(by_id(&list, "s1").title.chars().count(), 120);
    assert_eq!(by_id(&list, "s2").title, "safegnp.exe");
    assert_eq!(by_id(&list, "s3").title, "Mine");
    assert_eq!(by_id(&list, "s4").title, "Given");
    assert_eq!(by_id(&list, "s5").title, "");
}

#[test]
fn a_session_works_finishes_and_rests_once_put_away() {
    let env = Env::new();
    let mut r = env.reader();
    env.session(1, json!({ "status": "busy", "statusUpdatedAt": 1000 }));
    assert_eq!(by_id(&r.read(2000.0), "s1").mood, "work");
    env.session(1, json!({ "status": "idle", "statusUpdatedAt": 3000 }));
    let done = by_id(&r.read(4000.0), "s1");
    assert_eq!((done.mood, done.tucked), ("done", false));
    assert!(r.tuck("s1", 5000.0));
    let away = by_id(&r.read(6000.0), "s1");
    assert_eq!((away.mood, away.tucked), ("rest", true));
    // Something new: it comes out of the chest.
    env.session(1, json!({ "status": "busy", "statusUpdatedAt": 7000 }));
    let back = by_id(&r.read(8000.0), "s1");
    assert_eq!((back.mood, back.tucked), ("work", false));
}

#[test]
fn a_plush_taken_out_of_the_basket_stays_out_until_its_session_moves_on() {
    let env = Env::new();
    let mut r = env.reader();
    env.session(1, json!({ "status": "idle", "statusUpdatedAt": 1000 }));
    let rest = by_id(&r.read(2000.0), "s1");
    assert_eq!((rest.mood, rest.out), ("rest", false));
    assert!(r.untuck("s1"));
    let out = by_id(&r.read(3000.0), "s1");
    assert_eq!((out.out, out.tucked), (true, false));
    // Put back: in the basket again.
    r.tuck("s1", 4000.0);
    let back = by_id(&r.read(5000.0), "s1");
    assert_eq!((back.out, back.tucked), (false, true));
    // Out again, then something new: the usual rules apply.
    r.untuck("s1");
    env.session(1, json!({ "status": "busy", "statusUpdatedAt": 6000 }));
    let moved = by_id(&r.read(7000.0), "s1");
    assert_eq!((moved.mood, moved.out), ("work", false));
    assert!(!r.untuck("nobody"));
}

#[test]
fn finished_sessions_fall_asleep_after_a_while() {
    let env = Env::new();
    let mut r = env.reader();
    env.session(1, json!({ "status": "busy", "statusUpdatedAt": 1000 }));
    r.read(2000.0);
    env.session(1, json!({ "status": "idle", "statusUpdatedAt": 3000 }));
    assert_eq!(by_id(&r.read(4000.0), "s1").mood, "done");
    r.tuck("s1", 5000.0);
    assert_eq!(by_id(&r.read(3000.0 + SLEEP_MS - 1.0), "s1").mood, "rest");
    assert_eq!(by_id(&r.read(3000.0 + SLEEP_MS + 1.0), "s1").mood, "sleep");
}

#[test]
fn the_reason_for_waiting_is_told_apart_and_an_open_menu_is_ignored() {
    let env = Env::new();
    let mut r = env.reader();
    env.session(1, json!({ "status": "busy" }));
    r.read(2000.0);
    env.session(1, json!({ "status": "waiting", "waitingFor": "dialog open", "statusUpdatedAt": 3000 }));
    assert_eq!(by_id(&r.read(4000.0), "s1").mood, "work");
    env.session(1, json!({ "status": "waiting", "waitingFor": "permission prompt", "statusUpdatedAt": 5000 }));
    let ask = by_id(&r.read(6000.0), "s1");
    assert_eq!((ask.mood, ask.need), ("ask", Some("approval")));
    env.session(1, json!({ "status": "waiting", "waitingFor": "input needed", "statusUpdatedAt": 7000 }));
    assert_eq!(by_id(&r.read(8000.0), "s1").need, Some("question"));
    // A plush that needs you cannot be put away.
    r.tuck("s1", 9000.0);
    assert!(!by_id(&r.read(10000.0), "s1").tucked);
}

#[test]
fn a_session_that_just_opened_has_not_finished_anything() {
    let env = Env::new();
    env.session(1, json!({ "status": "idle" }));
    assert_eq!(by_id(&env.reader().read(5000.0), "s1").mood, "rest");
}

#[test]
fn thirty_projects_have_thirty_looks_and_ten_sessions_ten_accessories() {
    let env = Env::new();
    for i in 0..30 {
        env.session(i, json!({ "cwd": format!("/x/p{i}"), "startedAt": 1 + i }));
    }
    let looks: HashSet<u32> = env.reader().read(5000.0).iter().map(|s| s.look).collect();
    assert_eq!(looks.len(), 30);

    let env = Env::new();
    for i in 0..10 {
        env.session(i, json!({ "startedAt": 1 + i }));
    }
    let list = env.reader().read(5000.0);
    assert_eq!(list.iter().map(|s| s.look).collect::<HashSet<_>>().len(), 1);
    assert_eq!(list.iter().map(|s| s.acc).collect::<HashSet<_>>().len(), 10);
}

#[test]
fn looks_survive_a_restart_and_come_from_the_browser_version_the_first_time() {
    let env = Env::new();
    fs::write(env.at("own/memory.json"), json!({ "projects": { "p": 7 }, "sessions": { "s1": { "acc": 4, "desk": 2 } } }).to_string()).unwrap();
    env.session(1, json!({}));
    let first = by_id(&env.reader().read(5000.0), "s1");
    assert_eq!((first.look, first.acc), (7, 4));
    fs::remove_file(env.at("own/memory.json")).unwrap();
    let again = by_id(&env.reader().read(6000.0), "s1");
    assert_eq!((again.look, again.acc), (7, 4));
}

#[test]
fn a_damaged_memory_is_repaired() {
    for raw in [json!(null), json!([]), json!(5), json!("x"), json!({ "projects": null, "sessions": null }),
        json!({ "projects": { "p": "x", "q": 99, "r": -1 }, "sessions": { "s": 5, "../t": {}, "t": { "acc": "z", "seen": "x", "tucked": -4, "out": "x" } } })]
    {
        let memory = Memory::repair(&raw);
        assert!(memory.projects.is_empty());
        assert!(memory.sessions.values().all(|m| m.acc.is_none() && m.seen.is_none() && m.tucked.is_none() && m.out.is_none()));
        assert!(!memory.sessions.contains_key("../t"));
    }
    let env = Env::new();
    env.raw(1, "");
    env.session(2, json!({ "cwd": "/x/constructor" }));
    let mut r = env.reader();
    r.read(5000.0);
    let again = Memory::repair(&serde_json::to_value(&r.memory).unwrap());
    assert_eq!(again, r.memory);
}

#[cfg(unix)]
#[test]
fn the_memory_is_readable_by_this_account_only() {
    use std::os::unix::fs::PermissionsExt;
    let env = Env::new();
    env.session(1, json!({}));
    env.reader().read(5000.0);
    let mode = fs::metadata(env.at("own/strip.json")).unwrap().permissions().mode();
    assert_eq!(mode & 0o777, 0o600);
}
