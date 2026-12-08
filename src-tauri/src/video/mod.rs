//! The media layer of the desktop application.
//!
//! The extension hands over a manifest, the app fetches and parses it through
//! `idm_core::media`, the quality panel shows what was found, and a chosen pair
//! becomes one or two ordinary track downloads plus a remux. Parsing stays in
//! the engine crate; this module only owns the window, the bridge handlers and
//! the HTTP requests the parser needs.

pub(crate) mod capture;
pub(crate) mod challenge;
pub(crate) mod download;
pub(crate) mod ffmpeg;
pub(crate) mod lease;
pub(crate) mod mp4;
pub(crate) mod mux;
pub(crate) mod persist;
pub(crate) mod playlist;
pub(crate) mod policy;
pub(crate) mod probe;
pub(crate) mod queued;
pub(crate) mod tools;
pub(crate) mod verify;
pub(crate) mod webm;
pub(crate) mod window;
pub(crate) mod yt;
pub(crate) mod ytdlp;

use serde::{Deserialize, Serialize};

use idm_core::media::download::TrackControl;
use idm_core::media::{hls, Format, Manifest, Pair};

/// Where a media job is in its life.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MediaState {
    Parsing,
    Ready,
    Failed,
}

/// What the extension said the address is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MediaKindHint {
    #[default]
    Auto,
    Hls,
    Dash,
    File,
    /// A YouTube watch page the app resolves through the iOS player client.
    Youtube,
    /// A page pasted into the app with no manifest yet. It is resolved through
    /// the video helper, or through the in-house YouTube path when no helper
    /// is installed.
    Page,
}

/// The parsed form a job keeps for the download that follows.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SourcePlan {
    Hls {
        /// `None` when the address was already a media playlist.
        master: Option<hls::Master>,
        media: Option<hls::MediaPlaylist>,
        /// The address the bytes came from; relative playlist addresses
        /// resolve against it.
        base: String,
    },
    Dash {
        tracks: Vec<idm_core::media::dash::DashTrack>,
        notice: Option<String>,
    },
    /// Plain media files, one track per format. YouTube's per-itag URLs and a
    /// progressive file are both this shape; several candidates from one page
    /// are merged into one list so a video can be paired with its audio.
    Files { tracks: Vec<FileTrack> },
}

/// One plain media file: its format and the lease that serves it.
///
/// The address, the client identity it was signed for, its expiry and the
/// representation it carries all live in [`lease::RequestLease`], because a
/// bare URL cannot answer any of the questions a retry has to ask.
#[derive(Clone, Serialize, Deserialize)]
pub struct FileTrack {
    pub format: Format,
    pub lease: lease::RequestLease,
}

impl FileTrack {
    pub fn url(&self) -> &str {
        &self.lease.url
    }
}

impl std::fmt::Debug for FileTrack {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("FileTrack")
            .field("format", &self.format)
            .field("lease", &self.lease.describe())
            .finish()
    }
}

/// Where a video the reader picked in a list goes, and how good.
///
/// A playlist entry is registered before its manifest is read, so the row can
/// appear in the download list at once under a name and a folder of its own.
/// The plan outlives a restart, so Start Queue can still start what the reader
/// put in the queue yesterday.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlannedDownload {
    /// The folder the finished file goes to.
    pub folder: String,
    /// The name the row shows until the manifest names the video.
    pub name: String,
    /// The best quality at or below this height; `None` is best available.
    pub max_height: Option<u32>,
    /// The picture the reader chose in the quality list, when the queue was
    /// handed an exact one rather than a ceiling. A list entry has none: its
    /// page is read after the row is queued.
    #[serde(default)]
    pub video: Option<String>,
    /// The sound that goes with `video`, when the page offered one.
    #[serde(default)]
    pub audio: Option<String>,
}

