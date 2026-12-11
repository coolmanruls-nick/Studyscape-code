#[cfg(desktop)]
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
#[cfg(desktop)]
use tauri_plugin_updater::UpdaterExt;

/// On launch, ask GitHub if there's a newer Studyscape. If there is, offer to install it.
/// Your planner data is stored separately from the program, so updating never touches it.
#[cfg(desktop)]
async fn check_for_update(app: tauri::AppHandle) -> Result<(), Box<dyn std::error::Error>> {
  let Some(update) = app.updater()?.check().await? else { return Ok(()) };
  let (version, current) = (update.version.clone(), update.current_version.clone());
  // the release's patch notes (from CHANGELOG.md), without the install instructions under the "---"
  let notes = update.body.clone().unwrap_or_default();
  let notes = notes.split("\n---").next().unwrap_or("").replace("**", "").trim().to_string();
  let notes = if notes.is_empty() { String::new() } else { format!("What's new:\n{notes}\n\n") };
  let handle = app.clone();
  let install = tauri::async_runtime::spawn_blocking(move || {
    handle
      .dialog()
      .message(format!(
        "Studyscape {version} is ready (you have {current}).\n\n{notes}Install it now? Studyscape will close for a moment and reopen. Your planner stays exactly as it is."
      ))
      .title("Update available")
      .kind(MessageDialogKind::Info)
      .buttons(MessageDialogButtons::OkCancelCustom("Update now".into(), "Later".into()))
      .blocking_show()
  })
  .await?;
  if install {
    update.download_and_install(|_, _| {}, || {}).await?;
    app.restart();
  }
  Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  // Windows notifications for reminders (the page calls them through window.__TAURI__.notification)
  let builder = tauri::Builder::default().plugin(tauri_plugin_notification::init());
  #[cfg(desktop)]
  let builder = builder
    .plugin(tauri_plugin_updater::Builder::new().build())
    .plugin(tauri_plugin_dialog::init());
  builder
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      // only installed (release) builds check for updates, not `cargo tauri dev`
      #[cfg(desktop)]
      if !cfg!(debug_assertions) {
        let handle = app.handle().clone();
        tauri::async_runtime::spawn(async move {
          if let Err(e) = check_for_update(handle).await {
            log::warn!("update check skipped: {e}");   // offline etc.: just try again next launch
          }
        });
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
