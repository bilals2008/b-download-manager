//! The File verification window.
//!
//! It is a window of its own, the way the progress and completion windows are:
//! a large file takes minutes to read, and the download list stays usable
//! beside it.
//!
//! A download can open the window already pointed at its file. The page is not
//! loaded at that moment, so the hand-off is not an event: it is kept here and
//! taken by the page with `verify_take_prefill` once it renders.

use std::sync::{Mutex, OnceLock};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

/// The label of the window, and the one the capability must name.
pub const WINDOW: &str = "verify";

/// The event an already-open window takes a new file from.
pub const PREFILL_EVENT: &str = "verify://prefill";

const WIDTH: f64 = 800.0;
const HEIGHT: f64 = 680.0;
const MIN_WIDTH: f64 = 640.0;
const MIN_HEIGHT: f64 = 520.0;

/// What the window should open on, when a download or a row sent it here.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Prefill {
    /// The file to check.
    pub path: Option<String>,
    /// The hash the reader already has, if they have one.
    pub expected: Option<String>,
    /// The algorithm they picked, or "auto".
    pub algorithm: Option<String>,
    /// The download the file belongs to.
    pub download_id: Option<u64>,
}

static PREFILL: OnceLock<Mutex<Option<Prefill>>> = OnceLock::new();

fn slot() -> &'static Mutex<Option<Prefill>> {
    PREFILL.get_or_init(|| Mutex::new(None))
}

/// Leave what the window should open on. A later `show` reads it once.
pub fn set_prefill(prefill: Prefill) {
    *slot().lock().unwrap_or_else(|error| error.into_inner()) = Some(prefill);
}

/// Take what the window should open on. Only the first call after a hand-off
/// gets it, so reopening the window does not repeat an old choice.
pub fn take_prefill() -> Option<Prefill> {
    slot()
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .take()
}

/// Show the verification window, or bring it back to the front.
///
/// Called on the main thread, where the window toolkit lives. The window is
/// hidden until its page has painted, and the page calls `show_ready` once it
/// has, so it never opens on an empty white frame.
pub fn show(app: &AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(WINDOW) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        return Ok(());
    }

    WebviewWindowBuilder::new(app, WINDOW, WebviewUrl::App("index.html".into()))
        .title("File verification")
        .inner_size(WIDTH, HEIGHT)
        .min_inner_size(MIN_WIDTH, MIN_HEIGHT)
        .decorations(false)
        .center()
        .visible(false)
        .initialization_script("window.__BDM_VERIFY__ = true;")
        .build()
        .map(|window| crate::window_style::round_corners(&window))
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_hand_off_is_taken_once() {
        set_prefill(Prefill {
            path: Some("C:\\a.bin".to_string()),
            expected: None,
            algorithm: None,
            download_id: Some(2),
        });
        let taken = take_prefill().expect("the hand-off");
        assert_eq!(taken.path.as_deref(), Some("C:\\a.bin"));
        assert_eq!(taken.download_id, Some(2));
        assert!(take_prefill().is_none(), "the second window opens empty");
    }
}