/// One manifest the extension asked about.
#[derive(Clone)]
pub struct MediaJob {
    pub id: u64,
    pub state: MediaState,
    pub error: Option<String>,
    /// A note about something the manifest offered only partly (a second DASH
    /// period, for example), shown under the title.
    pub notice: Option<String>,
    pub page_url: String,
    /// Whether the browser extension draws the quality list itself. The app
    /// must not open its window for an inline job.
    pub inline: bool,
    /// The folder the tracks are assembled in.
    pub work_dir: Option<String>,
    pub manifest_url: String,
    pub title: String,
    pub referer: String,
    pub kind: MediaKindHint,
    /// The headers that may be sent right now (already origin-scoped). They
    /// are dropped when the job ends and never written to disk.
    pub headers: Vec<(String, String)>,
    /// Every header the extension offered, kept in memory so consent can turn
    /// them on without asking the page again.
    pub offered_headers: Vec<(String, String)>,
    /// The origin those headers belong to.
    pub header_origin: String,
    /// Whether a cookie or an authorization value was offered.
    pub cookies_offered: bool,
    /// Whether the one-time consent has been given.
    pub cookie_consent: bool,
    /// The quality the panel should open on, from this host's last choice.
    pub preferred: Option<String>,
    pub manifest: Option<Manifest>,
    pub source: Option<SourcePlan>,
    /// Where the finished file is being written, once a download starts.
    pub dest: Option<String>,
    pub downloading: bool,
    pub done: bool,
    /// Whether the row is in the download queue, waiting or running.
    pub queued: bool,
    /// Where a job picked from a list goes, when it was picked from one.
    pub planned: Option<PlannedDownload>,
    /// The generation of the run holding this job.
    ///
    /// A Stop and a Resume land seconds apart, so a run that is still
    /// winding down must not write over the run that replaced it. Every state
    /// write of a run is checked against this number.
    pub epoch: u64,
    /// One gate for every run of this job, so a resumed run waits for the one
    /// it replaced to let go of the files before it touches them.
    pub gate: Option<std::sync::Arc<tokio::sync::Mutex<()>>>,
    /// What the download is doing now: `Video`, `Audio`, `Saved`, ...
    pub stage: Option<String>,
    pub progress: idm_core::media::download::TrackProgress,
    /// The pair and folder the last download started with, so Resume continues
    /// the same file from the bytes on disk after Stop.
    pub request: Option<capture::DownloadRequest>,
    /// The delivery the last download was assembled with.
    pub delivery: Option<download::Delivery>,
    /// How much of the whole job is done, `0.0..=1.0`.
    ///
    /// A job with a separate sound track reports each track on its own, so the
    /// byte totals of the two do not line up: the picture reaches its own total
    /// before the sound has started. This fraction counts the finished tracks
    /// and the part of the running one, so the percentage never walks backwards.
    pub fraction: f64,
    pub control: Option<std::sync::Arc<TrackControl>>,
}

