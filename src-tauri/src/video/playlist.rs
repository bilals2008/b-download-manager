//! A site's list of videos, picked one by one like a gallery of pictures.
//!
//! `yt-dlp` is asked for the flat list only: each entry's own page, title and
//! length, with no video resolved yet. The helper's answer is bounded, so a
//! channel with thousands of videos cannot fill the dialog or the memory.
//! Starting the chosen entries reuses the same media jobs and downloads the
//! ordinary single-video path uses.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use idm_core::media::Format;
use idm_core::media::MediaKind;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use tokio::sync::Semaphore;

use super::capture::DownloadRequest;
use super::{MediaJobView, MediaState};
use crate::bridge::dest;
use crate::state::AppState;

/// The most entries the dialog offers.
pub const MAX_ENTRIES: usize = 500;
/// One more entry tells us the list was cut short.
const ASK_ENTRIES: usize = MAX_ENTRIES + 1;
const TIMEOUT: Duration = Duration::from_secs(90);

/// One video of a list.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistEntry {
    pub index: usize,
    pub url: String,
    pub title: String,
    /// Seconds, when the site says.
    pub duration: Option<f64>,
    /// Private or deleted videos stay listed but cannot be chosen.
    pub unavailable: bool,
}

/// What one playlist holds.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistList {
    pub title: String,
    pub entries: Vec<PlaylistEntry>,
    pub total: Option<u64>,
    pub truncated: bool,
}

/// How many of the chosen videos were accepted for queueing.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistReport {
    pub queued: usize,
}

#[derive(Debug, Deserialize)]
struct RawEntry {
    id: Option<String>,
    url: Option<String>,
    webpage_url: Option<String>,
    title: Option<String>,
    duration: Option<f64>,
    playlist_count: Option<u64>,
    playlist_title: Option<String>,
    availability: Option<String>,
}

/// The titles sites give videos they will not play.
const GONE: [&str; 3] = ["[Private video]", "[Deleted video]", "[Unavailable video]"];

/// One line of `--flat-playlist -j`, and what it says about the whole list.
fn parse_line(line: &str, index: usize) -> Option<(PlaylistEntry, Option<u64>, Option<String>)> {
    let raw: RawEntry = serde_json::from_str(line).ok()?;
    let url = raw
        .webpage_url
        .or(raw.url)
        .filter(|url| url.starts_with("http://") || url.starts_with("https://"))?;
    let title = raw
        .title
        .map(|title| title.trim().to_string())
        .filter(|title| !title.is_empty())
        .or(raw.id)
        .unwrap_or_else(|| url.clone());
    let unavailable = GONE.contains(&title.as_str())
        || matches!(
            raw.availability.as_deref(),
            Some("private" | "premium_only" | "subscriber_only" | "needs_auth")
        );
    Some((
        PlaylistEntry {
            index,
            url,
            title,
            duration: raw.duration.filter(|d| d.is_finite() && *d >= 0.0),
            unavailable,
        },
        raw.playlist_count,
        raw.playlist_title,
    ))
}

/// Ask the helper for the flat list of a playlist page.
#[tauri::command]
pub async fn playlist_list(app: AppHandle, url: String) -> Result<PlaylistList, String> {
    let url = url.trim();
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("the address must start with http:// or https://".to_string());
    }
    let helper = super::tools::ytdlp(&app).ok_or_else(|| {
        "the video helper is not installed, so the list cannot be read".to_string()
    })?;
    let mut command = tokio::process::Command::new(helper);
    command
        .arg("--flat-playlist")
        .arg("-j")
        .arg("--playlist-end")
        .arg(ASK_ENTRIES.to_string())
        .arg("--no-warnings")
        .arg("--ignore-config")
        .arg("--no-progress");
    if let Some(proxy) = super::tools::proxy(&app) {
        command.arg("--proxy").arg(proxy);
    }
    command
        .arg(url)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    // A console window must not flash over the app while the list is read.
    #[cfg(windows)]
    command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW

    let output = tokio::time::timeout(TIMEOUT, command.output())
        .await
        .map_err(|_| "the video helper took too long to list the videos".to_string())?
        .map_err(|error| format!("the video helper could not be started: {error}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let reason = stderr
            .lines()
            .map(str::trim)
            .find(|line| !line.is_empty())
            .unwrap_or("the playlist could not be listed");
        return Err(reason.to_string());
    }

    let mut entries: Vec<PlaylistEntry> = Vec::new();
    let mut title = String::new();
    let mut total = None;
    let stdout = String::from_utf8_lossy(&output.stdout);
    for line in stdout.lines() {
        let Some((entry, count, list_title)) = parse_line(line, entries.len() + 1) else {
            continue;
        };
        if title.is_empty() {
            title = list_title.unwrap_or_default();
        }
        if total.is_none() {
            total = count;
        }
        if entries.len() == MAX_ENTRIES {
            break;
        }
        entries.push(entry);
    }
    // A longer list was cut at the cap: say so rather than looking complete.
    let truncated = total.is_some_and(|count| count as usize > entries.len())
        || entries.len() == MAX_ENTRIES && total.is_none();
    Ok(PlaylistList {
        title,
        entries,
        total,
        truncated,
    })
}

