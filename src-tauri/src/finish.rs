//! What happens after the last active download finishes.

use std::collections::HashSet;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

use idm_core::downloader::Status;

use crate::state::AppState;

/// The actions the reader can choose from.
const ACTIONS: &[&str] = &["none", "exit", "sleep", "hibernate", "shutdown", "run"];

/// How long the app waits after the last report before it acts, so the last
/// file is moved and its window opened first.
const SETTLE: Duration = Duration::from_secs(2);

fn seen_completions() -> &'static Mutex<HashSet<u64>> {
    static SEEN: OnceLock<Mutex<HashSet<u64>>> = OnceLock::new();
    SEEN.get_or_init(|| Mutex::new(HashSet::new()))
}

/// The saved finish action and its command.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FinishSettings {
    pub action: String,
    pub command: String,
}

/// What the Downloads page reads.
#[tauri::command]
pub(crate) fn finish_settings(state: State<'_, AppState>) -> FinishSettings {
    let prefs = state.preferences();
    FinishSettings {
        action: sanitize_action(&prefs.finish_action)
            .unwrap_or("none")
            .to_string(),
        command: prefs.finish_command,
    }
}

/// Save the finish action. The window sends the whole pair, so an action and
/// its command cannot drift apart.
#[tauri::command]
pub(crate) fn set_finish_settings(
    state: State<'_, AppState>,
    action: String,
    command: String,
) -> Result<FinishSettings, String> {
    let action = sanitize_action(&action)?.to_string();
    let command: String = command.trim().chars().take(500).collect();
    if action == "run" && command.is_empty() {
        return Err("Enter a command for the Run a command action.".to_string());
    }
    let mut prefs = state.preferences();
    prefs.finish_action = action.clone();
    prefs.finish_command = command.clone();
    state.set_preferences(prefs);
    state.save_preferences();
    Ok(FinishSettings { action, command })
}

fn sanitize_action(value: &str) -> Result<&'static str, String> {
    let action = value.trim().to_ascii_lowercase();
    ACTIONS
        .iter()
        .find(|candidate| **candidate == action)
        .copied()
        .ok_or_else(|| "That finish action is not available.".to_string())
}

/// Called for every completion report. The first report of a row starts the
/// settle timer; later reports for the same row do nothing.
pub fn on_completed(app: &AppHandle, id: u64) {
    let first = {
        let mut seen = seen_completions()
            .lock()
            .expect("completion set lock poisoned");
        seen.insert(id)
    };
    if !first {
        return;
    }
    let state = app.state::<AppState>();
    if state.preferences().finish_action == "none" {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(SETTLE).await;
        let state = app.state::<AppState>();
        let prefs = state.preferences();
        let Ok(action) = sanitize_action(&prefs.finish_action) else {
            return;
        };
        if action == "none" {
            return;
        }
        // Another download still moving or waiting in the queue means the
        // batch is not finished yet.
        let busy = state.list().iter().any(|download| {
            download.id != id && matches!(download.status(), Status::Running | Status::Queued)
        });
        if busy {
            return;
        }
        if action == "run" && prefs.finish_command.trim().is_empty() {
            return;
        }
        perform(&app, action, &prefs.finish_command);
    });
}

fn perform(app: &AppHandle, action: &str, command: &str) {
    idm_core::log::write(
        "info",
        &format!("all downloads finished; the finish action is {action}"),
    );
    match action {
        "exit" => {
            crate::lifecycle::save_on_exit(app);
            app.exit(0);
        }
        "run" => {
            let command = command.trim();
            if command.is_empty() {
                return;
            }
            let result = {
                #[cfg(windows)]
                {
                    let shell = std::env::var("COMSPEC").unwrap_or_else(|_| "cmd.exe".to_string());
                    std::process::Command::new(shell)
                        .args(["/C", command])
                        .spawn()
                }
                #[cfg(not(windows))]
                {
                    std::process::Command::new("sh")
                        .args(["-c", command])
                        .spawn()
                }
            };
            if let Err(error) = result {
                idm_core::log::write(
                    "warn",
                    &format!("the finish command could not start: {error}"),
                );
            }
        }
        "sleep" => spawn_power("sleep"),
        "hibernate" => spawn_power("hibernate"),
        "shutdown" => spawn_power("shutdown"),
        _ => {}
    }
}

fn spawn_power(action: &str) {
    #[cfg(windows)]
    let result = match action {
        "sleep" => std::process::Command::new("rundll32.exe")
            .args(["powrprof.dll,SetSuspendState", "0,1,0"])
            .spawn(),
        "hibernate" => std::process::Command::new("shutdown").args(["/h"]).spawn(),
        "shutdown" => std::process::Command::new("shutdown")
            .args([
                "/s",
                "/t",
                "30",
                "/c",
                "B Download Manager: all downloads finished.",
            ])
            .spawn(),
        _ => return,
    };
    #[cfg(not(windows))]
    let result = match action {
        "sleep" => std::process::Command::new("systemctl")
            .args(["suspend"])
            .spawn(),
        "hibernate" => std::process::Command::new("systemctl")
            .args(["hibernate"])
            .spawn(),
        "shutdown" => std::process::Command::new("shutdown")
            .args(["-h", "+1"])
            .spawn(),
        _ => return,
    };
    if let Err(error) = result {
        idm_core::log::write(
            "warn",
            &format!("the finish action {action} could not run: {error}"),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_known_actions_are_accepted() {
        assert_eq!(sanitize_action("shutdown"), Ok("shutdown"));
        assert_eq!(sanitize_action(" None "), Ok("none"));
        assert!(sanitize_action("format").is_err());
    }
}
