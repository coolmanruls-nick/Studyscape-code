//! Desktop-only pieces: the tray icon, starting with the computer, and automatic backup files.
use serde::{Deserialize, Serialize};
use std::{
  fs,
  path::{Path, PathBuf},
  sync::{
    Mutex,
    atomic::{AtomicBool, Ordering},
  },
};
use tauri::{
  menu::{Menu, MenuItem},
  tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
  AppHandle, Builder, Emitter, LogicalSize, Manager, PhysicalPosition, PhysicalSize, State, WebviewWindow, Window, WindowEvent, Wry,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

const KEEP_DAILY: usize = 14;
const KEEP_EXTRA: usize = 10;

/// Should closing the window keep Studyscape running in the tray?
struct KeepRunning(AtomicBool);

/// The full window's place while it's shrunk to the mini timer, and where the mini timer was last left.
#[derive(Default)]
struct Mini {
  full: Option<(PhysicalPosition<i32>, PhysicalSize<u32>, bool)>,
  last: Option<Place>,
}
#[derive(Clone, Copy, PartialEq, Serialize, Deserialize)]
struct Place {
  x: i32,
  y: i32,
  w: u32,
  h: u32,
}
const MINI: LogicalSize<f64> = LogicalSize { width: 320.0, height: 116.0 };
const MINI_MIN: LogicalSize<f64> = LogicalSize { width: 210.0, height: 88.0 };
const MINI_MAX: LogicalSize<f64> = LogicalSize { width: 760.0, height: 420.0 };
const SMALLEST: LogicalSize<f64> = LogicalSize { width: 900.0, height: 600.0 };   // same as tauri.conf.json

fn mini_file(app: &AppHandle) -> Option<PathBuf> {
  app.path().app_data_dir().ok().map(|d| d.join("mini.json"))
}

/// Remembers where the mini timer is and how big, also for the next time Studyscape is opened.
fn keep_place(window: &Window) {
  let app = window.app_handle();
  let state = app.state::<Mutex<Mini>>();
  // busy means set_mini is changing the window right now: it saves the place itself
  let Ok(mut mini) = state.try_lock() else { return };
  if mini.full.is_none() {
    return;
  }
  if let (Ok(p), Ok(s)) = (window.outer_position(), window.inner_size()) {
    save_place(app, &mut mini, Place { x: p.x, y: p.y, w: s.width, h: s.height });
  }
}

fn save_place(app: &AppHandle, mini: &mut Mini, place: Place) {
  if mini.last == Some(place) {
    return;
  }
  mini.last = Some(place);
  if let (Some(f), Ok(json)) = (mini_file(app), serde_json::to_string(&place)) {
    let _ = f.parent().map(fs::create_dir_all);
    let _ = fs::write(f, json);
  }
}

pub fn show(app: &AppHandle) {
  if let Some(w) = app.get_webview_window("main") {
    let _ = w.show();
    let _ = w.unminimize();
    let _ = w.set_focus();
  }
}

pub fn add(builder: Builder<Wry>) -> Builder<Wry> {
  builder
    // must be first: opening Studyscape again brings back the copy that's already running
    .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
    .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec!["--hidden"])))
    .manage(KeepRunning(AtomicBool::new(true)))
    .manage(Mutex::new(Mini::default()))
    .invoke_handler(tauri::generate_handler![
      set_tray, set_mini, drag_mini, get_autostart, set_autostart, save_backup, list_backups, read_backup, open_backups,
      crate::update::app_version, crate::update::check_update, crate::update::install_update
    ])
    .on_window_event(|window, event| {
      // done moving or resizing it: clicking anything else is the moment to remember where it is
      if matches!(event, WindowEvent::Focused(false) | WindowEvent::CloseRequested { .. }) {
        keep_place(window);
      }
      if let WindowEvent::CloseRequested { api, .. } = event {
        let app = window.app_handle();
        // only hide if there's a tray icon to come back from
        if app.state::<KeepRunning>().0.load(Ordering::Relaxed) && app.tray_by_id("main").is_some() {
          api.prevent_close();
          let _ = window.hide();
          let _ = app.emit("to-tray", ());
        }
      }
    })
}

pub fn setup(app: &mut tauri::App) -> tauri::Result<()> {
  let handle = app.handle().clone();
  let tray = make_tray(&handle);
  if let Err(e) = &tray {
    log::warn!("no tray icon: {e}");
  }
  // started with the computer: stay hidden by the clock
  let updated = crate::update::just_updated(&handle);
  if updated || tray.is_err() || !std::env::args().any(|a| a == "--hidden") {
    show(&handle);
  }
  Ok(())
}

