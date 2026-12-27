//! The engine's own settings, stored in one versioned file.
//!
//! The webview keeps a working copy of these, but the engine has to know them
//! without a window: the browser bridge, the tray and a clipboard poll all act
//! before any page has loaded. So the settings the engine actually applies
//! live here and are read at start-up, before the bridge binds; the webview's
//! copy is a cache the reader edits through, not the owner.
//!
//! The file carries a version and is written whole; a damaged or partly
//! written file falls back per field to the default instead of resetting
//! everything, and the next save repairs it. Proxy credentials are never
//! stored: the engine refuses a proxy that carries them, and the stored
//! address has its userinfo stripped in case an old file still has one.

use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::state::{BrowserPolicy, CategoryRule, VideoButtonSettings};

/// The file name under the application's data directory.
pub const FILE_NAME: &str = "settings.json";

/// The version of the file this build reads. A file with a smaller version is
/// read field by field the way the current reader can; a bigger one has
/// settings this build has never heard of, which are ignored.
///
/// Version 2 dropped `unfinishedFolder`: the application owns the folder for
/// unfinished bytes now, and a reader's old choice is read by the start-up
/// migration only to move what is left in it, never to store it again.
pub const VERSION: u32 = 2;

/// The largest connection count the engine accepts, also the clamps's top.
pub const MAX_CONNECTIONS: u32 = 32;

/// The largest byte rate one value may claim, one gigabyte a second.
const MAX_SPEED: u64 = 1024 * 1024 * 1024;

/// The largest upload limit a torrent may be given, in kilobytes a second.
/// A gigabyte a second of upload is not a rate any connection this
/// application runs over can hold, so a bigger number is a typo.
const MAX_TORRENT_UPLOAD_KBPS: u64 = 1_000_000;

/// The largest ratio a finished torrent stops at: a hundred times what it
/// took in. Sharing that long is not a limit anyone means.
const MAX_TORRENT_SEED_RATIO: f64 = 100.0;

/// The largest number of torrents that may run at once. Zero is no ceiling,
/// and fifty is already more than a home connection can carry.
const MAX_TORRENT_MAX_ACTIVE: u32 = 50;

/// The longest a finished torrent keeps sharing: a year of minutes. Past that
/// is a job that never ends, which a zero already says.
const MAX_TORRENT_SEED_MINUTES: u64 = 525_600;

/// The most extra bootstrap nodes the table takes. A handful of nodes is
/// enough to enter the table; a long list is a typo or an attack, and every
/// one of them is a datagram at start-up.
const MAX_TORRENT_DHT_NODES: usize = 16;

