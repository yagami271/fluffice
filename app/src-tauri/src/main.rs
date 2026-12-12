// Fluffice, native: plush companions sitting on the edge of the Dock or the taskbar.
// The window is a transparent strip that lets clicks through, except where a plush stands.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod sessions;
mod watch;

use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::menu::{Menu, MenuItem};
use tauri::Emitter;
use tauri::tray::TrayIconBuilder;
use tauri::{LogicalPosition, LogicalSize, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use watch::{Feed, Msg};

/// The sessions as last sent to the page, for a page that just loaded.
#[tauri::command]
fn sessions(feed: State<'_, Feed>) -> String {
    feed.latest.lock().unwrap().clone()
}

/// A click on a plush: it goes in the basket until its session has something new to say.
#[tauri::command]
fn tuck(id: String, feed: State<'_, Feed>) {
    if id.len() <= 64 {
        let _ = feed.tx.lock().unwrap().send(Msg::Tuck(id));
    }
}

/// A click on a head in the basket: that plush comes back out.
#[tauri::command]
fn untuck(id: String, feed: State<'_, Feed>) {
    if id.len() <= 64 {
        let _ = feed.tx.lock().unwrap().send(Msg::Untuck(id));
    }
}

/// Height of the strip in CSS pixels: room for a plush, its sign and a speech bubble.
const STRIP_HEIGHT: f64 = 240.0;

/// Where the plushes stand, as [x, y, width, height] in CSS pixels of the strip.
#[derive(Default)]
struct Hitboxes(Mutex<Vec<[f64; 4]>>);

#[tauri::command]
fn set_hitboxes(boxes: Vec<[f64; 4]>, hitboxes: State<'_, Arc<Hitboxes>>) {
    let kept = boxes.into_iter().filter(|b| b.iter().all(|v| v.is_finite())).take(64).collect();
    *hitboxes.0.lock().unwrap() = kept;
}

/// The page reports its errors here, since the strip has no developer tools open.
#[tauri::command]
fn log(message: String) {
    eprintln!("[page] {}", message.chars().take(500).collect::<String>());
}

/// Lays the strip along the bottom of the work area: just above the Dock or the taskbar.
fn place(win: &WebviewWindow) -> tauri::Result<()> {
    let Some(monitor) = win.primary_monitor()?.or(win.current_monitor()?) else { return Ok(()) };
    let scale = monitor.scale_factor();
    let area = monitor.work_area();
    let left = area.position.x as f64 / scale;
    let width = area.size.width as f64 / scale;
    let bottom = (area.position.y as f64 + area.size.height as f64) / scale;
    win.set_size(LogicalSize::new(width, STRIP_HEIGHT))?;
    win.set_position(LogicalPosition::new(left, bottom - STRIP_HEIGHT))?;
    Ok(())
}

/// A transparent window cannot let clicks through only in places, so the cursor is watched:
/// over a plush the strip catches the mouse, anywhere else the click goes to the app below.
fn follow_cursor(win: WebviewWindow, hitboxes: Arc<Hitboxes>) {
    std::thread::spawn(move || {
        let mut catching = false;
        let mut frame = None;
        for tick in 0u64.. {
            std::thread::sleep(Duration::from_millis(40));
            // The strip rarely moves: ask where it is once a second, the cursor every time.
            if tick % 25 == 0 || frame.is_none() {
                frame = win.outer_position().ok().zip(win.scale_factor().ok());
            }
            let (Some((origin, scale)), Ok(cursor)) = (frame, win.cursor_position()) else { continue };
            let x = (cursor.x - origin.x as f64) / scale;
            let y = (cursor.y - origin.y as f64) / scale;
            let over = hitboxes.0.lock().unwrap().iter().any(|b| x >= b[0] && x <= b[0] + b[2] && y >= b[1] && y <= b[1] + b[3]);
            if over != catching && win.set_ignore_cursor_events(!over).is_ok() {
                catching = over;
                // The page cannot see the cursor leave: tell it, so an open basket can close.
                let _ = win.emit("hover", over);
            }
        }
    });
}

fn french() -> bool {
    ["LC_ALL", "LC_MESSAGES", "LANG"].iter().filter_map(|k| std::env::var(k).ok()).any(|v| v.starts_with("fr"))
}

fn main() {
    let hitboxes = Arc::new(Hitboxes::default());
    tauri::Builder::default()
        .manage(hitboxes.clone())
        .invoke_handler(tauri::generate_handler![set_hitboxes, log, sessions, tuck, untuck])
        .setup(move |app| {
            let paths = sessions::Paths::from_env().ok_or("no home folder")?;
            app.manage(watch::start(app.handle().clone(), paths));

            // No icon in the Dock: Fluffice lives in the menu bar.
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            // FLUFFICE_DEBUG=1: the page tells the terminal what it shows.
            let page = if std::env::var_os("FLUFFICE_DEBUG").is_some() { "strip.html?debug" } else { "strip.html" };
            let strip = WebviewWindowBuilder::new(app, "strip", WebviewUrl::App(page.into()))
                .title("Fluffice")
                .transparent(true)
                .decorations(false)
                .shadow(false)
                .resizable(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .visible_on_all_workspaces(true)
                .focused(false)
                .focusable(false)
                .accept_first_mouse(true)
                .visible(false)
                .build()?;
            place(&strip)?;
            strip.set_ignore_cursor_events(true)?;
            strip.show()?;
            follow_cursor(strip, hitboxes.clone());

            let quit = MenuItem::with_id(app, "quit", if french() { "Quitter Fluffice" } else { "Quit Fluffice" }, true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&quit])?;
            let mut tray = TrayIconBuilder::with_id("fluffice").tooltip("Fluffice").menu(&menu).on_menu_event(|app, event| {
                if event.id() == "quit" {
                    app.exit(0);
                }
            });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Fluffice could not start");
}
