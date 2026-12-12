//! Brings forward the window where a session runs.
//! On a Mac: the exact tab in Terminal or iTerm, otherwise the app it runs in (PhpStorm, VS Code, the Claude app…).
//! Elsewhere: nothing yet.

/// Called on its own thread: `ps` and `osascript` may take a moment.
pub fn session(pid: u64) {
    #[cfg(target_os = "macos")]
    mac::open(pid);
    #[cfg(not(target_os = "macos"))]
    let _ = pid;
}

#[cfg(target_os = "macos")]
mod mac {
    use std::process::Command;

    // Each script receives the tab's terminal, such as /dev/ttys003, and selects the tab that has it.
    const TERMINAL: &str = r#"on run argv
  set wanted to item 1 of argv
  tell application id "com.apple.Terminal"
    repeat with w in windows
      repeat with t in tabs of w
        if tty of t is wanted then
          set selected tab of w to t
          set index of w to 1
        end if
      end repeat
    end repeat
    activate
  end tell
end run"#;

    const ITERM: &str = r#"on run argv
  set wanted to item 1 of argv
  tell application id "com.googlecode.iterm2"
    repeat with w in windows
      repeat with t in tabs of w
        repeat with s in sessions of t
          if tty of s is wanted then
            tell w to select
            tell t to select
            tell s to select
          end if
        end repeat
      end repeat
    end repeat
    activate
  end tell
end run"#;

    pub fn open(pid: u64) {
        let Some(app) = host_app(pid) else { return };
        let script = match app.rsplit('/').next() {
            Some("Terminal.app") => Some(TERMINAL),
            Some("iTerm.app") => Some(ITERM),
            _ => None,
        };
        if let (Some(script), Some(tty)) = (script, tty_of(pid)) {
            let selected = Command::new("/usr/bin/osascript").args(["-e", script, &tty]).output();
            if selected.is_ok_and(|o| o.status.success()) {
                return;
            }
        }
        // Without the tab (or without the permission to pick it), at least the app.
        let _ = Command::new("/usr/bin/open").arg("-a").arg(&app).output();
    }

    /// One field of a process, as `ps` gives it.
    fn ps(pid: u64, field: &str) -> Option<String> {
        let out = Command::new("/bin/ps").args(["-o", field, "-p", &pid.to_string()]).output().ok()?;
        out.status.success().then(|| String::from_utf8_lossy(&out.stdout).trim().to_owned())
    }

    /// The app the session runs in: going up from its parent, the first process whose program lies in an `.app`.
    /// Not from the session itself: the Claude app runs `claude` from a `claude.app` of its own, which is not a window.
    fn host_app(pid: u64) -> Option<String> {
        let parent = |pid: u64| ps(pid, "ppid=")?.parse::<u64>().ok().filter(|p| *p > 1);
        let mut pid = parent(pid)?;
        for _ in 0..32 {
            let program = ps(pid, "comm=")?;
            if let Some(end) = program.find(".app/") {
                return Some(program[..end + 4].to_owned());
            }
            pid = parent(pid)?;
        }
        None
    }

    /// The terminal of a session, such as /dev/ttys003; nothing else is passed to a script.
    fn tty_of(pid: u64) -> Option<String> {
        let name = ps(pid, "tty=")?;
        let number = name.strip_prefix("ttys")?;
        (!number.is_empty() && number.len() <= 4 && number.bytes().all(|b| b.is_ascii_digit())).then(|| format!("/dev/{name}"))
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn this_test_runs_inside_some_app_or_none() {
            // Wherever the tests run, the answer is an .app bundle or nothing, never a bare program.
            if let Some(app) = host_app(std::process::id() as u64) {
                assert!(app.ends_with(".app"), "{app}");
            }
        }

        #[test]
        fn a_process_that_does_not_exist_has_no_app() {
            assert_eq!(host_app(4_000_000), None);
            assert_eq!(tty_of(4_000_000), None);
        }
    }
}
