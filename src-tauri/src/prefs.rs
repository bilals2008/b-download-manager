//! The desk-side preferences the tray and the close button follow.
//!
//! These choices decide whether the application may disappear from the
//! taskbar, so they cannot live only in the webview: the close button works
//! before a page has loaded, and a hidden window still has to remember what
//! its close button means. The file is small, versionless and written whole;
//! a damaged file falls back to the safe defaults instead of refusing to
//! start.

use std::collections::HashMap;
use std::path::Path;

use serde::{Deserialize, Serialize};

use idm_core::log;

/// The file name under the application's data directory.
pub const FILE_NAME: &str = "desktop.json";

/// The protocols the clipboard is offered for, when the reader has not said
/// otherwise. The same three the reference product starts with.
pub const DEFAULT_URL_PROTOCOLS: &[&str] = &["http", "https", "ftp"];

/// How many protocols the list keeps. `src/lib/tray.ts` holds the same number
/// for the dialog that edits the list.
pub const MAX_URL_PROTOCOLS: usize = 32;

/// Whether the minimize button hides the window into the tray, and what
/// closing it means.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct DesktopPreferences {
    /// Hide the window instead of minimizing it when the minimize button is
    /// pressed. Off by default: a minimized window is still where the user
    /// left it.
    pub minimize_to_tray: bool,
    /// Keep the application running in the tray when the window is closed.
    /// On by default, which is what the tray icon is for.
    pub close_to_tray: bool,
    /// Take the tray icon out of the notification area. The window is then the
    /// only way back, so closing it leaves rather than hides.
    pub tray_hidden: bool,
    /// Let the tray icon change its inks with the appearance of the window.
    /// Off leaves it on the dark drawing, which is what it has always used.
    pub tray_dark_mode: bool,
    /// The protocols a copied address has to start with to be offered as a
    /// download. An empty list offers nothing, so the list is never empty.
    pub url_protocols: Vec<String>,
    /// The last quality chosen for a host, keyed by the host's name. The
    /// quality panel opens on it; the engine never reads it.
    #[serde(default)]
    pub video_quality: HashMap<String, String>,
    /// Whether the reader allowed the browser's cookies to travel with media
    /// requests. Off by default; the panel asks once before the first cookie.
    #[serde(default)]
    pub cookie_consent: bool,
    /// Queue rows waiting, highest priority first. An engine download is its
    /// own id; a video job is negative (`queue::media_row`). Kept so a restart
    /// does not lose the order the reader chose.
    #[serde(default)]
    pub queue_order: Vec<i64>,
    /// How many downloads the queue may start at once. Three by default, the
    /// same limit the scheduler starts with.
    #[serde(default = "default_queue_max_simultaneous")]
    pub queue_max_simultaneous: u32,
    /// Whether the floating mini downloads panel should be open. It is closed
    /// until the reader asks for it from the View menu or Settings.
    #[serde(default)]
    pub mini_panel_open: bool,
    /// Where the panel last sat, in logical pixels. `None` means it has not
    /// been placed yet, so the first open picks a corner.
    #[serde(default)]
    pub mini_panel_x: Option<f64>,
    #[serde(default)]
    pub mini_panel_y: Option<f64>,
    /// The panel's last inner size, in logical pixels. The width is the
    /// reader's; the height is only the size the last list asked for, so the
    /// panel opens at the right place even before the page has measured it.
    #[serde(default)]
    pub mini_panel_width: Option<f64>,
    #[serde(default)]
    pub mini_panel_height: Option<f64>,
    /// What happens when the last active download finishes. `none`, `exit`,
    /// `sleep`, `hibernate`, `shutdown` or `run`.
    pub finish_action: String,
    /// The command line `finish_action = "run"` runs.
    pub finish_command: String,
    /// Whether the phone remote control server listens on the local network.
    pub remote_enabled: bool,
    /// The port the remote server listens on.
    pub remote_port: u16,
    /// The pairing token of the remote server.
    pub remote_token: String,
}

/// The queue's starting limit, for a file written before the choice existed.
fn default_queue_max_simultaneous() -> u32 {
    3
}

