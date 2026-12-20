pub mod commands;
pub mod core;
pub mod error;

use tauri::Manager;

use commands::AppState;
use core::{auth, bedrock, media, signature_packs, skins};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let app_state = AppState::new()
                .map_err(|e| Box::<dyn std::error::Error>::from(e.to_string()))?;
            app.manage(app_state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_instances,
            commands::create_instance,
            commands::update_instance,
            commands::delete_instance,
            commands::open_instance_folder,
            commands::open_external_url,
            commands::get_minecraft_versions,
            commands::get_fabric_versions,
            commands::launch_instance,
            commands::kill_instance,
            commands::get_launch_state,
            commands::get_console_history,
            commands::clear_console_history,
            commands::detect_java_installations,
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
            commands::list_content_packs,
            commands::import_content_pack,
            commands::delete_content_pack,
            commands::open_content_folder,
            commands::get_settings,
            commands::save_settings,
            commands::pick_background_image,
            commands::fetch_server_status,
            signature_packs::get_signature_packs,
            signature_packs::install_signature_pack,
            bedrock::get_bedrock_status,
            bedrock::launch_bedrock,
            bedrock::launch_bedrock_server,
            bedrock::open_bedrock_folder,
            skins::list_saved_skins,
            skins::import_skin,
            skins::delete_skin,
            skins::apply_skin,
            media::list_screenshots,
            media::copy_screenshot_to_clipboard,
            media::reveal_screenshot,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Loser Launcher");
}