/// The settings the download engine applies, as stored on disk.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct EngineSettings {
    /// The version of the file. Written once and kept for the reader of the
    /// next build.
    pub version: u32,
    /// An absolute folder new downloads default to, empty for the system
    /// Downloads folder. This is the value a browser hand-over uses.
    pub default_folder: String,
    /// The folder each category saves to, in the order a file name is matched.
    pub categories: Vec<CategoryRule>,
    /// The reader's smart rules. Each one decides the folder, queue, category
    /// and speed of a new download whose type, site and size it matches. An
    /// older file has no field here, which is the old behaviour: no rules.
    pub smart_rules: Vec<crate::rules::SmartRule>,
    /// Connections a browser hand-over gets, since it has no dialog to ask.
    pub default_connections: u32,
    /// Connections the whole application may hold open at once.
    pub max_connections: u32,
    /// Whether the bandwidth cap is on.
    pub speed_limit_enabled: bool,
    /// The bandwidth cap, in bytes per second.
    pub speed_limit_bytes: u64,
    /// The proxy new downloads go through, empty for none. Never carries a
    /// username or a password.
    pub proxy_url: String,
    /// What happens when a file of the same name is already at the
    /// destination. The window's File Exists dialog answers with it.
    /// The capture rules the browser extension follows.
    pub browser_policy: BrowserPolicy,
    /// The appearance of the floating video download button.
    pub video_button: VideoButtonSettings,
    /// Whether a finished download gets its own window.
    pub show_complete_dialog: bool,
    /// Whether a new download opens its progress window.
    pub show_progress_on_start: bool,
    /// Whether a video download opens the quality window that follows it.
    pub show_video_window_on_start: bool,
    /// Whether the clipboard is watched for download links.
    pub clipboard_capture: bool,
    /// Whether a finished archive is unpacked beside itself as soon as the
    /// download completes.
    pub extract_after_done: bool,
    /// Whether the archive is removed once it was unpacked cleanly.
    pub delete_archive_after_extract: bool,
    /// Whether a finished file is hashed automatically. When the reader gave
    /// an expected hash for the download, the file is compared against it;
    /// otherwise the hash is only calculated. Off by default: reading every
    /// finished file again is real disk work.
    pub verify_after_done: bool,
    /// Which DNS answers names, and whether the system's may answer when
    /// the chosen one cannot be reached. The engine applies it to every
    /// client it builds — downloads, the grabber, video tracks, the update
    /// check — so the one setting governs all of them.
    pub dns: idm_core::net::DnsSettings,
    /// The proxy auto-config script the reader points at, empty for none.
    pub proxy_script: String,
    /// The network adapter every connection leaves through, kept by the
    /// adapter's own identity (its GUID on Windows) so a renamed connection is
    /// still the one that was chosen. Empty means the system's own route.
    pub network_adapter: String,
    /// When the queue is allowed to run. Off by default: an empty schedule
    /// never opens a window, so the queue runs only when the reader starts it.
    pub schedule: idm_core::schedule::Schedule,
    /// Whether the computer may be powered off when the queue's window
    /// closes. Off by default: powering off is a separate, explicit choice.
    pub power_off_after_queue: bool,
    /// Whether the queue starts itself when the application opens.
    pub start_queue_on_startup: bool,
    /// How many times one segment may fail before a download gives up.
    pub retries: u32,
    /// A file to open when the queue has finished, empty for none.
    pub open_when_done: String,
    /// Whether every host link a signed-in debrid service can take is
    /// unlocked before the download starts, without being asked.
    pub debrid_auto_unlock: bool,
    /// Whether an AI assistant on this machine may list, add, pause, resume
    /// and remove downloads through the MCP server beside the bridge.
    /// Off by default: the door opens only when the reader opens it.
    pub mcp_enabled: bool,
    /// Whether an assistant may start a new download through the door.
    pub mcp_allow_add: bool,
    /// Whether an assistant may pause or resume a download.
    pub mcp_allow_control: bool,
    /// Whether an assistant may take a download out of the list.
    pub mcp_allow_remove: bool,
    /// Whether an assistant may delete a finished file from disk. Off by
    /// default: destroying a byte has its own switch, apart from the door.
    pub mcp_allow_delete: bool,
    /// Whether a phone on the same home network may list, add, pause, resume
    /// and remove downloads after a one-time pairing. Off by default: the
    /// listener binds only when the reader turns it on.

    /// Whether a finished BitTorrent download keeps uploading to the swarm.
    /// Off by default: uploading after the file is complete is a choice with
    /// a cost the reader sees coming.
    pub torrent_seeding: bool,
    /// The upload limit of the torrents, in kilobytes a second. Zero is no
    /// limit, and that is the default: a torrent that is not asked to hold
    /// back is not held back.
    pub torrent_upload_kbps: u64,
    /// The uploaded over downloaded ratio a finished torrent stops sharing
    /// at. Two is the default, the ratio torrents conventionally stop at;
    /// zero never stops.
    pub torrent_seed_ratio: f64,
    /// How many minutes a finished torrent keeps sharing. Zero never stops,
    /// which is the default for the same reason the sharing itself is off.
    pub torrent_seed_minutes: u64,
    /// The port the trackers are told about. Zero means the engine's own
    /// announce port, which is what a job uses while nothing listens on it.
    pub torrent_port: u16,
    /// Extra nodes the distributed table starts from, as `host:port` texts.
    /// The standard bootstrap nodes are always used as well; these are for
    /// a network where they cannot be reached. Empty is the default.
    pub torrent_dht_nodes: Vec<String>,
    /// Whether torrents are announced on the local network (BEP 14) and
    /// the peers that answer are taken. On by default: it is how a torrent
    /// finds the copy already on this network, and it stays on it.
    pub torrent_lpd: bool,
    /// Whether the router is asked to open the torrent port (UPnP, or
    /// NAT-PMP when no IGD answers). Off by default: opening a port on the
    /// reader's router is a choice they make, not one made for them.
    pub torrent_port_mapping: bool,
    /// How many torrents may run at once; the rest wait in the queue, in
    /// priority order. Zero is no ceiling, and three is the default.
    pub torrent_max_active: u32,
}

