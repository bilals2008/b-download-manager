//! Backup and portability: settings and feeds in one file, and download links
//! as a plain text list.

use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

use crate::actions::{self, StartOptions};
use crate::conflict::Choice;
use crate::prefs::DesktopPreferences;
use crate::rss::{self, Feed, FeedStore};
use crate::settings_store::EngineSettings;
use crate::state::AppState;

/// The largest text file the window may read, in bytes.
const MAX_TEXT_BYTES: u64 = 10 * 1024 * 1024;

/// One backup file: engine settings, desk preferences and RSS feeds.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct BackupFile {
    pub version: u32,
    pub exported_at: u64,
    pub engine: EngineSettings,
    pub desktop: DesktopPreferences,
    pub feeds: Vec<Feed>,
}

impl Default for BackupFile {
    fn default() -> Self {
        Self {
            version: 1,
            exported_at: 0,
            engine: EngineSettings::default(),
            desktop: DesktopPreferences::default(),
            feeds: Vec::new(),
        }
    }
}

/// What an import applied.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupReport {
    pub feeds: usize,
    pub smart_rules: usize,
    pub categories: usize,
}

/// What importing a text list of links added.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkImportReport {
    pub added: usize,
    pub skipped: usize,
}

/// The folder a new link lands in when the reader did not pick one.
pub(crate) fn default_folder(app: &AppHandle, state: &AppState) -> PathBuf {
    state
        .browser_folder()
        .or_else(|| app.path().download_dir().ok())
        .unwrap_or_else(|| PathBuf::from("."))
}

/// Whether the engine can fetch this address directly.
pub(crate) fn is_fetchable_url(url: &str) -> bool {
    let url = url.trim();
    (url.starts_with("http://") || url.starts_with("https://") || url.starts_with("ftp://"))
        && url.len() > 8
        && !url.chars().any(char::is_whitespace)
}

/// A safe file name from a link, with the feed item's title as the fallback.
pub(crate) fn url_file_name(url: &str, title: &str) -> String {
    let from_url = reqwest::Url::parse(url)
        .ok()
        .and_then(|parsed| {
            parsed
                .path_segments()
                .and_then(|mut parts| parts.next_back().map(|part| part.to_string()))
        })
        .map(|part| percent_decode(&part))
        .map(|part| clean_file_name(&part))
        .unwrap_or_default();
    if !from_url.is_empty() {
        return from_url;
    }
    let from_title = clean_file_name(title);
    if !from_title.is_empty() {
        return from_title;
    }
    "download.bin".to_string()
}

/// Replace the characters Windows refuses in a file name and trim the ends.
pub(crate) fn clean_file_name(value: &str) -> String {
    let cleaned: String = value
        .chars()
        .filter(|c| {
            !c.is_control() && !matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*')
        })
        .take(140)
        .collect();
    let trimmed = cleaned.trim().trim_end_matches([' ', '.']);
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        String::new()
    } else {
        trimmed.to_string()
    }
}

/// Decode `%20` and friends in a URL path segment.
fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            if let (Some(high), Some(low)) = (hex(bytes[index + 1]), hex(bytes[index + 2])) {
                out.push(high * 16 + low);
                index += 3;
                continue;
            }
        }
        out.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn hex(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

fn now_seconds() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs())
        .unwrap_or(0)
}

/// A backup never carries the remote pairing token or turns the remote page
/// back on. The token is a secret; a shared backup must not leak it.
fn desktop_for_backup(prefs: &DesktopPreferences) -> DesktopPreferences {
    let mut desktop = prefs.clone();
    desktop.remote_enabled = false;
    desktop.remote_token.clear();
    desktop
}

/// A restore keeps the current remote pairing token and leaves the remote page
/// off until the reader turns it on again.
fn desktop_for_restore(
    mut desktop: DesktopPreferences,
    current: &DesktopPreferences,
) -> DesktopPreferences {
    desktop.remote_enabled = false;
    desktop.remote_token = current.remote_token.clone();
    desktop
}

/// Build the backup file the window saves to disk.
#[tauri::command]
pub(crate) fn backup_export(app: AppHandle, state: State<'_, AppState>) -> Result<String, String> {
    let desktop = desktop_for_backup(&state.preferences());
    let backup = BackupFile {
        version: 1,
        exported_at: now_seconds(),
        engine: state.engine_settings(),
        desktop,
        feeds: rss::load_store(&app).feeds,
    };
    serde_json::to_string_pretty(&backup)
        .map_err(|error| format!("the backup could not be written: {error}"))
}