impl MediaJob {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        id: u64,
        page_url: String,
        manifest_url: String,
        kind: MediaKindHint,
        title: String,
        referer: String,
        headers: Vec<(String, String)>,
        preferred: Option<String>,
    ) -> Self {
        Self {
            id,
            state: MediaState::Parsing,
            error: None,
            notice: None,
            page_url,
            inline: false,
            work_dir: None,
            manifest_url,
            title,
            referer,
            kind,
            headers,
            offered_headers: Vec::new(),
            header_origin: String::new(),
            cookies_offered: false,
            cookie_consent: false,
            preferred,
            manifest: None,
            source: None,
            dest: None,
            downloading: false,
            done: false,
            queued: false,
            planned: None,
            epoch: 0,
            gate: None,
            stage: None,
            progress: Default::default(),
            fraction: 0.0,
            request: None,
            delivery: None,
            control: None,
        }
    }

    /// The name the row, the panel and the saved file carry.
    ///
    /// The manifest's own title wins, because it is what the video calls
    /// itself. A manifest that names nothing — a plain progressive file, a DASH
    /// stream whose `Title` element is empty — leaves the page's title, which
    /// is the only name the video has on sites like Facebook. Reading the
    /// manifest alone showed an empty heading there, and saved the file under
    /// the fallback name instead of the video's.
    fn display_title(&self, manifest: &Manifest) -> String {
        for name in [
            manifest.title.trim(),
            self.title.trim(),
            self.planned
                .as_ref()
                .map(|planned| planned.name.trim())
                .unwrap_or(""),
        ] {
            if !name.is_empty() {
                return name.to_string();
            }
        }
        String::new()
    }

    /// The origin the forwarded headers belong to, when there is one.
    pub fn header_origin(&self) -> Option<&str> {
        (!self.header_origin.is_empty()).then_some(self.header_origin.as_str())
    }

    /// The answer the bridge and the panel read.
    pub fn view(&self) -> MediaJobView {
        let manifest = self.manifest.clone().unwrap_or_else(empty_manifest);
        MediaJobView {
            job: self.id,
            state: self.state,
            error: self.error.clone(),
            notice: self.notice.clone(),
            page_url: self.page_url.clone(),
            title: self.display_title(&manifest),
            duration: manifest.duration,
            formats: manifest.formats.clone(),
            pairs: manifest.pairs.clone(),
            subtitles: manifest
                .subtitles
                .iter()
                .map(|rendition| SubtitleView {
                    id: rendition.id.clone(),
                    name: rendition.name.clone(),
                    language: rendition.language.clone(),
                    container: rendition.container.clone(),
                    is_default: rendition.is_default,
                })
                .collect(),
            preferred: self.preferred.clone(),
            cookies_offered: self.cookies_offered,
            cookie_consent: self.cookie_consent,
            downloading: self.downloading,
            done: self.done,
            queued: self.queued,
            planned_name: self
                .planned
                .as_ref()
                .map(|planned| planned.name.clone())
                .filter(|name| !name.trim().is_empty()),
            dest: self.dest.clone(),
            stage: self.stage.clone(),
            downloaded: self.progress.downloaded,
            total: self.progress.total,
            segments_done: self.progress.segments_done,
            segments_total: self.progress.segments_total,
            fraction: self.fraction.clamp(0.0, 1.0),
            can_resume: self.state == MediaState::Ready
                && self.request.is_some()
                && !self.downloading
                && !self.done,
            resume_video: self.request.as_ref().map(|request| request.video.clone()),
            resume_audio: self
                .request
                .as_ref()
                .and_then(|request| request.audio.clone()),
        }
    }
}

/// One caption rendition, as the panel shows it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SubtitleView {
    pub id: String,
    pub name: String,
    pub language: Option<String>,
    pub container: String,
    pub is_default: bool,
}

/// The JSON shape of a job: the contract's fields, plus what the panel needs
/// while the download runs.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaJobView {
    pub job: u64,
    pub state: MediaState,
    pub error: Option<String>,
    pub notice: Option<String>,
    pub page_url: String,
    pub title: String,
    pub duration: Option<f64>,
    pub formats: Vec<Format>,
    pub pairs: Vec<Pair>,
    /// The caption tracks the manifest offered, when it offered any.
    pub subtitles: Vec<SubtitleView>,
    pub preferred: Option<String>,
    pub cookies_offered: bool,
    pub cookie_consent: bool,
    pub downloading: bool,
    pub done: bool,
    /// Whether the row is in the download queue, waiting or running.
    pub queued: bool,
    /// The name a playlist entry was registered under, before its page was
    /// read. `None` for a job the panel opened.
    pub planned_name: Option<String>,
    pub dest: Option<String>,
    pub stage: Option<String>,
    pub downloaded: u64,
    pub total: u64,
    pub segments_done: usize,
    pub segments_total: usize,
    /// How much of the whole job is done, `0.0..=1.0`, across every track.
    pub fraction: f64,
    /// A stopped or failed download can continue from the bytes on disk.
    pub can_resume: bool,
    /// The picture and sound the resumable download was started with.
    pub resume_video: Option<String>,
    pub resume_audio: Option<String>,
}