/// Pick the best picture of one entry, no taller than the chosen quality.
fn pick(view: &MediaJobView, max_height: Option<u32>) -> Option<(String, Option<String>)> {
    let formats: HashMap<&str, &Format> = view
        .formats
        .iter()
        .map(|format| (format.id.as_str(), format))
        .collect();
    let mut best: Option<(u32, String, Option<String>)> = None;
    for pair in &view.pairs {
        let Some(format) = formats.get(pair.video.as_str()) else {
            continue;
        };
        consider(&mut best, format, pair.audio.clone(), max_height);
    }
    // A manifest with no pair list still has pictures worth taking.
    if best.is_none() {
        for format in &view.formats {
            consider(&mut best, format, None, max_height);
        }
    }
    best.map(|(_, video, audio)| (video, audio))
}

fn consider(
    best: &mut Option<(u32, String, Option<String>)>,
    format: &Format,
    audio: Option<String>,
    max_height: Option<u32>,
) {
    if !matches!(format.kind, MediaKind::Video | MediaKind::Muxed) {
        return;
    }
    let height = format.height.unwrap_or(0);
    if max_height.is_some_and(|cap| height > cap) {
        return;
    }
    if best.as_ref().map_or(true, |(top, _, _)| height > *top) {
        *best = Some((height, format.id.clone(), audio));
    }
}

/// Start the chosen videos. Every one becomes a row in the list before any
/// manifest is read, so a long list fills at once instead of arriving one
/// video at a time. Resolving and starting is then bounded to three at a time.
#[tauri::command]
pub fn playlist_queue(
    app: AppHandle,
    urls: Vec<String>,
    folder: String,
    max_height: Option<u32>,
) -> Result<PlaylistReport, String> {
    if urls.is_empty() {
        return Err("no video was chosen".to_string());
    }
    let base = if folder.trim().is_empty() {
        app.path()
            .download_dir()
            .map_err(|error| format!("the save folder could not be found: {error}"))?
    } else {
        PathBuf::from(folder.trim())
    };
    // The list's own folder does not exist yet. The video start below refuses
    // a folder it cannot see, so make it before anything is queued.
    std::fs::create_dir_all(&base)
        .map_err(|error| format!("the folder could not be made: {error}"))?;
    let queued = urls.len();
    tauri::async_runtime::spawn(async move {
        // `page_media_open` inserts its job at once and resolves it in the
        // background. Calling it for each address first is what makes the
        // whole list appear together; the wait below is deliberately later.
        let mut ids = Vec::with_capacity(urls.len());
        for url in urls {
            if let Ok(id) =
                super::capture::page::page_media_open(app.clone(), url, None, None, Some(true))
                    .await
            {
                ids.push(id);
            }
        }

        let limit = Arc::new(Semaphore::new(3));
        for id in ids {
            let app = app.clone();
            let limit = limit.clone();
            let folder = base.clone();
            tauri::async_runtime::spawn(async move {
                let Ok(permit) = limit.acquire().await else {
                    return;
                };
                let state = app.state::<AppState>();
                if start_one(&app, &state, id, &folder, max_height)
                    .await
                    .is_ok()
                {
                    // Keep the slot until this file is on its way, so three
                    // downloads at a time is still the ceiling.
                    while state.media_job(id).is_some_and(|job| job.downloading) {
                        tokio::time::sleep(Duration::from_millis(500)).await;
                    }
                }
                drop(permit);
            });
        }
    });
    Ok(PlaylistReport { queued })
}