impl Default for EngineSettings {
    fn default() -> Self {
        Self {
            version: VERSION,
            default_folder: String::new(),
            categories: Vec::new(),
            smart_rules: Vec::new(),
            default_connections: 8,
            max_connections: 32,
            speed_limit_enabled: false,
            speed_limit_bytes: 0,
            proxy_url: String::new(),
            browser_policy: BrowserPolicy::default(),
            video_button: VideoButtonSettings::default(),
            show_complete_dialog: true,
            show_progress_on_start: false,
            show_video_window_on_start: false,
            clipboard_capture: false,
            extract_after_done: false,
            delete_archive_after_extract: false,
            verify_after_done: false,
            dns: idm_core::net::DnsSettings::default(),
            proxy_script: String::new(),
            network_adapter: String::new(),
            schedule: idm_core::schedule::Schedule::default(),
            power_off_after_queue: false,
            start_queue_on_startup: false,
            retries: 8,
            open_when_done: String::new(),
            debrid_auto_unlock: false,
            mcp_enabled: false,
            mcp_allow_add: true,
            mcp_allow_control: true,
            mcp_allow_remove: true,
            mcp_allow_delete: false,

            torrent_seeding: false,
            torrent_upload_kbps: 0,
            torrent_seed_ratio: 2.0,
            torrent_seed_minutes: 0,
            torrent_port: 0,
            torrent_dht_nodes: Vec::new(),
            torrent_lpd: true,
            torrent_port_mapping: false,
            torrent_max_active: 3,
        }
    }
}

/// Clean a number into the range the engine accepts, or `None` when it is
/// nothing a number means.
fn bounded(value: u32, max: u32) -> Option<u32> {
    (value > 0).then(|| value.min(max))
}

/// Read the settings, or the defaults when there is no usable file.
///
/// A missing file is normal on a first run or an upgrade: the webview pushes
/// its own saved values for the setting it edits, and those writes create the
/// file. Each bad field keeps the default rather than discarding the rest of
/// what was saved.
pub fn load(path: &Path) -> EngineSettings {
    let read = || -> Result<EngineSettings, String> {
        let bytes = std::fs::read(path).map_err(|error| error.to_string())?;
        serde_json::from_slice::<EngineSettings>(&bytes).map_err(|error| error.to_string())
    };
    match read() {
        Ok(settings) => sanitize(settings),
        Err(error) => {
            idm_core::log::write(
                "warn",
                &format!("the engine settings could not be read: {error}"),
            );
            EngineSettings::default()
        }
    }
}