impl Default for DesktopPreferences {
    fn default() -> Self {
        Self {
            minimize_to_tray: false,
            close_to_tray: true,
            tray_hidden: false,
            tray_dark_mode: false,
            url_protocols: DEFAULT_URL_PROTOCOLS
                .iter()
                .map(|p| (*p).to_string())
                .collect(),
            video_quality: HashMap::new(),
            cookie_consent: false,
            queue_order: Vec::new(),
            queue_max_simultaneous: default_queue_max_simultaneous(),
            mini_panel_open: false,
            mini_panel_x: None,
            mini_panel_y: None,
            mini_panel_width: None,
            mini_panel_height: None,
            finish_action: "none".to_string(),
            finish_command: String::new(),
            remote_enabled: false,
            remote_port: 27580,
            remote_token: String::new(),
        }
    }
}

/// A protocol as it is stored: lower-case, no `://`, nothing the engine cannot
/// match a prefix against. Junk becomes `None`.
///
/// The shape is a URI scheme (`RFC 3986`), so `mms` and `rtsp` are accepted and
/// `javascript`, `file` and anything with a slash in it stay out of the list
/// unless the reader puts a clean scheme in.
pub fn clean_url_protocol(value: &str) -> Option<String> {
    let entry = value
        .trim()
        .trim_end_matches("://")
        .trim_end_matches(':')
        .to_ascii_lowercase();
    let mut characters = entry.chars();
    let first = characters.next()?;
    if !first.is_ascii_alphabetic() || entry.len() > 16 {
        return None;
    }
    if !characters
        .all(|character| character.is_ascii_alphanumeric() || matches!(character, '+' | '-' | '.'))
    {
        return None;
    }
    Some(entry)
}

/// The protocols as stored, from whatever the options window sent: cleaned,
/// without repeats, and never empty.
pub fn clean_url_protocols(values: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for value in values {
        let Some(entry) = clean_url_protocol(value) else {
            continue;
        };
        if !out.contains(&entry) {
            out.push(entry);
        }
        if out.len() >= MAX_URL_PROTOCOLS {
            break;
        }
    }
    if out.is_empty() {
        return DEFAULT_URL_PROTOCOLS
            .iter()
            .map(|p| (*p).to_string())
            .collect();
    }
    out
}

/// Read the preferences, or the defaults when there is no usable file.
///
/// A missing file is normal on a first run. Broken JSON and a failed read are
/// both logged and treated the same way: the defaults keep the application
/// usable and the next save repairs the file.
pub fn load(path: &Path) -> DesktopPreferences {
    match std::fs::read(path) {
        Ok(bytes) => match serde_json::from_slice::<DesktopPreferences>(&bytes) {
            Ok(prefs) => prefs,
            Err(error) => {
                log::write(
                    "warn",
                    &format!("the desktop preferences could not be read: {error}"),
                );
                DesktopPreferences::default()
            }
        },
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => DesktopPreferences::default(),
        Err(error) => {
            log::write(
                "warn",
                &format!("the desktop preferences could not be opened: {error}"),
            );
            DesktopPreferences::default()
        }
    }
}

