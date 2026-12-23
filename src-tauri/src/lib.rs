#[cfg(desktop)]
mod desktop;
#[cfg(desktop)]
mod update;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  // Windows notifications for reminders (the page calls them through window.__TAURI__.notification)
  let builder = tauri::Builder::default().plugin(tauri_plugin_notification::init());
  #[cfg(desktop)]
  let builder = desktop::add(builder).plugin(tauri_plugin_updater::Builder::new().build());
  builder
    .setup(|app| {
      #[cfg(desktop)]
      desktop::setup(app)?;
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