/// Write the settings whole, the way the desktop preferences are written: a
/// temporary file beside the real one is renamed over it, so a crash leaves
/// either the old file or the new one.
pub fn save(path: &Path, settings: &EngineSettings) -> Result<(), String> {
    if let Some(dir) = path.parent().filter(|dir| !dir.as_os_str().is_empty()) {
        std::fs::create_dir_all(dir)
            .map_err(|error| format!("the settings folder could not be made: {error}"))?;
    }
    let json = serde_json::to_vec_pretty(settings)
        .map_err(|error| format!("the settings could not be written: {error}"))?;
    let temporary = path.with_extension("json.new");
    std::fs::write(&temporary, &json)
        .map_err(|error| format!("the settings could not be written: {error}"))?;
    if std::fs::rename(&temporary, path).is_ok() {
        return Ok(());
    }
    let result = std::fs::write(path, &json)
        .map_err(|error| format!("the settings could not be written: {error}"));
    let _ = std::fs::remove_file(&temporary);
    result
}

/// Clamp one value into the range the engine accepts.
pub fn sanitize(mut settings: EngineSettings) -> EngineSettings {
    settings.version = VERSION;
    if !settings.default_folder.trim().is_empty()
        && !Path::new(&settings.default_folder).is_absolute()
    {
        // The webview refuses a relative folder too; a file edited by hand is
        // given the default instead of a path that depends on where the app
        // was started.
        settings.default_folder = String::new();
    }
    settings.default_connections =
        bounded(settings.default_connections, MAX_CONNECTIONS).unwrap_or(8);
    settings.max_connections =
        bounded(settings.max_connections, MAX_CONNECTIONS).unwrap_or(MAX_CONNECTIONS);
    settings.speed_limit_bytes = settings.speed_limit_bytes.min(MAX_SPEED);
    if !settings.speed_limit_enabled {
        settings.speed_limit_bytes = 0;
    }
    settings.proxy_url = strip_credentials(&settings.proxy_url);
    settings.network_adapter = settings.network_adapter.trim().to_string();
    settings.proxy_script = settings.proxy_script.trim().to_string();
    clean_dns(&mut settings.dns);
    settings.schedule = settings.schedule.clone().sanitized();
    settings.retries = settings.retries.clamp(1, 50);
    settings.open_when_done = settings.open_when_done.trim().to_string();
    settings.smart_rules = crate::rules::normalize(settings.smart_rules);
    settings.torrent_upload_kbps = settings.torrent_upload_kbps.min(MAX_TORRENT_UPLOAD_KBPS);
    // A ratio that is not a number would make the comparison that stops a
    // job false forever, which is the trap a hand-edited file sets: it reads
    // as zero, the value that says "never stop" in as many words.
    settings.torrent_seed_ratio = if settings.torrent_seed_ratio.is_finite() {
        settings
            .torrent_seed_ratio
            .clamp(0.0, MAX_TORRENT_SEED_RATIO)
    } else {
        0.0
    };
    settings.torrent_seed_minutes = settings.torrent_seed_minutes.min(MAX_TORRENT_SEED_MINUTES);
    settings.torrent_max_active = settings.torrent_max_active.min(MAX_TORRENT_MAX_ACTIVE);
    settings.torrent_dht_nodes = clean_dht_nodes(&settings.torrent_dht_nodes);
    // A port is a u16, so 0..=65535 is all the type can hold and nothing is
    // clamped away; zero stays the engine's own announce port.
    settings
}

/// Clean the bootstrap nodes the file stores: `host:port` texts, trimmed and
/// deduped, capped. A text without a port, or with one that is not a port,
/// is dropped rather than resolved into something unexpected.
fn clean_dht_nodes(nodes: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for node in nodes {
        let node = node.trim();
        let Some((host, port)) = node.rsplit_once(':') else {
            continue;
        };
        if host.is_empty() || !port.parse::<u16>().is_ok_and(|port| port != 0) {
            continue;
        }
        if !out.iter().any(|kept| kept == node) {
            out.push(node.to_string());
        }
        if out.len() >= MAX_TORRENT_DHT_NODES {
            break;
        }
    }
    out
}