/// Write the preferences whole.
///
/// The temporary file is written beside the real one and renamed over it, so
/// a crash in the middle of a save leaves either the old file or the new one,
/// never half of each. The rename replaces the destination on Windows and on
/// Unix; the fallback is for a file system that refuses an overwrite.
pub fn save(path: &Path, prefs: &DesktopPreferences) -> Result<(), String> {
    if let Some(dir) = path.parent().filter(|dir| !dir.as_os_str().is_empty()) {
        std::fs::create_dir_all(dir)
            .map_err(|error| format!("the preferences folder could not be made: {error}"))?;
    }

    let json = serde_json::to_vec_pretty(prefs)
        .map_err(|error| format!("the preferences could not be written: {error}"))?;
    let temporary = path.with_extension("json.new");
    std::fs::write(&temporary, &json)
        .map_err(|error| format!("the preferences could not be written: {error}"))?;

    if std::fs::rename(&temporary, path).is_ok() {
        return Ok(());
    }

    let result = std::fs::write(path, &json)
        .map_err(|error| format!("the preferences could not be written: {error}"));
    let _ = std::fs::remove_file(&temporary);
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "b-download-manager-prefs-{tag}-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("temp dir");
        dir
    }

    #[test]
    fn the_defaults_keep_the_close_button_in_the_tray() {
        let prefs = DesktopPreferences::default();
        assert!(prefs.close_to_tray);
        assert!(
            !prefs.minimize_to_tray,
            "minimizing is the window's own job unless the user asks otherwise"
        );
        assert!(
            !prefs.tray_hidden,
            "the icon is there until the reader takes it away"
        );
        assert_eq!(prefs.url_protocols, ["http", "https", "ftp"]);
    }

    #[test]
    fn preferences_survive_a_save_and_a_load() {
        let dir = temp_dir("round-trip");
        let path = dir.join(FILE_NAME);
        let prefs = DesktopPreferences {
            minimize_to_tray: true,
            close_to_tray: false,
            tray_hidden: true,
            tray_dark_mode: true,
            url_protocols: vec!["https".to_string(), "rtsp".to_string()],
            video_quality: HashMap::from([("example.org".to_string(), "1080p".to_string())]),
            cookie_consent: true,
            queue_order: vec![7, 3, 1],
            queue_max_simultaneous: 2,
            mini_panel_open: true,
            mini_panel_x: Some(1180.0),
            mini_panel_y: Some(420.5),
            mini_panel_width: Some(360.0),
            mini_panel_height: Some(320.0),
            finish_action: "run".to_string(),
            finish_command: "echo done".to_string(),
            remote_enabled: true,
            remote_port: 27600,
            remote_token: "test-token".to_string(),
        };

        save(&path, &prefs).expect("a saved file");
        assert_eq!(load(&path), prefs);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_protocol_list_keeps_what_is_a_scheme_and_drops_the_rest() {
        let given = [
            "HTTPS".to_string(),
            " rtsp ".to_string(),
            "mms://".to_string(),
            "javascript".to_string(),
            "file:///C:/x".to_string(),
            "".to_string(),
            "a".repeat(40),
        ];
        assert_eq!(
            clean_url_protocols(&given),
            ["https", "rtsp", "mms", "javascript"]
        );
    }

    #[test]
    fn an_empty_protocol_list_falls_back_to_the_three_it_started_with() {
        assert_eq!(
            clean_url_protocols(&["not a url".to_string()]),
            DEFAULT_URL_PROTOCOLS
                .iter()
                .map(|protocol| protocol.to_string())
                .collect::<Vec<_>>()
        );
    }

    #[test]
    fn a_quality_choice_survives_a_save_and_a_load() {
        let dir = temp_dir("quality");
        let path = dir.join(FILE_NAME);
        let mut prefs = DesktopPreferences::default();
        prefs
            .video_quality
            .insert("example.org".to_string(), "720p".to_string());
        save(&path, &prefs).expect("a saved file");
        assert_eq!(
            load(&path)
                .video_quality
                .get("example.org")
                .map(String::as_str),
            Some("720p")
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_missing_file_is_the_default() {
        let dir = temp_dir("missing");
        assert_eq!(load(&dir.join(FILE_NAME)), DesktopPreferences::default());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_damaged_file_falls_back_instead_of_failing() {
        let dir = temp_dir("damaged");
        let path = dir.join(FILE_NAME);
        std::fs::write(&path, b"{ this is not json").expect("a damaged file");
        assert_eq!(load(&path), DesktopPreferences::default());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_partial_file_keeps_the_default_for_the_missing_choice() {
        let dir = temp_dir("partial");
        let path = dir.join(FILE_NAME);
        std::fs::write(&path, br#"{"minimizeToTray":true}"#).expect("a partial file");
        assert_eq!(
            load(&path),
            DesktopPreferences {
                minimize_to_tray: true,
                ..DesktopPreferences::default()
            },
            "the missing choices keep the defaults, the tray ones included"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_protocol_list_from_an_earlier_file_is_kept_as_written() {
        let dir = temp_dir("protocols");
        let path = dir.join(FILE_NAME);
        std::fs::write(&path, br#"{"urlProtocols":["https","mms"]}"#).expect("a written file");
        assert_eq!(
            load(&path).url_protocols,
            ["https".to_string(), "mms".to_string()]
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn an_unknown_field_is_ignored() {
        let dir = temp_dir("unknown");
        let path = dir.join(FILE_NAME);
        std::fs::write(
            &path,
            br#"{"closeToTray":false,"minimizeToTray":false,"theme":"dark"}"#,
        )
        .expect("a file from a later version");
        assert_eq!(
            load(&path),
            DesktopPreferences {
                minimize_to_tray: false,
                close_to_tray: false,
                ..DesktopPreferences::default()
            }
        );
        let _ = std::fs::remove_dir_all(&dir);
    }
}
