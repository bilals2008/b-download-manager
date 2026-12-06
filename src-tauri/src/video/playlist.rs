//! A site's list of videos, picked one by one like a gallery of pictures.
//!
//! `yt-dlp` is asked for the flat list only: each entry's own page, title and
//! length, with no video resolved yet. The helper's answer is bounded, so a
//! channel with thousands of videos cannot fill the dialog or the memory.
//!
//! The chosen entries become ordinary video jobs, one per video, registered
//! before any page is read and put in the download queue at once. Nothing is
//! started from this module directly: the queue starts each row in its turn,
//! which is what keeps the list, the queue panel and the Scheduler in step.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use idm_core::media::Format;
use idm_core::media::MediaKind;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncBufReadExt, AsyncReadExt};

use super::capture::DownloadRequest;
use super::{MediaJob, MediaJobView, MediaState, PlannedDownload};
use crate::bridge::dest;
use crate::state::AppState;

/// The most entries the dialog offers.
pub const MAX_ENTRIES: usize = 500;
/// One more entry tells us the list was cut short.
const ASK_ENTRIES: usize = MAX_ENTRIES + 1;
const TIMEOUT: Duration = Duration::from_secs(90);

/// The event a growing list is announced on.
///
/// A channel of a thousand videos prints its first entries after the first
/// page, so the dialog fills as the helper prints instead of showing an empty
/// panel until the last video of the list has been read.
pub const PROGRESS_EVENT: &str = "playlist://progress";

/// How long a list read is answered from memory.
const CACHE_FOR: Duration = Duration::from_secs(300);

/// A list read a moment ago.
struct Cached {
    url: String,
    at: Instant,
    list: PlaylistList,
}

/// The last list, so closing the dialog and opening it again on the same
/// address shows the list at once instead of reading it a second time.
static CACHE: Mutex<Option<Cached>> = Mutex::new(None);

/// The list that was read for this address a moment ago, when it is fresh.
fn cached(url: &str) -> Option<PlaylistList> {
    let cache = CACHE.lock().ok()?;
    let entry = cache.as_ref()?;
    (entry.url == url && entry.at.elapsed() < CACHE_FOR).then(|| entry.list.clone())
}

fn remember(url: &str, list: &PlaylistList) {
    if let Ok(mut cache) = CACHE.lock() {
        *cache = Some(Cached {
            url: url.to_string(),
            at: Instant::now(),
            list: list.clone(),
        });
    }
}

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

/// What the dialog is told while a list is still being read.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistProgress {
    /// The address the list was asked for, so a second dialog does not mix
    /// its entries into this one.
    pub url: String,
    pub title: String,
    pub entries: Vec<PlaylistEntry>,
    pub total: Option<u64>,
    pub truncated: bool,
    /// The helper has printed its last entry, or stopped answering.
    pub done: bool,
}