fn make_tray(app: &AppHandle) -> tauri::Result<()> {
  let open = MenuItem::with_id(app, "open", "Open Studyscape", true, None::<&str>)?;
  let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
  let mut tray = TrayIconBuilder::with_id("main")
    .tooltip("Studyscape")
    .menu(&Menu::with_items(app, &[&open, &quit])?)
    .show_menu_on_left_click(false)
    .on_menu_event(|app, e| match e.id().as_ref() {
      "open" => show(app),
      "quit" => app.exit(0),
      _ => {}
    })
    .on_tray_icon_event(|tray, e| {
      if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
        show(tray.app_handle());
      }
    });
  if let Some(icon) = app.default_window_icon() {
    tray = tray.icon(icon.clone());
  }
  tray.build(app)?;
  Ok(())
}

#[tauri::command]
fn set_tray(on: bool, keep: State<KeepRunning>) {
  keep.0.store(on, Ordering::Relaxed);
}

/// Shrinks the window to a small timer that stays on top, or puts it back the way it was.
#[tauri::command]
fn set_mini(window: WebviewWindow, mini: State<Mutex<Mini>>, on: bool) -> tauri::Result<()> {
  let mut mini = mini.lock().unwrap();
  if on == mini.full.is_some() {
    return Ok(());
  }
  if on {
    let max = window.is_maximized()?;
    if max {
      window.unmaximize()?;
    }
    mini.full = Some((window.outer_position()?, window.inner_size()?, max));
    window.set_min_size(Some(MINI_MIN))?;
    window.set_max_size(Some(MINI_MAX))?;
    window.set_maximizable(false)?;
    window.set_decorations(false)?;
    window.set_always_on_top(true)?;
    if mini.last.is_none() {
      mini.last = mini_file(window.app_handle()).and_then(|f| fs::read_to_string(f).ok()).and_then(|t| serde_json::from_str(&t).ok());
    }
    // only go back there if that spot is still on a screen (a monitor may have been unplugged)
    let on_screen = |p: &Place| {
      let (cx, cy) = (p.x + p.w as i32 / 2, p.y + p.h as i32 / 2);
      window.available_monitors().unwrap_or_default().iter().any(|m| {
        let (at, size) = (m.position(), m.size());
        cx >= at.x && cx < at.x + size.width as i32 && cy >= at.y && cy < at.y + size.height as i32
      })
    };
    if let Some(p) = mini.last.filter(on_screen) {
      window.set_position(PhysicalPosition::new(p.x, p.y))?;
      window.set_size(PhysicalSize::new(p.w, p.h))?;
    } else {
      window.set_size(MINI)?;
      // first time: the bottom right corner, above the taskbar
      if let Some(m) = window.current_monitor()? {
        let (area, k) = (m.work_area(), m.scale_factor());
        window.set_position(PhysicalPosition::new(
          area.position.x + area.size.width as i32 - ((MINI.width + 16.0) * k) as i32,
          area.position.y + area.size.height as i32 - ((MINI.height + 16.0) * k) as i32,
        ))?;
      }
    }
  } else if let Some((pos, size, max)) = mini.full.take() {
    if let (Ok(p), Ok(s)) = (window.outer_position(), window.inner_size()) {
      save_place(window.app_handle(), &mut mini, Place { x: p.x, y: p.y, w: s.width, h: s.height });
    }
    window.set_always_on_top(false)?;
    window.set_max_size(None::<LogicalSize<f64>>)?;
    window.set_maximizable(true)?;
    window.set_decorations(true)?;
    window.set_min_size(Some(SMALLEST))?;
    // move first: Windows rescales it on the way if the two screens have different zoom levels
    window.set_position(pos)?;
    window.set_size(size)?;
    if max {
      window.maximize()?;
    }
    window.set_focus()?;
  }
  Ok(())
}

/// Is a mouse button down right now? (Either one: they can be swapped for left-handed use.)
#[cfg(windows)]
fn mouse_held() -> bool {
  #[link(name = "user32")]
  unsafe extern "system" {
    fn GetAsyncKeyState(key: i32) -> i16;
  }
  [1, 2].iter().any(|&k| unsafe { GetAsyncKeyState(k) } < 0)
}
#[cfg(not(windows))]
fn mouse_held() -> bool {
  true
}

/// Moves the mini timer with the mouse, or resizes it from the corner. Starting a drag after the button
/// is already up never ends, and then every later drag is ignored, so check first.
#[tauri::command]
fn drag_mini(window: Window, resize: bool) -> tauri::Result<()> {
  if !mouse_held() {
    return Ok(());
  }
  if resize {
    // Tauri doesn't export the direction's type, so it's read from its name
    window.start_resize_dragging(serde_json::from_str("\"SouthEast\"")?)
  } else {
    window.start_dragging()
  }
}

#[tauri::command]
fn get_autostart(app: AppHandle) -> bool {
  app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command]
