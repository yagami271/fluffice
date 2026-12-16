// Fluffice, native: plush companions sitting on the edge of the Dock or the taskbar.
// The window is a transparent strip that lets clicks through, except where a plush stands.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod open;
mod sessions;
mod watch;

use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::Emitter;
use tauri::tray::TrayIconBuilder;
use tauri::{LogicalPosition, LogicalSize, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use watch::{Feed, Msg};

/// The sessions as last sent to the page, for a page that just loaded.
#[tauri::command]
fn sessions(feed: State<'_, Feed>) -> String {
    feed.latest.lock().unwrap().clone()
}

/// A click on a plush: its session comes to the front, and the plush goes in the basket
/// until its session has something new to say.
#[tauri::command]
fn open_session(id: String, feed: State<'_, Feed>) {
    if id.len() <= 64 {
        let tx = feed.tx.lock().unwrap();
        let _ = tx.send(Msg::Open(id.clone()));
        let _ = tx.send(Msg::Tuck(id));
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

struct MenuItems {
    sound: CheckMenuItem<tauri::Wry>,
    quit: MenuItem<tauri::Wry>,
}

/// The page says at start what the menu shows. It keeps the sound setting, with the sounds, and it knows
/// the language of the Mac, which an app opened from the Finder does not find in its environment.
#[tauri::command]
fn menu_is(french: bool, sound: bool, items: State<'_, MenuItems>) {
    let _ = items.sound.set_text(if french { "Son" } else { "Sound" });
    let _ = items.sound.set_checked(sound);
    let _ = items.quit.set_text(if french { "Quitter Fluffice" } else { "Quit Fluffice" });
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

fn main() {
    let hitboxes = Arc::new(Hitboxes::default());
    tauri::Builder::default()
        .manage(hitboxes.clone())
        .invoke_handler(tauri::generate_handler![set_hitboxes, log, sessions, open_session, menu_is])
        .setup(move |app| {
            let paths = sessions::Paths::from_env().ok_or("no home folder")?;
            app.manage(watch::start(app.handle().clone(), paths));

            // No icon in the Dock: Fluffice lives in the menu bar.
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            // Before the page, which sets them as soon as it loads.
            let sound = CheckMenuItem::with_id(app, "sound", "Sound", true, true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit Fluffice", true, None::<&str>)?;
            app.manage(MenuItems { sound: sound.clone(), quit: quit.clone() });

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

            let menu = Menu::with_items(app, &[&sound, &PredefinedMenuItem::separator(app)?, &quit])?;
            let mut tray = TrayIconBuilder::with_id("fluffice").tooltip("Fluffice").menu(&menu).on_menu_event(move |app, event| {
                if event.id() == "quit" {
                    app.exit(0);
                } else if event.id() == "sound" {
                    let _ = app.emit("sound", sound.is_checked().unwrap_or(true));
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
