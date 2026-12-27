//! The torrent window: one window for every job.

use serde_json::json;

use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

/// The label of the torrent window.
pub const WINDOW: &str = "torrent";

/// The window opens wide: the left pane lists the jobs and the right one shows
/// the files, the peers and the trackers of the job that is chosen, which is
/// two panes side by side rather than a column.
const WIDTH: f64 = 1040.0;
const HEIGHT: f64 = 700.0;
const MIN_WIDTH: f64 = 760.0;
const MIN_HEIGHT: f64 = 520.0;

/// Open the torrent window, or bring it forward. The job that was just added
/// is named, so the window can show it first; a window that is only being
/// raised names none.
pub(crate) fn show(app: &AppHandle, id: Option<&str>) {
    let app = app.clone();
    let id = id.map(str::to_string);
    let _ = app
        .clone()
        .run_on_main_thread(move || show_now(&app, id.as_deref()));
}

fn show_now(app: &AppHandle, id: Option<&str>) {
    if let Some(window) = app.get_webview_window(WINDOW) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        if let Some(id) = id {
            let _ = window.emit("torrent://job", json!({ "id": id }));
        }
        return;
    }

    let mut builder = WebviewWindowBuilder::new(app, WINDOW, WebviewUrl::App("index.html".into()))
        .title("Torrents")
        .inner_size(WIDTH, HEIGHT)
        .min_inner_size(MIN_WIDTH, MIN_HEIGHT)
        .decorations(false)
        .center()
        .visible(false);
    // The marker says what this window is before the page loads. It is set
    // whether or not a job is named, because a window without it renders the
    // main window again and never becomes visible.
    let marker = match id {
        Some(id) => format!("window.__BDM_TORRENT__ = {{ id: \"{id}\" }};"),
        None => "window.__BDM_TORRENT__ = {};".to_string(),
    };
    builder = builder.initialization_script(marker);
    match builder.build() {
        Ok(window) => crate::window_style::round_corners(&window),
        Err(error) => {
            idm_core::log::write("warn", &format!("the torrent window did not open: {error}"))
        }
    }
}

/// Open the torrent window, or bring the one that is there forward. There is
/// one window for every job, so this never opens a second one.
///
/// Async on purpose: the window is built on the main thread, the one the
/// window toolkit runs on, and a synchronous command runs on that same
/// thread — there `run_on_main_thread` runs the build inline, inside the
/// webview's IPC handler, and WebView2 never finishes creating the window.
#[tauri::command(async)]
pub fn show_torrent_window(app: AppHandle) {
    show(&app, None);
}