/// One chosen video, as the dialog holds it.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChosenVideo {
    pub url: String,
    /// The title the list showed, so the row has a name before its page is
    /// read.
    #[serde(default)]
    pub title: String,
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
///
/// The list is read as the helper prints it, not after it has finished: the
/// first videos of a long channel are in the dialog within a second, and each
/// one arrives on [`PROGRESS_EVENT`] as it is parsed. A list that times out
/// or ends halfway is answered with the videos it did print, because half a
/// list is what the reader clicked for and a refusal is not.
#[tauri::command]
pub async fn playlist_list(app: AppHandle, url: String) -> Result<PlaylistList, String> {
    let url = url.trim().to_string();
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("the address must start with http:// or https://".to_string());
    }
    if let Some(list) = cached(&url) {
        return Ok(list);
    }
    let helper = super::tools::ytdlp(&app).ok_or_else(|| {
        "the video helper is not installed, so the list cannot be read".to_string()
    })?;
    let mut command = tokio::process::Command::new(helper);
    command
        .arg("--flat-playlist")
        // Entries are handled as they are received, so the first page of a
        // long channel is printed without waiting for its last one.
        .arg("--lazy-playlist")
        .arg("-j")
        .arg("--playlist-end")
        .arg(ASK_ENTRIES.to_string())
        .arg("--no-warnings")
        .arg("--ignore-config")
        .arg("--no-progress")
        // The helper's defaults are ten retries of twenty seconds each: one
        // link that will not answer would hold the dialog for minutes, which
        // is what a list that "never loads" really is.
        .arg("--socket-timeout")
        .arg("10")
        .arg("--retries")
        .arg("2");
    if let Some(proxy) = super::tools::proxy(&app) {
        command.arg("--proxy").arg(proxy);
    }
    command
        .arg(&url)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    // A console window must not flash over the app while the list is read.
    #[cfg(windows)]
    command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW

    let mut child = command
        .spawn()
        .map_err(|error| format!("the video helper could not be started: {error}"))?;
    let Some(stdout) = child.stdout.take() else {
        return Err("the video helper gave no list".to_string());
    };
    // The helper's complaints are read on a task of their own: a pipe that is
    // full stops the helper, and a helper that is stopped mid-list is the list
    // with no reason beside it.
    let mut stderr = child.stderr.take();
    let complaints = tauri::async_runtime::spawn(async move {
        let mut text = String::new();
        if let Some(stderr) = stderr.as_mut() {
            let _ = stderr.read_to_string(&mut text).await;
        }
        text
    });

    let deadline = tokio::time::Instant::now() + TIMEOUT;
    let mut entries: Vec<PlaylistEntry> = Vec::new();
    let mut title = String::new();
    let mut total = None;
    let mut timed_out = false;
    let mut lines = tokio::io::BufReader::new(stdout).lines();
    loop {
        let left = deadline.saturating_duration_since(tokio::time::Instant::now());
        if left.is_zero() {
            timed_out = true;
            break;
        }
        match tokio::time::timeout(left, lines.next_line()).await {
            // The helper has printed its last entry.
            Ok(Ok(None)) => break,
            // Its output could not be read: the end status and its words
            // explain why below.
            Ok(Err(_)) => break,
            Ok(Ok(Some(line))) => {
                let Some((entry, count, list_title)) = parse_line(&line, entries.len() + 1) else {
                    continue;
                };
                if title.is_empty() {
                    title = list_title.unwrap_or_default();
                }
                if total.is_none() {
                    total = count;
                }
                if entries.len() < MAX_ENTRIES {
                    entries.push(entry);
                }
                let _ = app.emit(
                    PROGRESS_EVENT,
                    PlaylistProgress {
                        url: url.clone(),
                        title: title.clone(),
                        entries: entries.clone(),
                        total,
                        truncated: false,
                        done: false,
                    },
                );
            }
            Err(_) => {
                timed_out = true;
                break;
            }
        }
    }

    // A helper that ran past the deadline is stopped here; a list it had
    // already printed is still the list the reader asked for.
    if timed_out {
        let _ = child.kill().await;
    }
    let _ = tokio::time::timeout(Duration::from_secs(5), child.wait()).await;
    let complaints = complaints.await.unwrap_or_default();

    if entries.is_empty() {
        let reason = complaints
            .lines()
            .map(str::trim)
            .find(|line| !line.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| {
                if timed_out {
                    "the video helper took too long to list the videos".to_string()
                } else {
                    "the playlist could not be listed".to_string()
                }
            });
        return Err(reason);
    }

    // A longer list was cut at the cap, or at the deadline: say so rather
    // than looking complete.
    let truncated = timed_out
        || total.is_some_and(|count| count as usize > entries.len())
        || entries.len() >= MAX_ENTRIES;
    let list = PlaylistList {
        title,
        entries,
        total,
        truncated,
    };
    remember(&url, &list);
    let _ = app.emit(
        PROGRESS_EVENT,
        PlaylistProgress {
            url,
            title: list.title.clone(),
            entries: list.entries.clone(),
            total: list.total,
            truncated,
            done: true,
        },
    );
    Ok(list)
}

/// Register the chosen videos and put every one of them in the queue.
///
/// The rows exist before this answers: each chosen video is a job with a
/// planned folder, name and quality, and a row in the queue order. Nothing
/// waits for a page to be read here, so a list of twenty appears in the
/// download list and in the queue panel as one selection instead of arriving
/// one video at a time. The queue then starts them up to its own limit.
#[tauri::command]
pub async fn playlist_queue(
    app: AppHandle,
    videos: Vec<ChosenVideo>,
    folder: String,
    max_height: Option<u32>,
    start: bool,
) -> Result<PlaylistReport, String> {
    if videos.is_empty() {
        return Err("no video was chosen".to_string());
    }
    let base = if folder.trim().is_empty() {
        app.path()
            .download_dir()
            .map_err(|error| format!("the save folder could not be found: {error}"))?
    } else {
        PathBuf::from(folder.trim())
    };
    // The list's own folder does not exist yet. The video start refuses a
    // folder it cannot see, so make it before anything is queued.
    std::fs::create_dir_all(&base)
        .map_err(|error| format!("the folder could not be made: {error}"))?;

    let state = app.state::<AppState>();
    let folder = base.to_string_lossy().to_string();
    let mut registered = Vec::with_capacity(videos.len());
    for video in videos {
        let title = dest::sanitize(&video.title)
            .filter(|name| !name.is_empty())
            .unwrap_or_else(|| "video".to_string());
        // The job is inserted before `page_media_open` answers, so the row is
        // real the moment the list is queued.
        let Ok(id) = super::capture::page::page_media_open(
            app.clone(),
            video.url,
            None,
            Some(title.clone()),
            Some(true),
        )
        .await
        else {
            continue;
        };
        state.update_media_job(id, |job| {
            job.planned = Some(PlannedDownload {
                folder: folder.clone(),
                name: title,
                max_height,
                video: None,
                audio: None,
            });
        });
        super::queued::enqueue_quiet(&state, id);
        registered.push(id);
    }
    if registered.is_empty() {
        return Err("none of the chosen videos could be registered".to_string());
    }
    let queued = registered.len();
    // Choosing videos for the queue is a queue action: the scheduler is
    // switched on, so the rows start up to its limit and Stop Queue has
    // something to hold. Without this the selection would sit waiting for a
    // button the reader was not told to press. With auto-start off the rows are
    // only saved and drawn: the wake below starts nothing while the queue is
    // inactive.
    if start {
        state.queue().set_active(true);
    }
    super::queued::wake(&app, &state);
    Ok(PlaylistReport { queued })
}