/// Apply a backup file: engine settings, desk preferences and RSS feeds.
#[tauri::command]
pub(crate) fn backup_import(
    app: AppHandle,
    state: State<'_, AppState>,
    data: String,
) -> Result<BackupReport, String> {
    let backup: BackupFile = serde_json::from_str(&data)
        .map_err(|error| format!("this is not a B Download Manager backup file: {error}"))?;
    if backup.version > 1 {
        return Err("this backup was written by a newer version of the app.".to_string());
    }
    let feeds = backup.feeds.len();
    let rules = backup.engine.smart_rules.len();
    let categories = backup.engine.categories.len();
    let engine = backup.engine;
    let desktop = desktop_for_restore(backup.desktop, &state.preferences());
    rss::save_store(
        &app,
        &FeedStore {
            feeds: backup.feeds,
        },
    )?;
    state.set_preferences(desktop);
    state.save_preferences();
    state.modify_settings(|settings| *settings = engine);
    // The remote server follows the restored switch at once; a port that is
    // busy is logged, not a reason to refuse the settings.
    if let Err(error) = crate::remote::apply(app) {
        idm_core::log::write("warn", &format!("the remote server did not start: {error}"));
    }
    Ok(BackupReport {
        feeds,
        smart_rules: rules,
        categories,
    })
}

/// All download addresses, one per line, for the Tasks export.
#[tauri::command]
pub(crate) fn links_export(state: State<'_, AppState>) -> String {
    let mut lines: Vec<String> = Vec::new();
    for download in state.list() {
        let url = download.current_url();
        if !url.trim().is_empty() && !lines.contains(&url) {
            lines.push(url);
        }
    }
    lines.join("\n")
}

/// Add every new link from a text file to the queue.
#[tauri::command]
pub(crate) fn links_import(
    app: AppHandle,
    state: State<'_, AppState>,
    text: String,
) -> LinkImportReport {
    let folder = default_folder(&app, &state);
    let existing: Vec<String> = state.list().iter().map(|d| d.current_url()).collect();
    let mut seen: Vec<String> = Vec::new();
    let mut added = 0usize;
    let mut skipped = 0usize;
    for line in text.lines() {
        let url = line.trim();
        if url.is_empty() || url.starts_with('#') {
            continue;
        }
        if !is_fetchable_url(url)
            || existing.iter().any(|known| known == url)
            || seen.iter().any(|known| known == url)
        {
            skipped += 1;
            continue;
        }
        seen.push(url.to_string());
        let dest = folder.join(url_file_name(url, ""));
        let outcome = actions::start(
            &app,
            &state,
            url.to_string(),
            dest,
            StartOptions {
                queue: true,
                use_category_folder: true,
                conflict: Choice::Rename,
                ..Default::default()
            },
        );
        if outcome.is_ok() {
            added += 1;
        } else {
            skipped += 1;
        }
    }
    LinkImportReport { added, skipped }
}

/// Write a text file the system picker chose.
#[tauri::command]
pub(crate) fn write_text_file(path: String, text: String) -> Result<(), String> {
    let path = Path::new(path.trim());
    if path.as_os_str().is_empty() {
        return Err("no file was chosen.".to_string());
    }
    if let Some(parent) = path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
    {
        std::fs::create_dir_all(parent)
            .map_err(|error| format!("the folder could not be created: {error}"))?;
    }
    std::fs::write(path, text).map_err(|error| format!("the file could not be written: {error}"))
}

/// Read a text file the system picker chose.
#[tauri::command]
pub(crate) fn read_text_file(path: String) -> Result<String, String> {
    let path = Path::new(path.trim());
    if path.as_os_str().is_empty() {
        return Err("no file was chosen.".to_string());
    }
    let metadata =
        std::fs::metadata(path).map_err(|error| format!("the file could not be read: {error}"))?;
    if metadata.len() > MAX_TEXT_BYTES {
        return Err("the file is too large to read here.".to_string());
    }
    std::fs::read_to_string(path).map_err(|error| format!("the file could not be read: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_link_gives_a_safe_file_name() {
        assert_eq!(
            url_file_name("https://example.org/files/My%20Film.mp4?token=1", ""),
            "My Film.mp4"
        );
        assert_eq!(
            url_file_name("https://example.org/", "Episode: One"),
            "Episode One"
        );
        assert_eq!(url_file_name("https://example.org/", ""), "download.bin");
    }

    #[test]
    fn a_backup_never_carries_the_remote_token() {
        let prefs = DesktopPreferences {
            remote_enabled: true,
            remote_token: "a".repeat(64),
            remote_port: 27600,
            ..DesktopPreferences::default()
        };
        let exported = desktop_for_backup(&prefs);
        assert!(!exported.remote_enabled);
        assert!(exported.remote_token.is_empty());
        assert_eq!(exported.remote_port, 27600);

        let current = DesktopPreferences {
            remote_token: "b".repeat(64),
            ..DesktopPreferences::default()
        };
        let mut incoming = exported;
        incoming.remote_enabled = true;
        incoming.remote_token = "c".repeat(64);
        let restored = desktop_for_restore(incoming, &current);
        assert!(!restored.remote_enabled);
        assert_eq!(restored.remote_token, current.remote_token);
    }

    #[test]
    fn only_web_and_ftp_links_are_imported() {
        assert!(is_fetchable_url("https://example.org/file.zip"));
        assert!(is_fetchable_url("ftp://example.org/file.zip"));
        assert!(!is_fetchable_url("magnet:?xt=urn:btih:abc"));
        assert!(!is_fetchable_url("not a link"));
    }
}