fn set_autostart(app: AppHandle, on: bool) -> Result<bool, String> {
  let auto = app.autolaunch();
  if on != auto.is_enabled().unwrap_or(false) {
    if on { auto.enable() } else { auto.disable() }.map_err(|e| e.to_string())?;
  }
  auto.is_enabled().map_err(|e| e.to_string())
}

/* ---------- backups ---------- */

/// Documents\Studyscape Backups, or the app's own data folder if Documents can't be written to.
fn backup_dir(app: &AppHandle) -> Result<PathBuf, String> {
  let paths = app.path();
  let options = [paths.document_dir().map(|d| d.join("Studyscape Backups")), paths.app_data_dir().map(|d| d.join("backups"))];
  let mut problem = String::from("no folder available");
  for dir in options.into_iter().flatten() {
    let probe = dir.join(".write-test");
    match fs::create_dir_all(&dir).and_then(|_| fs::write(&probe, b"ok")) {
      Ok(()) => {
        let _ = fs::remove_file(probe);
        return Ok(dir);
      }
      Err(e) => problem = e.to_string(),
    }
  }
  Err(problem)
}

/// studyscape-2026-12-21.json (daily) or studyscape-2026-12-21-224501-before-erase.json (extra copy)
fn is_backup_name(name: &str) -> bool {
  name.len() < 80
    && name.starts_with("studyscape-")
    && name.ends_with(".json")
    && name.trim_end_matches(".json").chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}
fn is_extra(name: &str) -> bool {
  name.contains("-before-")
}

/// Newest first (the date is in the name).
fn names(dir: &Path) -> Vec<String> {
  let mut out: Vec<String> = fs::read_dir(dir)
    .into_iter()
    .flatten()
    .flatten()
    .filter_map(|e| e.file_name().into_string().ok())
    .filter(|n| is_backup_name(n))
    .collect();
  out.sort_by(|a, b| b.trim_end_matches(".json").cmp(a.trim_end_matches(".json")));
  out
}

fn write_backup(dir: &Path, name: &str, contents: &str) -> Result<(), String> {
  if !is_backup_name(name) {
    return Err("bad backup name".into());
  }
  // write next to it first, so a crash halfway never leaves a broken backup
  let tmp = dir.join(format!("{name}.tmp"));
  fs::write(&tmp, contents).and_then(|_| fs::rename(&tmp, dir.join(name))).map_err(|e| e.to_string())?;
  let (extra, daily): (Vec<_>, Vec<_>) = names(dir).into_iter().partition(|n| is_extra(n));
  for old in daily.iter().skip(KEEP_DAILY).chain(extra.iter().skip(KEEP_EXTRA)) {
    let _ = fs::remove_file(dir.join(old));
  }
  Ok(())
}

#[tauri::command]
fn save_backup(app: AppHandle, name: String, contents: String) -> Result<(), String> {
  write_backup(&backup_dir(&app)?, &name, &contents)
}

#[tauri::command]
fn list_backups(app: AppHandle) -> Result<Vec<String>, String> {
  Ok(names(&backup_dir(&app)?))
}

#[tauri::command]
fn read_backup(app: AppHandle, name: String) -> Result<String, String> {
  if !is_backup_name(&name) {
    return Err("bad backup name".into());
  }
  fs::read_to_string(backup_dir(&app)?.join(name)).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_backups(app: AppHandle) -> Result<(), String> {
  let dir = backup_dir(&app)?;
  let opener = if cfg!(windows) { "explorer" } else if cfg!(target_os = "macos") { "open" } else { "xdg-open" };
  std::process::Command::new(opener).arg(dir).spawn().map(|_| ()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn keeps_newest_and_rejects_bad_names() {
    let dir = std::env::temp_dir().join(format!("studyscape-test-{}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join("my-notes.json"), "mine").unwrap();
    for d in 1..=20 {
      write_backup(&dir, &format!("studyscape-2026-12-{d:02}.json"), "{}").unwrap();
    }
    write_backup(&dir, "studyscape-2026-12-05-101500-before-erase.json", "{}").unwrap();
    write_backup(&dir, "studyscape-2026-12-20.json", "{\"a\":1}").unwrap(); // same day again: replaced
    let all = names(&dir);
    assert_eq!(all.iter().filter(|n| !is_extra(n)).count(), KEEP_DAILY);
    assert_eq!(all[0], "studyscape-2026-12-20.json");
    assert!(all.contains(&"studyscape-2026-12-05-101500-before-erase.json".to_string()));
    assert_eq!(fs::read_to_string(dir.join("studyscape-2026-12-20.json")).unwrap(), "{\"a\":1}");
    assert!(dir.join("my-notes.json").exists());
    for bad in ["../studyscape-x.json", "studyscape-..\\x.json", "other.json", "studyscape-1.exe"] {
      assert!(write_backup(&dir, bad, "").is_err());
    }
    fs::remove_dir_all(&dir).unwrap();
  }
}