/// Wait for one job's manifest, then start it into the list's folder.
async fn start_one(
    app: &AppHandle,
    state: &AppState,
    id: u64,
    folder: &Path,
    max_height: Option<u32>,
) -> Result<(), String> {
    let deadline = tokio::time::Instant::now() + TIMEOUT;
    loop {
        let job = state
            .media_job(id)
            .ok_or_else(|| "the video job is gone".to_string())?;
        if job.state == MediaState::Ready {
            break;
        }
        if job.state == MediaState::Failed {
            return Err(job
                .error
                .clone()
                .unwrap_or_else(|| "the video could not be read".to_string()));
        }
        if tokio::time::Instant::now() >= deadline {
            return Err("the video took too long to read".to_string());
        }
        tokio::time::sleep(Duration::from_millis(350)).await;
    }
    let job = state
        .media_job(id)
        .ok_or_else(|| "the video job is gone".to_string())?;
    let view = job.view();
    let (video, audio) = pick(&view, max_height)
        .ok_or_else(|| "this video offers no downloadable quality".to_string())?;
    let name = dest::sanitize(&view.title)
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| "video".to_string());
    super::download::start(
        app,
        &job,
        &DownloadRequest {
            video,
            audio,
            name: name.clone(),
            dest: folder.to_string_lossy().to_string(),
            subtitle: None,
            subtitle_file: None,
            audio_format: None,
        },
        Some(folder.to_path_buf()),
        name,
        false,
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use idm_core::media::Pair;

    fn view(formats: Vec<Format>, pairs: Vec<Pair>) -> MediaJobView {
        MediaJobView {
            job: 1,
            state: MediaState::Ready,
            error: None,
            notice: None,
            page_url: String::new(),
            title: String::new(),
            duration: None,
            formats,
            pairs,
            subtitles: Vec::new(),
            preferred: None,
            cookies_offered: false,
            cookie_consent: false,
            downloading: false,
            done: false,
            dest: None,
            stage: None,
            downloaded: 0,
            total: 0,
            segments_done: 0,
            segments_total: 0,
            fraction: 0.0,
            can_resume: false,
            resume_video: None,
            resume_audio: None,
        }
    }

    #[test]
    fn a_flat_line_names_one_video_and_the_list() {
        let line = r#"{"webpage_url":"https://youtube.com/watch?v=abc","title":"A course","duration":734,"playlist_count":2,"playlist_title":"Downloads, a course"}"#;
        let (entry, count, title) = parse_line(line, 4).unwrap();
        assert_eq!(entry.index, 4);
        assert_eq!(entry.title, "A course");
        assert_eq!(entry.duration, Some(734.0));
        assert!(!entry.unavailable);
        assert_eq!(count, Some(2));
        assert_eq!(title.as_deref(), Some("Downloads, a course"));
    }

    #[test]
    fn a_video_that_cannot_be_played_is_marked() {
        let line = r#"{"url":"https://youtube.com/watch?v=x","title":"[Private video]","availability":"private"}"#;
        let (entry, _, _) = parse_line(line, 1).unwrap();
        assert!(entry.unavailable);
        assert!(parse_line("not json", 2).is_none());
        assert!(parse_line(r#"{"url":"/relative"}"#, 3).is_none());
    }

    #[test]
    fn the_closest_quality_at_or_below_the_ceiling_is_chosen() {
        let mut low = Format::new("360", MediaKind::Video, "mp4");
        low.height = Some(360);
        let mut high = Format::new("1080", MediaKind::Video, "mp4");
        high.height = Some(1080);
        let sound = Format::new("140", MediaKind::Audio, "m4a");
        let pairs = vec![
            Pair {
                video: "360".into(),
                audio: Some("140".into()),
                label: "360p".into(),
            },
            Pair {
                video: "1080".into(),
                audio: Some("140".into()),
                label: "1080p".into(),
            },
        ];
        let job = view(vec![low, high, sound], pairs);
        assert_eq!(
            pick(&job, Some(720)),
            Some(("360".to_string(), Some("140".to_string())))
        );
        assert_eq!(
            pick(&job, Some(1080)),
            Some(("1080".to_string(), Some("140".to_string())))
        );
    }
}
