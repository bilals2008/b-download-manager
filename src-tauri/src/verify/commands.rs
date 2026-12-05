//! The commands the verification window calls.
//!
//! A check is started here and runs on a thread of its own; the command
//! returns the job number at once so the page can draw the bar and offer Stop.
//! What it finds arrives as `verify://done`, which every window of the
//! application hears, so a completion window can show the result too.

use tauri::{AppHandle, Emitter, Manager, State};

use super::job;
use super::report::VerificationReport;
use super::window::{self, Prefill};
use super::Verifier;

/// What the window shows about a chosen file.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileInsight {
    /// The path as it will be read.
    pub path: String,
    /// The name the row shows.
    pub name: String,
    /// The size of the file in bytes.
    pub size: u64,
}

/// Show the verification window, pointed at a file when one is given.
///
/// A download's row or properties window hands in its path and its id, so the
/// window opens on the file the reader meant instead of an empty drop zone.
///
/// Runs off the main thread so the window is built by the event loop rather
/// than inside the IPC handler, which WebView2 will not create a webview from.
#[tauri::command]
pub(crate) async fn verify_open_window(
    app: AppHandle,
    path: Option<String>,
    expected: Option<String>,
    algorithm: Option<String>,
    download_id: Option<u64>,
) -> Result<(), String> {
    let clean = |value: Option<String>| {
        value
            .map(|text| text.trim().to_string())
            .filter(|text| !text.is_empty())
    };
    let prefill = Prefill {
        path: clean(path),
        expected: clean(expected),
        algorithm: clean(algorithm),
        download_id,
    };
    // A window that is still being built takes it from here when its page
    // renders; one that is already open takes it from the event below.
    window::set_prefill(prefill.clone());
    let handle = app.clone();
    app.run_on_main_thread(move || {
        if let Err(error) = window::show(&handle) {
            idm_core::log::write(
                "warn",
                &format!("the verification window did not open: {error}"),
            );
        }
        if let Some(window) = handle.get_webview_window(window::WINDOW) {
            let _ = window.emit(window::PREFILL_EVENT, prefill);
        }
    })
    .map_err(|error| error.to_string())
}

/// What the window was opened on, if a download sent it here.
#[tauri::command]
pub(crate) fn verify_take_prefill() -> Option<Prefill> {
    window::take_prefill()
}

/// The name and the size of a file, before anything is read.
#[tauri::command]
pub(crate) fn verify_inspect(path: String) -> Result<FileInsight, String> {
    let request = job::prepare(&path, None, None, None)?;
    let path = request.path.to_string_lossy().to_string();
    Ok(FileInsight {
        name: VerificationReport::file_name_of(&path),
        size: request.total,
        path,
    })
}

/// Start a check. Returns the job number, which Stop is sent with.
///
/// The expected hash is exactly what the reader's field holds: empty means a
/// calculation, and a calculation is never reported as verified. The window
/// fills the field from the download's saved hash, so what the reader cleared
/// stays cleared.
#[tauri::command]
pub(crate) fn verify_file(
    app: AppHandle,
    path: String,
    algorithm: Option<String>,
    expected: Option<String>,
    download_id: Option<u64>,
) -> Result<u64, String> {
    let request = job::prepare(
        &path,
        algorithm.as_deref(),
        expected.as_deref(),
        download_id,
    )?;
    Ok(job::spawn(&app, request))
}

/// Stop a running check.
#[tauri::command]
pub(crate) fn verify_cancel(verifier: State<'_, Verifier>, job: u64) -> bool {
    verifier.cancel(job)
}

/// The results of earlier checks, newest first.
#[tauri::command]
pub(crate) fn verify_history(verifier: State<'_, Verifier>) -> Vec<VerificationReport> {
    verifier.history()
}

/// Forget every earlier result.
#[tauri::command]
pub(crate) fn verify_clear_history(verifier: State<'_, Verifier>) {
    verifier.clear();
}

/// The newest result for one file, when it was checked before.
#[tauri::command]
pub(crate) fn verify_latest(
    verifier: State<'_, Verifier>,
    path: String,
) -> Option<VerificationReport> {
    verifier.latest_for(path.trim())
}

/// Whether a check is running right now.
#[tauri::command]
pub(crate) fn verify_running(verifier: State<'_, Verifier>) -> bool {
    verifier.is_running()
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_window_hand_off_is_trimmed_and_dropped_when_empty() {
        // The command trims, so a path copied with a trailing space is the
        // file the reader meant.
        let clean = |value: Option<String>| {
            value
                .map(|text| text.trim().to_string())
                .filter(|text| !text.is_empty())
        };
        assert_eq!(
            clean(Some("  C:\\a.bin  ".to_string())),
            Some("C:\\a.bin".to_string())
        );
        assert_eq!(clean(Some("   ".to_string())), None);
        assert_eq!(clean(None), None);
    }
}
