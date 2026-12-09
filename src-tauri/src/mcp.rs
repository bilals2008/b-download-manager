//! The door the MCP server of the download manager talks through.
//!
//! The server is a separate program for an assistant to start; this switch
//! decides whether it may reach this application at all. Off by default: the
//! bridge refuses every assistant route while it is off. Under the switch are
//! the separate permissions: an assistant that may look at the list is not the
//! same one that may delete a file.

use tauri::State;

use crate::state::AppState;

/// What an assistant may do, as the Advanced page shows it.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpOptions {
    /// The door itself. Every route below is refused while it is shut.
    enabled: bool,
    /// Start a new download.
    add: bool,
    /// Pause or resume a download.
    control: bool,
    /// Take a download out of the list.
    remove: bool,
    /// Delete a finished file from disk.
    delete: bool,
}

fn options_of(state: &AppState) -> McpOptions {
    let settings = state.engine_settings();
    McpOptions {
        enabled: settings.mcp_enabled,
        add: settings.mcp_allow_add,
        control: settings.mcp_allow_control,
        remove: settings.mcp_allow_remove,
        delete: settings.mcp_allow_delete,
    }
}

/// What an AI assistant may do through the MCP door.
#[tauri::command]
pub fn mcp_options(state: State<'_, AppState>) -> McpOptions {
    options_of(&state)
}

/// Whether an AI assistant may drive the app through the MCP door.
#[tauri::command]
pub fn mcp_enabled(state: State<'_, AppState>) -> bool {
    state.engine_settings().mcp_enabled
}

/// Turn the MCP door on or off, and keep the choice.
#[tauri::command]
pub fn set_mcp_enabled(state: State<'_, AppState>, enabled: bool) -> bool {
    state.modify_settings(|settings| {
        settings.mcp_enabled = enabled;
    });
    state.save_engine_settings();
    enabled
}

/// Turn one permission under the door on or off.
///
/// An unknown name changes nothing and gives back what the door already
/// allows, so a stale window cannot open a permission by asking for it.
#[tauri::command]
pub fn set_mcp_option(state: State<'_, AppState>, option: String, enabled: bool) -> McpOptions {
    state.modify_settings(|settings| match option.as_str() {
        "enabled" => settings.mcp_enabled = enabled,
        "add" => settings.mcp_allow_add = enabled,
        "control" => settings.mcp_allow_control = enabled,
        "remove" => settings.mcp_allow_remove = enabled,
        "delete" => settings.mcp_allow_delete = enabled,
        _ => {}
    });
    state.save_engine_settings();
    options_of(&state)
}