/// The best picture of one entry, no taller than the chosen quality.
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

/// The picture and sound the plan names, when the manifest still carries them.
///
/// A page can drop a format between the queued read and the start read; a plan
/// whose picture is gone falls back to the ceiling instead of refusing to start
/// a file the reader asked for.
fn exact(view: &MediaJobView, plan: &PlannedDownload) -> Option<(String, Option<String>)> {
    let video = plan.video.as_deref()?;
    let known = view.formats.iter().any(|format| format.id == video);
    if !known {
        return None;
    }
    let audio = plan.audio.clone().or_else(|| {
        view.pairs
            .iter()
            .find(|pair| pair.video == video)
            .and_then(|pair| pair.audio.clone())
    });
    Some((video.to_string(), audio))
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

/// Start a job the queue picked: choose its quality from the plan and begin.
///
/// The plan is what the dialog registered — the folder, the name and the
/// quality ceiling — so the file lands where the reader chose even though the
/// page was only read after the selection was made.
pub fn start_planned(app: &AppHandle, job: &MediaJob) -> Result<super::download::Started, String> {
    if job.state != MediaState::Ready {
        return Err("the manifest has not been read yet".to_string());
    }
    let planned = job.planned.clone();
    let view = job.view();
    // A quality the reader picked in the list is the one the queue starts.
    // The ceiling is only used for a row queued before its page was read.
    let (video, audio) = planned
        .as_ref()
        .and_then(|plan| exact(&view, plan))
        .or_else(|| pick(&view, planned.as_ref().and_then(|plan| plan.max_height)))
        .ok_or_else(|| "this video offers no downloadable quality".to_string())?;
    let name = planned
        .as_ref()
        .and_then(|plan| dest::sanitize(&plan.name))
        .filter(|name| !name.is_empty())
        .or_else(|| dest::sanitize(&view.title))
        .unwrap_or_else(|| "video".to_string());
    let folder = planned
        .as_ref()
        .map(|plan| plan.folder.trim().to_string())
        .filter(|folder| !folder.is_empty())
        .map(PathBuf::from)
        .or_else(|| {
            job.request
                .as_ref()
                .map(|request| PathBuf::from(request.dest.trim()))
                .filter(|path| !path.as_os_str().is_empty())
        });
    super::download::start(
        app,
        job,
        &DownloadRequest {
            video,
            audio,
            name: name.clone(),
            dest: folder
                .as_ref()
                .map(|path| path.to_string_lossy().to_string())
                .unwrap_or_default(),
            subtitle: None,
            subtitle_file: None,
            audio_format: None,
        },
        folder,
        name,
        false,
    )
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
            queued: false,
            planned_name: None,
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

    /// A planned quality the reader picked is the one the queue starts; the
    /// ceiling is only for a row queued before its page was read.
    #[test]
    fn a_planned_quality_is_the_one_the_queue_starts() {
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
        let planned = |video: &str| PlannedDownload {
            folder: String::new(),
            name: "Film".into(),
            max_height: Some(1080),
            video: Some(video.into()),
            audio: None,
        };
        assert_eq!(
            exact(&job, &planned("360")),
            Some(("360".to_string(), Some("140".to_string())))
        );
        // A quality the page no longer offers falls back to the ceiling
        // instead of leaving the row unable to start.
        assert_eq!(exact(&job, &planned("720")), None);
        assert_eq!(
            exact(
                &job,
                &PlannedDownload {
                    video: None,
                    ..planned("360")
                }
            ),
            None
        );
    }
}
