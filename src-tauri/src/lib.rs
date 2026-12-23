pub mod commands;
pub mod core;
pub mod error;

use tauri::Manager;

use commands::AppState;
use core::{auth, signature_packs};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let app_state = AppState::new(Some(app.handle().clone()))
                .map_err(|e| Box::<dyn std::error::Error>::from(e.to_string()))?;
            app.manage(app_state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_instances,
            commands::create_instance,
            commands::update_instance,
            commands::delete_instance,
            commands::instance_disk_cleanup,
            commands::open_instance_folder,
            commands::open_external_url,
            commands::get_minecraft_versions,
            commands::get_loader_versions,
            commands::launch_instance,
            commands::kill_instance,
            commands::get_launch_state,
            commands::get_console_history,
            commands::clear_console_history,
            commands::export_console_logs,
            commands::detect_java_installations,
            commands::validate_java_executable,
            commands::pick_java_executable,
            commands::download_java_runtime,
            auth::start_ms_login,
            auth::cancel_ms_login,
            auth::get_accounts,
            auth::create_offline_account,
            auth::set_active_account,
            auth::remove_account,
            auth::refresh_active_account,
            commands::search_modrinth_mods,
            commands::install_modrinth_mod,
            commands::list_instance_mods,
            commands::toggle_instance_mod,
            commands::delete_instance_mod,
            commands::get_settings,
            commands::save_settings,
            commands::get_discord_rpc_status,
            commands::set_discord_rpc_mode,
            commands::set_discord_rpc_enabled,
            signature_packs::get_signature_packs,
            signature_packs::install_signature_pack,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Loser Launcher")
        .run(|app_handle, event| {
            if let tauri::RunEvent::Exit = event {
                if let Some(state) = app_handle.try_state::<AppState>() {
                    state.discord_rpc.shutdown();
                }
            }
        });
}
