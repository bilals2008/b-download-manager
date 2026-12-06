//! The floating mini downloads panel.
//!
//! A small, always-on-top window that follows the active transfers while the
//! main window is behind something else. It is a webview window of its own,
//! built the way the progress and grabber windows are: hidden until its page
//! has painted, with square corners taken off by the window style.
//!
//! The backend owns whether it is open and where it sat, because the window
//! outlives any page reload and the main window's menu has to agree with what
//! is actually on screen. Both are kept in `desktop.json` with the tray
//! choices, so a restart opens the panel where the reader left it.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::Duration;

use serde::Serialize;
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    Window,
};

use crate::prefs::DesktopPreferences;
use crate::state::AppState;

/// The window label, as the capability file and the page know it.
pub const WINDOW: &str = "mini-panel";
/// Told to every window when the panel opens or closes.
pub const VISIBILITY_EVENT: &str = "mini://visibility";

const DEFAULT_WIDTH: f64 = 360.0;
const DEFAULT_HEIGHT: f64 = 320.0;
const MIN_WIDTH: f64 = 300.0;
/// One row under the title: the page can ask for no less than this.
const MIN_HEIGHT: f64 = 96.0;
/// Three tall rows and the title bar; past this the list scrolls instead.
const MAX_HEIGHT: f64 = 560.0;
/// The gap the first position leaves from the screen's corner, which puts the
/// panel above the taskbar rather than under it.
const EDGE_GAP: f64 = 24.0;
const BOTTOM_GAP: f64 = 64.0;

#[derive(Clone, Serialize)]
struct Visibility {
    open: bool,
}

/// Open the panel, building the window the first time.
///
/// The page shows the window once it has painted, so the reader never sees an
/// empty white frame. `quiet` is used for the restore at startup: the panel
/// appears where it was without taking the keyboard from whatever the reader
/// opened first.
fn open(app: &AppHandle, quiet: bool) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(WINDOW) {
        let _ = window.unminimize();
        let _ = window.show();
        if !quiet {
            let _ = window.set_focus();
        }
        set_open(app, true);
        return Ok(());
    }

    let prefs = app.state::<AppState>().preferences();
    let width = prefs
        .mini_panel_width
        .unwrap_or(DEFAULT_WIDTH)
        .clamp(MIN_WIDTH, 1600.0);
    let height = prefs
        .mini_panel_height
        .unwrap_or(DEFAULT_HEIGHT)
        .clamp(MIN_HEIGHT, MAX_HEIGHT);

    let script = if quiet {
        "window.__BDM_MINI__ = true; window.__BDM_MINI_QUIET__ = true;"
    } else {
        "window.__BDM_MINI__ = true;"
    };

    let mut builder = WebviewWindowBuilder::new(app, WINDOW, WebviewUrl::App("index.html".into()))
        .title("Active downloads")
        .inner_size(width, height)
        .min_inner_size(MIN_WIDTH, MIN_HEIGHT)
        .decorations(false)
        .resizable(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .initialization_script(script);

    if let Some((x, y)) = start_position(app, &prefs, width, height) {
        builder = builder.position(x, y);
    }

    let window = builder
        .build()
        .map_err(|error| format!("the mini panel window did not open: {error}"))?;
    crate::window_style::round_corners(&window);
    set_open(app, true);
    Ok(())
}

/// Close the panel and remember that it is closed.
fn close(app: &AppHandle) -> Result<(), String> {
    set_open(app, false);
    if let Some(window) = app.get_webview_window(WINDOW) {
        window.close().map_err(|error| error.to_string())?;
    }
    Ok(())
}

/// Take the height the page measured, keeping the width the reader chose.
///
/// The page is the only place that knows how many rows there are, and the
/// window is the only place that can change size, so the height comes from the
/// page and is kept within what the panel is allowed to be here as well. A
/// height it already has is left alone, so a drag that lands close enough does
/// not cause another resize.
fn fit_height(window: &WebviewWindow, height: f64) -> Result<(), String> {
    if !height.is_finite() {
        return Ok(());
    }
    let scale = window.scale_factor().map_err(|error| error.to_string())?;
    let size = window
        .inner_size()
        .map_err(|error| error.to_string())?
        .to_logical::<f64>(scale);
    let height = height.clamp(MIN_HEIGHT, MAX_HEIGHT);
    if (size.height - height).abs() < 1.0 {
        return Ok(());
    }
    window
        .set_size(LogicalSize::new(size.width, height))
        .map_err(|error| error.to_string())
}

/// Where the saved position is, or a sensible corner close to the tray area.
fn start_position(
    app: &AppHandle,
    prefs: &DesktopPreferences,
    width: f64,
    height: f64,
) -> Option<(f64, f64)> {
    if let (Some(x), Some(y)) = (prefs.mini_panel_x, prefs.mini_panel_y) {
        if is_on_screen(app, x, y, width, height) {
            return Some((x, y));
        }
    }
    let monitor = app.primary_monitor().ok().flatten()?;
    let scale = monitor.scale_factor();
    let origin = monitor.position().to_logical::<f64>(scale);
    let screen = monitor.size().to_logical::<f64>(scale);
    Some((
        origin.x + screen.width - width - EDGE_GAP,
        origin.y + screen.height - height - BOTTOM_GAP,
    ))
}