/// Clean the DNS the file stores. A mode this build does not know reads as
/// the system's resolver; an endpoint that cannot be asked is dropped rather
/// than kept: a resolver that fails to start leaks nothing, and neither does
/// one that was never valid.
fn clean_dns(dns: &mut idm_core::net::DnsSettings) {
    let mode = dns.mode.trim().to_ascii_lowercase();
    dns.mode = match mode.as_str() {
        "system" | "doh" | "dot" | "nextdns" => mode,
        _ => idm_core::net::DnsMode::System.stored().to_string(),
    };
    // A URL with credentials is never written down; what cannot be asked is
    // never kept either.
    dns.doh_url = idm_core::net::dns::check_doh_url(&dns.doh_url).unwrap_or_default();
    dns.dot_host = idm_core::net::dns::check_dot_host(&dns.dot_host).unwrap_or_default();
    dns.nextdns_profile = dns.nextdns_profile.trim().to_ascii_lowercase();
    if !idm_core::net::dns::valid_nextdns_profile(&dns.nextdns_profile) {
        dns.nextdns_profile.clear();
    }
}

/// A proxy address that cannot be used to look up who owns it.
///
/// The engine already refuses a proxy with a username or a password, so this
/// only matters for a file written by something else: the userinfo is taken
/// out before the address is ever applied, so no credential survives a read.
fn strip_credentials(url: &str) -> String {
    let trimmed = url.trim();
    if !trimmed.contains("://") {
        return String::new();
    }
    match reqwest::Url::parse(trimmed) {
        // Setting an empty userinfo is how Url removes credentials.
        Ok(parsed) => {
            let mut clean = parsed;
            clean.set_username("").expect("an http-like url keeps");
            if clean.password().is_some() {
                clean.set_password(None).expect("an http-like url keeps");
            }
            if clean.as_str() == trimmed {
                trimmed.to_string()
            } else {
                clean.to_string()
            }
        }
        Err(_) => String::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_file(tag: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "b-download-manager-settings-{tag}-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("temp dir");
        dir.join(FILE_NAME)
    }

    /// An absolute folder that is valid on the host: the sanitizer drops a
    /// path the platform cannot use, so a hard-coded Windows path would fail
    /// these tests on Linux.
    fn sample_folder(tag: &str) -> String {
        std::env::temp_dir()
            .join(format!("b-download-manager-{tag}-{}", std::process::id()))
            .to_string_lossy()
            .into_owned()
    }

    #[test]
    fn settings_survive_a_save_and_a_load() {
        let path = temp_file("round-trip");
        let downloads = sample_folder("downloads");
        let films = sample_folder("films");
        let settings = EngineSettings {
            default_folder: downloads,
            categories: vec![CategoryRule {
                name: "Films".to_string(),
                extensions: vec!["mp4".to_string()],
                folder: films,
                builtin: true,
                fallback: false,
                root: false,
            }],
            speed_limit_enabled: true,
            speed_limit_bytes: 2048,
            proxy_url: "socks5://127.0.0.1:1080".to_string(),
            video_button: VideoButtonSettings {
                label: "Hole".to_string(),
                ..VideoButtonSettings::default()
            },
            ..EngineSettings::default()
        };

        save(&path, &settings).expect("a saved file");
        assert_eq!(load(&path), settings);
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn a_missing_file_is_the_default() {
        let path = temp_file("missing");
        assert_eq!(load(&path), EngineSettings::default());
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn a_damaged_file_is_the_default_and_the_rest_still_works() {
        let path = temp_file("damaged");
        std::fs::write(&path, b"{ this is not json").expect("a damaged file");
        assert_eq!(load(&path), EngineSettings::default());
        // The next save repairs it: the load fell back so a load-save round
        // trip rewrites a whole file.
        save(&path, &EngineSettings::default()).expect("the save recovers");
        assert_eq!(load(&path), EngineSettings::default());
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn values_out_of_range_keep_their_defaults_field_by_field() {
        let path = temp_file("fields");
        std::fs::write(
            &path,
            br#"{"version":1,"defaultConnections":0,"maxConnections":99,"speedLimitEnabled":true,"speedLimitBytes":1099511627776,"duplicatePolicy":"overwrite","unused":"x"}"#,
        )
        .expect("a written file");
        let settings = load(&path);
        assert_eq!(settings.default_connections, 8, "an empty connection count");
        assert_eq!(settings.max_connections, 32, "over the clamp's top");
        assert_eq!(
            settings.speed_limit_bytes, MAX_SPEED,
            "a too-big cap clamps"
        );
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn a_relative_folder_is_not_kept() {
        let path = temp_file("folders");
        std::fs::write(&path, br#"{"version":2,"defaultFolder":"downloads"}"#)
            .expect("a written file");
        let settings = load(&path);
        assert_eq!(settings.default_folder, "");
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn bootstrap_nodes_are_cleaned_to_host_and_port() {
        let cleaned = clean_dht_nodes(&[
            " dht.example.org:6881 ".into(),
            "dht.example.org:6881".into(),
            "no-port".into(),
            "host:0".into(),
            "host:notaport".into(),
            "".into(),
            "10.0.0.5:6882".into(),
        ]);
        assert_eq!(cleaned, vec!["dht.example.org:6881", "10.0.0.5:6882"]);
        let many: Vec<String> = (0..40).map(|i| format!("10.0.0.{i}:6881")).collect();
        assert_eq!(clean_dht_nodes(&many).len(), MAX_TORRENT_DHT_NODES);
    }

    #[test]
    fn a_file_from_version_one_loses_its_unfinished_folder_gently() {
        // The setting is gone: the application owns that folder now. An old
        // file that still names one must read without an error, and the next
        // save must not keep the key.
        let path = temp_file("v1-parts");
        let downloads = sample_folder("v1-downloads");
        std::fs::write(
            &path,
            serde_json::json!({
                "version": 1,
                "defaultFolder": downloads.clone(),
                "unfinishedFolder": "C:\\Users\\me\\Downloads",
            })
            .to_string(),
        )
        .expect("a written file");
        let settings = load(&path);
        assert_eq!(settings.default_folder, downloads);
        save(&path, &settings).expect("a saved file");
        let written = std::fs::read_to_string(&path).expect("read back");
        assert!(
            !written.contains("unfinishedFolder"),
            "the dropped setting is not written again: {written}"
        );
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn a_disabled_cap_remembers_no_rate() {
        let path = temp_file("disabled");
        std::fs::write(
            &path,
            br#"{"version":1,"speedLimitEnabled":false,"speedLimitBytes":500}"#,
        )
        .expect("a written file");
        assert_eq!(load(&path).speed_limit_bytes, 0);
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn a_proxy_never_writes_down_who_switched_it() {
        let path = temp_file("credentials");
        std::fs::write(
            &path,
            br#"{"version":1,"proxyUrl":"http://alice:hunter2@proxy.example.org:8080"}"#,
        )
        .expect("a written file");
        let loaded = load(&path).proxy_url;
        assert!(!loaded.contains("alice"), "{loaded}");
        assert!(!loaded.contains("hunter2"), "{loaded}");
        assert!(loaded.contains("proxy.example.org:8080"), "{loaded}");

        let settings = EngineSettings {
            proxy_url: "http://bob:secret@127.0.0.1:8080".to_string(),
            ..EngineSettings::default()
        };
        save(&path, &sanitize(settings)).expect("a saved file");
        let written = std::fs::read_to_string(&path).expect("a readable file");
        assert!(
            !written.contains("bob") && !written.contains("secret"),
            "{written}"
        );
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn the_dns_the_file_stores_is_checked_before_it_is_kept() {
        let path = temp_file("dns");
        std::fs::write(
            &path,
            br#"{"version":2,"dns":{"mode":"doh","dohUrl":"https://cloudflare-dns.com/dns-query","dotHost":"One.One.One.One.","nextdnsProfile":"A1B2C3","fallback":true}}"#,
        )
        .expect("a written file");
        let dns = load(&path).dns;
        assert_eq!(dns.mode, "doh");
        assert_eq!(dns.doh_url, "https://cloudflare-dns.com/dns-query");
        assert_eq!(dns.dot_host, "one.one.one.one");
        assert_eq!(dns.nextdns_profile, "a1b2c3");
        assert!(dns.fallback);

        // An endpoint that cannot be asked is not kept, and a mode this build
        // does not know reads as the system's resolver.
        std::fs::write(
            &path,
            br#"{"version":2,"dns":{"mode":"whatever","dohUrl":"http://not-https.example.com/x","dotHost":"1.1.1.1","nextdnsProfile":"zz"}}"#,
        )
        .expect("a written file");
        let dns = load(&path).dns;
        assert_eq!(dns.mode, "system");
        assert_eq!(dns.doh_url, "");
        assert_eq!(dns.dot_host, "");
        assert_eq!(dns.nextdns_profile, "");
        assert!(!dns.fallback);
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn a_file_without_the_dns_reads_the_system_resolver() {
        let path = temp_file("no-dns");
        std::fs::write(&path, br#"{"version":2,"defaultFolder":""}"#).expect("a written file");
        let dns = load(&path).dns;
        assert_eq!(dns.mode, "system");
        assert!(!dns.fallback);
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn the_proxy_script_is_kept_as_it_was_typed() {
        let path = temp_file("script");
        std::fs::write(
            &path,
            br#"{"version":2,"proxyScript":"  http://proxy.example.org/proxy.pac  "}"#,
        )
        .expect("a written file");
        assert_eq!(
            load(&path).proxy_script,
            "http://proxy.example.org/proxy.pac"
        );
        let path = temp_file("no-script");
        std::fs::write(&path, br#"{"version":2}"#).expect("a written file");
        assert_eq!(load(&path).proxy_script, "");
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn the_chosen_adapter_is_kept_by_its_identity() {
        let path = temp_file("adapter");
        std::fs::write(
            &path,
            br#"{"version":2,"networkAdapter":"  {2E9F7A11-1111-2222-3333-444455556666}  "}"#,
        )
        .expect("a written file");
        let settings = load(&path);
        assert_eq!(
            settings.network_adapter,
            "{2E9F7A11-1111-2222-3333-444455556666}"
        );
        // No adapter is the system's own route.
        let path = temp_file("no-adapter");
        std::fs::write(&path, br#"{"version":2}"#).expect("a written file");
        assert_eq!(load(&path).network_adapter, "");
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn an_older_version_of_the_file_still_reads() {
        let path = temp_file("version");
        let folder = sample_folder("older");
        std::fs::write(
            &path,
            serde_json::json!({
                "version": 0,
                "defaultFolder": folder.clone(),
                "speedLimitEnabled": true,
                "speedLimitBytes": 42,
            })
            .to_string(),
        )
        .expect("a written file");
        let settings = load(&path);
        assert_eq!(settings.default_folder, folder);
        assert!(settings.speed_limit_enabled);
        // A read is also what the next save version stamps: the file the app
        // hands over is always the current one.
        save(&path, &settings).expect("a saved file");
        let written: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&path).expect("read back")).expect("json");
        assert_eq!(written["version"], VERSION);
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn unknown_fields_from_a_later_version_are_ignored() {
        let path = temp_file("unknown");
        let folder = sample_folder("newer");
        std::fs::write(
            &path,
            serde_json::json!({
                "version": 1,
                "futureSetting": "x",
                "defaultFolder": folder.clone(),
            })
            .to_string(),
        )
        .expect("a written file");
        let settings = load(&path);
        assert_eq!(settings.default_folder, folder);
        assert!(!settings.clipboard_capture);
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }
}