fn empty_manifest() -> Manifest {
    Manifest {
        title: String::new(),
        duration: None,
        formats: Vec::new(),
        pairs: Vec::new(),
        container_hint: None,
        subtitles: Vec::new(),
    }
}

/// The host a job's quality choice belongs to: the page when it named one,
/// otherwise the manifest itself.
pub(crate) fn host_of(page_url: &str, manifest_url: &str) -> String {
    let url = if page_url.trim().is_empty() {
        manifest_url
    } else {
        page_url
    };
    reqwest::Url::parse(url)
        .ok()
        .and_then(|url| url.host_str().map(|host| host.to_ascii_lowercase()))
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_new_job_is_parsing_and_says_nothing_yet() {
        let job = MediaJob::new(
            7,
            "https://example.org/watch".to_string(),
            "https://cdn.example.org/master.m3u8".to_string(),
            MediaKindHint::Auto,
            "Film".to_string(),
            "https://example.org/watch".to_string(),
            Vec::new(),
            None,
        );
        let view = job.view();
        assert_eq!(view.job, 7);
        assert_eq!(view.state, MediaState::Parsing);
        assert!(view.formats.is_empty());
        assert!(view.error.is_none());
        assert!(view.preferred.is_none());
        assert!(!view.cookies_offered);
    }

    #[test]
    fn a_manifest_without_a_title_keeps_the_pages_title() {
        // Facebook's progressive files and its DASH streams carry no title of
        // their own: the page's title is the video's only name.
        let mut job = MediaJob::new(
            8,
            "https://www.facebook.com/watch/?v=1".to_string(),
            "https://video.example.fbcdn.net/v/hd.mp4".to_string(),
            MediaKindHint::File,
            "The clip that was clicked".to_string(),
            "https://www.facebook.com/watch/?v=1".to_string(),
            Vec::new(),
            None,
        );
        job.manifest = Some(empty_manifest());
        assert_eq!(job.view().title, "The clip that was clicked");

        // A manifest title is the video's own name and wins.
        let mut named = empty_manifest();
        named.title = "From the manifest".to_string();
        job.manifest = Some(named);
        assert_eq!(job.view().title, "From the manifest");

        // With neither, the name the row was registered under is used.
        job.manifest = Some(empty_manifest());
        job.title = String::new();
        job.planned = Some(PlannedDownload {
            folder: String::new(),
            name: "A list entry".to_string(),
            max_height: None,
            video: None,
            audio: None,
        });
        assert_eq!(job.view().title, "A list entry");
    }

    #[test]
    fn a_job_never_echoes_a_header_value() {
        let mut job = MediaJob::new(
            9,
            "https://example.org/watch".to_string(),
            "https://cdn.example.org/master.m3u8".to_string(),
            MediaKindHint::Auto,
            "Film".to_string(),
            "https://example.org/watch".to_string(),
            vec![("cookie".to_string(), "session=secret".to_string())],
            None,
        );
        job.cookies_offered = true;
        job.cookie_consent = true;
        let json = serde_json::to_string(&job.view()).expect("a view");
        assert!(!json.contains("session=secret"));
        assert!(job.view().cookies_offered);
        assert!(job.view().cookie_consent);
    }

    #[test]
    fn the_quality_choice_belongs_to_the_page_host() {
        assert_eq!(
            host_of(
                "https://www.example.org/watch",
                "https://cdn.example.net/a.m3u8"
            ),
            "www.example.org"
        );
        assert_eq!(
            host_of("", "https://cdn.example.net/a.m3u8"),
            "cdn.example.net"
        );
        assert_eq!(host_of("not a url", "also not"), "");
    }
}