/// A saved position from another monitor setup can point at nothing. Keep the
/// panel where a piece of its title bar is still reachable.
fn is_on_screen(app: &AppHandle, x: f64, y: f64, width: f64, height: f64) -> bool {
    let Some(monitor) = app.primary_monitor().ok().flatten() else {
        return false;
    };
    let scale = monitor.scale_factor();
    let origin = monitor.position().to_logical::<f64>(scale);
    let screen = monitor.size().to_logical::<f64>(scale);
    x + width > origin.x + 32.0
        && x < origin.x + screen.width - 32.0
        && y >= origin.y
        && y < origin.y + screen.height - 32.0
        && height > 0.0
}

/// Record the open state, write it, and tell the main window's menu.
fn set_open(app: &AppHandle, open: bool) {
    let state = app.state::<AppState>();
    if state.preferences().mini_panel_open != open {
        let mut prefs = state.preferences();
        prefs.mini_panel_open = open;
        state.set_preferences(prefs);
        state.save_preferences();
    }
    let _ = app.emit(VISIBILITY_EVENT, Visibility { open });
}

/// Store the bounds of the panel in memory. The write is debounced so a drag
/// does not put a file write behind every mouse movement.
pub fn schedule_bounds_save(window: &Window) {
    remember_bounds(window);
    BOUNDS_REVISION.fetch_add(1, Ordering::SeqCst);
    if BOUNDS_SAVING.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = window.app_handle().clone();
    std::thread::spawn(move || {
        loop {
            let seen = BOUNDS_REVISION.load(Ordering::SeqCst);
            std::thread::sleep(Duration::from_millis(400));
            if BOUNDS_REVISION.load(Ordering::SeqCst) == seen {
                break;
            }
        }
        BOUNDS_SAVING.store(false, Ordering::SeqCst);
        app.state::<AppState>().save_preferences();
    });
}

fn remember_bounds(window: &Window) {
    let Ok(scale) = window.scale_factor() else {
        return;
    };
    let (Ok(position), Ok(size)) = (window.outer_position(), window.inner_size()) else {
        return;
    };
    let position = position.to_logical::<f64>(scale);
    let size = size.to_logical::<f64>(scale);
    let state = window.app_handle().state::<AppState>();
    let mut prefs = state.preferences();
    prefs.mini_panel_x = Some(position.x);
    prefs.mini_panel_y = Some(position.y);
    prefs.mini_panel_width = Some(size.width);
    prefs.mini_panel_height = Some(size.height);
    state.set_preferences(prefs);
}

/// The panel already closed itself; the menu should stop saying it is open.
///
/// A panel destroyed on the way out of the application is not a closed panel:
/// the reader left it open, and the next start restores it.
pub fn forgotten(app: &AppHandle) {
    if app.state::<AppState>().shutting_down() {
        return;
    }
    set_open(app, false);
}

/// Open the panel again at startup when the reader left it open.
pub fn restore(app: &AppHandle) {
    if !app.state::<AppState>().preferences().mini_panel_open {
        return;
    }
    if let Err(error) = open(app, true) {
        idm_core::log::write("warn", &error);
    }
}

static BOUNDS_REVISION: AtomicU64 = AtomicU64::new(0);
static BOUNDS_SAVING: AtomicBool = AtomicBool::new(false);

/// Show the panel, focusing it: the reader just asked for it.
#[tauri::command]
pub(crate) async fn show_mini_panel(app: AppHandle) -> Result<(), String> {
    let handle = app.clone();
    app.run_on_main_thread(move || {
        if let Err(error) = open(&handle, false) {
            idm_core::log::write("warn", &error);
        }
    })
    .map_err(|error| error.to_string())
}

/// Close the panel, which is also how the menu unchecks its row.
#[tauri::command]
pub(crate) async fn hide_mini_panel(app: AppHandle) -> Result<(), String> {
    let handle = app.clone();
    app.run_on_main_thread(move || {
        if let Err(error) = close(&handle) {
            idm_core::log::write("warn", &error);
        }
    })
    .map_err(|error| error.to_string())
}

/// Whether the panel is on screen, for the menu's first paint.
#[tauri::command]
pub(crate) fn mini_panel_visible(app: AppHandle) -> bool {
    // The saved state is the answer while the panel's page is still painting:
    // a window built but not yet shown is already open as far as the reader is
    // concerned, and the menu must not blink unchecked behind it.
    app.state::<AppState>().preferences().mini_panel_open
}

/// The panel's page has painted: show it and take the keyboard.
///
/// The height comes with it, so the first thing the reader sees is already the
/// size of what it holds, not the size it was saved at.
#[tauri::command]
pub(crate) fn mini_panel_ready(window: WebviewWindow, height: Option<f64>) -> Result<(), String> {
    if let Some(height) = height {
        fit_height(&window, height)?;
    }
    window.show().map_err(|error| error.to_string())?;
    window.set_focus().map_err(|error| error.to_string())
}

/// The page restored the panel at startup: show it without stealing focus.
#[tauri::command]
pub(crate) fn mini_panel_ready_quiet(
    window: WebviewWindow,
    height: Option<f64>,
) -> Result<(), String> {
    if let Some(height) = height {
        fit_height(&window, height)?;
    }
    window.show().map_err(|error| error.to_string())
}

/// The list changed: take the height the page measured for it.
#[tauri::command]
pub(crate) fn fit_mini_panel(window: WebviewWindow, height: f64) -> Result<(), String> {
    fit_height(&window, height)
}
