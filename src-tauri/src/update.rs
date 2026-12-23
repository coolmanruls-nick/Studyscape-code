//! Updates from GitHub Releases. Nothing pops up by itself: the page asks if there's a newer version,
//! shows a button if so, and only installs when you click it. Your planner data is stored separately
//! from the program, so updating never touches it.
use serde::Serialize;
use std::{fs, path::PathBuf};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::UpdaterExt;

#[derive(Serialize)]
pub struct Available {
  version: String,
  current: String,
  notes: String,
}

#[tauri::command]
pub fn app_version(app: AppHandle) -> String {
  app.package_info().version.to_string()
}

#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<Option<Available>, String> {
  let found = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
  Ok(found.map(|u| Available { version: u.version.clone(), current: u.current_version.clone(), notes: u.body.clone().unwrap_or_default() }))
}

/// Downloads and installs the newest version, sending "update-progress" (0–100) to the page. Windows closes the app
/// for the installer, which opens it again.
#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), String> {
  let found = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
  let Some(update) = found else { return Err("You already have the newest version".into()) };
  let (mut got, mut last) = (0u64, 101u64);
  let page = app.clone();
  let marker = marker(&app);
  if let Some(m) = &marker {
    let _ = m.parent().map(fs::create_dir_all);
    let _ = fs::write(m, b"");
  }
  let done = update
    .download_and_install(
      move |chunk, total| {
        got += chunk as u64;
        let pct = total.filter(|t| *t > 0).map_or(0, |t| (got * 100 / t).min(100));
        if pct != last {
          last = pct;
          let _ = page.emit("update-progress", pct);
        }
      },
      || {},
    )
    .await;
  if let Err(e) = done {
    if let Some(m) = &marker {
      let _ = fs::remove_file(m);
    }
    return Err(e.to_string());
  }
  app.restart();
}

fn marker(app: &AppHandle) -> Option<PathBuf> {
  app.path().app_data_dir().ok().map(|d| d.join("updating"))
}

/// True once, right after an update: the app should open its window even if it was first started hidden with the computer.
pub fn just_updated(app: &AppHandle) -> bool {
  marker(app).is_some_and(|m| fs::remove_file(m).is_ok())
}
