//! RSS and Atom feeds that add new matching items to the download queue.
//!
//! A feed keeps the ids it has already seen, so an item is added once. Include
//! and exclude keywords are separated by commas; an empty include list accepts
//! every item, and an empty exclude list refuses none.

use std::path::PathBuf;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

use crate::actions::{self, StartOptions};
use crate::backup::{default_folder, is_fetchable_url, url_file_name};
use crate::conflict::Choice;
use crate::state::AppState;

/// How often the background watcher asks enabled feeds.
const CHECK_INTERVAL: Duration = Duration::from_secs(600);

/// The most feed items kept as already seen.
const MAX_SEEN: usize = 400;

/// The most downloads one feed check may add.
const MAX_PER_CHECK: usize = 12;

/// The most feeds one list may hold.
const MAX_FEEDS: usize = 50;

static FEED_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

fn default_true() -> bool {
    true
}

/// One followed feed.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Feed {
    pub id: String,
    pub url: String,
    pub title: String,
    /// The folder new files land in. Empty uses the default save folder.
    pub folder: String,
    /// Comma-separated words; an item's title must contain one of them.
    pub include: String,
    /// Comma-separated words; an item's title with one of them is skipped.
    pub exclude: String,
    /// Add new items to the queue instead of starting them at once.
    pub queue: bool,
    #[serde(default = "default_true")]
    pub enabled: bool,
    pub last_checked: u64,
    pub last_error: String,
    pub last_new: u32,
    /// Item ids already handled; an item is never added twice.
    pub seen: Vec<String>,
}

impl Default for Feed {
    fn default() -> Self {
        Self {
            id: String::new(),
            url: String::new(),
            title: "Untitled feed".to_string(),
            folder: String::new(),
            include: String::new(),
            exclude: String::new(),
            queue: false,
            enabled: true,
            last_checked: 0,
            last_error: String::new(),
            last_new: 0,
            seen: Vec::new(),
        }
    }
}

/// The saved feeds.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FeedStore {
    pub feeds: Vec<Feed>,
}

/// The file the feeds live in under the application data directory.
fn store_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|folder| folder.join("rss.json"))
        .map_err(|error| format!("the feed list could not be found: {error}"))
}

pub(crate) fn load_store(app: &AppHandle) -> FeedStore {
    let Ok(path) = store_path(app) else {
        return FeedStore::default();
    };
    match std::fs::read(&path) {
        Ok(bytes) => serde_json::from_slice::<FeedStore>(&bytes).unwrap_or_default(),
        Err(_) => FeedStore::default(),
    }
}

pub(crate) fn save_store(app: &AppHandle, store: &FeedStore) -> Result<(), String> {
    let path = store_path(app)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|error| format!("the feed folder could not be made: {error}"))?;
    }
    let json = serde_json::to_vec_pretty(store)
        .map_err(|error| format!("the feeds could not be written: {error}"))?;
    let temporary = path.with_extension("json.new");
    std::fs::write(&temporary, &json)
        .map_err(|error| format!("the feeds could not be written: {error}"))?;
    if std::fs::rename(&temporary, &path).is_ok() {
        return Ok(());
    }
    std::fs::write(&path, &json).map_err(|error| {
        let _ = std::fs::remove_file(&temporary);
        format!("the feeds could not be written: {error}")
    })
}

fn now_seconds() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs())
        .unwrap_or(0)
}

fn clean_settings(value: &str, limit: usize) -> String {
    value.trim().chars().take(limit).collect::<String>()
}

fn clean_url(value: &str) -> Result<String, String> {
    let url = value.trim();
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err(
            "Enter an RSS or Atom feed address that starts with http:// or https://.".to_string(),
        );
    }
    let parsed =
        reqwest::Url::parse(url).map_err(|_| "That is not a valid feed address.".to_string())?;
    if parsed.host_str().is_none() {
        return Err("That is not a valid feed address.".to_string());
    }
    Ok(url.to_string())
}

fn new_id() -> String {
    let mut bytes = [0u8; 8];
    let _ = getrandom::fill(&mut bytes);
    let random: String = bytes.iter().map(|byte| format!("{byte:02x}")).collect();
    format!("feed-{}-{random}", now_seconds())
}

/// The saved feeds.
#[tauri::command]
pub(crate) fn rss_feeds(app: AppHandle) -> Vec<Feed> {
    load_store(&app).feeds
}

/// Add a feed. The window asks for a check next.
#[tauri::command]
pub(crate) fn rss_add_feed(
    app: AppHandle,
    url: String,
    folder: String,
    include: String,
    exclude: String,
    queue: bool,
) -> Result<Vec<Feed>, String> {
    let url = clean_url(&url)?;
    let mut store = load_store(&app);
    if store.feeds.iter().any(|feed| feed.url == url) {
        return Err("This feed is already in the list.".to_string());
    }
    if store.feeds.len() >= MAX_FEEDS {
        return Err(format!("At most {MAX_FEEDS} feeds can be followed."));
    }
    store.feeds.push(Feed {
        id: new_id(),
        url,
        title: "Checking feed…".to_string(),
        folder: folder.trim().to_string(),
        include: clean_settings(&include, 200),
        exclude: clean_settings(&exclude, 200),
        queue,
        enabled: true,
        ..Default::default()
    });
    save_store(&app, &store)?;
    Ok(store.feeds)
}

/// Remove one feed.
#[tauri::command]
pub(crate) fn rss_remove_feed(app: AppHandle, id: String) -> Result<Vec<Feed>, String> {
    let mut store = load_store(&app);
    store.feeds.retain(|feed| feed.id != id);
    save_store(&app, &store)?;
    Ok(store.feeds)
}

/// Turn one feed on or off.
#[tauri::command]
pub(crate) fn rss_set_enabled(
    app: AppHandle,
    id: String,
    enabled: bool,
) -> Result<Vec<Feed>, String> {
    let mut store = load_store(&app);
    if let Some(feed) = store.feeds.iter_mut().find(|feed| feed.id == id) {
        feed.enabled = enabled;
    }
    save_store(&app, &store)?;
    Ok(store.feeds)
}

/// Check one feed now, or every enabled feed when `id` is missing.
#[tauri::command]
pub(crate) async fn rss_check_feeds(
    app: AppHandle,
    state: State<'_, AppState>,
    id: Option<String>,
) -> Result<Vec<Feed>, String> {
    check_feeds(&app, &state, id, false).await
}

fn feed_client(state: &AppState) -> Result<reqwest::Client, String> {
    let mut builder = reqwest::Client::builder()
        .timeout(Duration::from_secs(25))
        .user_agent("B Download Manager RSS reader");
    if let Some(proxy) = state.limits().proxy() {
        if let Ok(configured) = reqwest::Proxy::all(&proxy) {
            builder = builder.proxy(configured);
        }
    }
    builder
        .build()
        .map_err(|error| format!("the feed reader could not start: {error}"))
}

/// Split comma- or semicolon-separated keywords into lower-case words.
fn keywords(value: &str) -> Vec<String> {
    value
        .split([',', ';'])
        .map(|word| word.trim().to_ascii_lowercase())
        .filter(|word| !word.is_empty())
        .collect()
}

fn matches_filter(title: &str, include: &str, exclude: &str) -> bool {
    let title = title.to_ascii_lowercase();
    let excluded = keywords(exclude);
    if excluded.iter().any(|word| title.contains(word)) {
        return false;
    }
    let included = keywords(include);
    included.is_empty() || included.iter().any(|word| title.contains(word))
}

async fn check_feed(
    app: &AppHandle,
    state: &AppState,
    client: &reqwest::Client,
    feed: &mut Feed,
) -> Result<u32, String> {
    let response = client
        .get(&feed.url)
        .send()
        .await
        .map_err(|error| format!("the feed could not be fetched: {error}"))?;
    if !response.status().is_success() {
        return Err(format!(
            "the feed answered with HTTP {}.",
            response.status().as_u16()
        ));
    }
    let text = response
        .text()
        .await
        .map_err(|error| format!("the feed could not be read: {error}"))?;
    let parsed = parse_feed(&text);
    if parsed.items.is_empty() && parsed.title.is_none() {
        return Err("No RSS or Atom items were found at that address.".to_string());
    }
    if let Some(title) = parsed.title.as_deref() {
        if !title.trim().is_empty()
            && (feed.title.is_empty()
                || feed.title == "Untitled feed"
                || feed.title == "Checking feed…")
        {
            feed.title = clean_settings(title, 120);
        }
    }
    let folder = if feed.folder.trim().is_empty() {
        default_folder(app, state)
    } else {
        PathBuf::from(feed.folder.trim())
    };
    let mut added = 0u32;
    for item in parsed.items.iter().take(60) {
        let key = if item.id.trim().is_empty() {
            item.link.clone()
        } else {
            item.id.clone()
        };
        if key.is_empty() || feed.seen.iter().any(|known| known == &key) {
            continue;
        }
        feed.seen.push(key);
        if !matches_filter(&item.title, &feed.include, &feed.exclude) {
            continue;
        }
        if !is_fetchable_url(&item.link) || added as usize >= MAX_PER_CHECK {
            continue;
        }
        let dest = folder.join(url_file_name(&item.link, &item.title));
        let started = actions::start(
            app,
            state,
            item.link.clone(),
            dest,
            StartOptions {
                queue: feed.queue,
                conflict: Choice::Rename,
                description: Some(format!("From feed: {}", feed.title)),
                ..Default::default()
            },
        );
        match started {
            Ok(_) => added += 1,
            Err(refusal) => {
                idm_core::log::write(
                    "warn",
                    &format!(
                        "the feed {} skipped {}: {}",
                        feed.url, item.link, refusal.message
                    ),
                );
            }
        }
    }
    if feed.seen.len() > MAX_SEEN {
        let drop = feed.seen.len() - MAX_SEEN;
        feed.seen.drain(0..drop);
    }
    feed.last_new = added;
    feed.last_error.clear();
    feed.last_checked = now_seconds();
    if added > 0 {
        idm_core::log::write(
            "info",
            &format!("the RSS feed {} added {added} download(s)", feed.url),
        );
    }
    Ok(added)
}

async fn check_feeds(
    app: &AppHandle,
    state: &AppState,
    only: Option<String>,
    due_only: bool,
) -> Result<Vec<Feed>, String> {
    let _guard = FEED_LOCK.lock().await;
    let client = feed_client(state)?;
    let mut store = load_store(app);
    let now = now_seconds();
    let mut changed = false;
    for feed in store.feeds.iter_mut() {
        if let Some(id) = only.as_deref() {
            if feed.id != id {
                continue;
            }
        } else if !feed.enabled {
            continue;
        }
        if due_only
            && feed.last_checked > 0
            && now.saturating_sub(feed.last_checked) < CHECK_INTERVAL.as_secs()
        {
            continue;
        }
        changed = true;
        if let Err(error) = check_feed(app, state, &client, feed).await {
            feed.last_error = error;
            feed.last_new = 0;
            feed.last_checked = now;
        }
    }
    if changed {
        save_store(app, &store)?;
    }
    Ok(store.feeds)
}

/// Watch enabled feeds in the background. The first check waits a little, so
/// a window that just opened is not slowed down by feed traffic.
pub fn start(app: AppHandle) {
    std::thread::Builder::new()
        .name("rss-feeds".to_string())
        .spawn(move || {
            std::thread::sleep(Duration::from_secs(20));
            loop {
                let state = app.state::<AppState>();
                let result = tauri::async_runtime::block_on(check_feeds(&app, &state, None, true));
                if let Err(error) = result {
                    idm_core::log::write("warn", &format!("the RSS check failed: {error}"));
                }
                std::thread::sleep(Duration::from_secs(60));
            }
        })
        .ok();
}

/// One item of a feed.
#[derive(Debug, Clone)]
struct Item {
    id: String,
    title: String,
    link: String,
}

#[derive(Debug, Default)]
struct ParsedFeed {
    title: Option<String>,
    items: Vec<Item>,
}

fn decode_entities(value: &str) -> String {
    value
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
        .replace("&#39;", "'")
        .replace("&#038;", "&")
}

fn unwrap_cdata(value: &str) -> String {
    let trimmed = value.trim();
    if let Some(rest) = trimmed.strip_prefix("<![CDATA[") {
        if let Some(inner) = rest.strip_suffix("]]>") {
            return inner.trim().to_string();
        }
    }
    trimmed.to_string()
}

/// The text inside the first `<tag ...>...</tag>` in a block of XML.
fn tag_text(block: &str, tag: &str) -> Option<String> {
    let lower = block.to_ascii_lowercase();
    let needle = format!("<{}", tag.to_ascii_lowercase());
    let mut search = 0;
    while let Some(offset) = lower[search..].find(&needle) {
        let start = search + offset;
        let after = start + needle.len();
        let boundary = lower[after..].chars().next();
        if boundary.is_some_and(|c| c.is_ascii_alphanumeric() || c == '-' || c == ':' || c == '_') {
            search = after;
            continue;
        }
        let open_end = lower[after..].find('>').map(|index| after + index)?;
        // A self-closing tag has no text.
        if lower[after..open_end].trim_end().ends_with('/') {
            search = open_end + 1;
            continue;
        }
        let close = format!("</{}", tag.to_ascii_lowercase());
        let close_start = lower[open_end + 1..]
            .find(&close)
            .map(|index| open_end + 1 + index)?;
        let raw = &block[open_end + 1..close_start];
        let text = decode_entities(&unwrap_cdata(raw)).trim().to_string();
        return (!text.is_empty()).then_some(text);
    }
    None
}

/// Every `<tag ...>` element in a block, as attribute text. Used for links
/// and enclosures, whose address is an attribute rather than element text.
fn tag_attributes(block: &str, tag: &str) -> Vec<String> {
    let lower = block.to_ascii_lowercase();
    let needle = format!("<{}", tag.to_ascii_lowercase());
    let mut out = Vec::new();
    let mut search = 0;
    while let Some(offset) = lower[search..].find(&needle) {
        let start = search + offset;
        let after = start + needle.len();
        if let Some(ch) = lower[after..].chars().next() {
            if ch.is_ascii_alphanumeric() || ch == '-' || ch == ':' || ch == '_' {
                search = after;
                continue;
            }
        }
        let Some(open_end) = lower[after..].find('>').map(|index| after + index) else {
            break;
        };
        out.push(block[after..open_end].to_string());
        search = open_end + 1;
        if out.len() >= 8 {
            break;
        }
    }
    out
}

/// Read one quoted attribute out of the inside of a tag.
fn attribute(element: &str, name: &str) -> Option<String> {
    let lower = element.to_ascii_lowercase();
    let needle = name.to_ascii_lowercase();
    let mut search = 0;
    while let Some(offset) = lower[search..].find(&needle) {
        let start = search + offset;
        let before_ok = start == 0
            || lower[..start]
                .chars()
                .next_back()
                .map_or(true, |c| c.is_whitespace());
        let key_end = start + needle.len();
        let after_key = lower[key_end..].trim_start();
        if before_ok && after_key.starts_with('=') {
            let value_part = after_key[1..].trim_start();
            let quote = value_part.chars().next()?;
            if quote == '"' || quote == '\'' {
                let rest = &value_part[1..];
                let end = rest.find(quote)?;
                return Some(decode_entities(rest[..end].trim()));
            }
        }
        search = key_end;
    }
    None
}

/// The `<item>` blocks of an RSS document or the `<entry>` blocks of an Atom
/// document.
fn blocks(xml: &str, tag: &str) -> Vec<String> {
    let lower = xml.to_ascii_lowercase();
    let open = format!("<{}", tag.to_ascii_lowercase());
    let close = format!("</{}>", tag.to_ascii_lowercase());
    let mut out = Vec::new();
    let mut search = 0;
    while let Some(offset) = lower[search..].find(&open) {
        let start = search + offset;
        let after = start + open.len();
        let Some(next) = lower[after..].chars().next() else {
            break;
        };
        if next.is_ascii_alphanumeric() || next == '-' || next == ':' || next == '_' {
            search = after;
            continue;
        }
        let Some(open_end) = lower[after..].find('>').map(|index| after + index) else {
            break;
        };
        let Some(close_start) = lower[open_end + 1..]
            .find(&close)
            .map(|index| open_end + 1 + index)
        else {
            break;
        };
        out.push(xml[open_end + 1..close_start].to_string());
        search = close_start + close.len();
        if out.len() >= 80 {
            break;
        }
    }
    out
}

fn link_from_attrs(attrs: &[String]) -> Option<String> {
    // Atom entries often list the page first and the media file second, so
    // the enclosure is searched for before an alternate link is taken.
    for wanted in ["enclosure", "alternate", ""] {
        for attr in attrs {
            if let Some(href) = attribute(attr, "href") {
                let rel = attribute(attr, "rel")
                    .unwrap_or_default()
                    .to_ascii_lowercase();
                if rel == wanted && is_fetchable_url(&href) {
                    return Some(href);
                }
            }
        }
    }
    None
}

fn parse_feed(xml: &str) -> ParsedFeed {
    let title = tag_text(xml, "title");
    let mut items = Vec::new();
    let rss_items = blocks(xml, "item");
    if !rss_items.is_empty() {
        for block in rss_items {
            let title = tag_text(&block, "title").unwrap_or_else(|| "Feed item".to_string());
            let mut link = tag_attributes(&block, "enclosure")
                .iter()
                .find_map(|attr| attribute(attr, "url"))
                .filter(|url| is_fetchable_url(url));
            if link.is_none() {
                link = tag_attributes(&block, "media:content")
                    .iter()
                    .find_map(|attr| attribute(attr, "url"))
                    .filter(|url| is_fetchable_url(url));
            }
            if link.is_none() {
                link = tag_text(&block, "link").filter(|url| is_fetchable_url(url));
            }
            if link.is_none() {
                link = tag_text(&block, "guid").filter(|url| is_fetchable_url(url));
            }
            let Some(link) = link else { continue };
            let id = tag_text(&block, "guid").unwrap_or_else(|| link.clone());
            items.push(Item { id, title, link });
        }
    } else {
        for block in blocks(xml, "entry") {
            let title = tag_text(&block, "title").unwrap_or_else(|| "Feed item".to_string());
            let attrs = tag_attributes(&block, "link");
            let link = link_from_attrs(&attrs)
                .or_else(|| {
                    tag_attributes(&block, "media:content")
                        .iter()
                        .find_map(|attr| attribute(attr, "url"))
                })
                .filter(|url| is_fetchable_url(url));
            let Some(link) = link else { continue };
            let id = tag_text(&block, "id").unwrap_or_else(|| link.clone());
            items.push(Item { id, title, link });
        }
    }
    ParsedFeed { title, items }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RSS: &str = r#"<rss><channel><title>Example Cast</title>
        <item><title>Episode &amp; One</title><guid>a1</guid>
            <link>https://example.org/page</link>
            <enclosure url="https://cdn.example.org/ep1.mp3?token=1" type="audio/mpeg"/>
        </item>
        <item><title>Episode Two</title><guid>a2</guid>
            <enclosure url="https://cdn.example.org/ep2.mp3"/>
        </item>
    </channel></rss>"#;

    const ATOM: &str = r#"<feed><title>Atom Test</title>
        <entry><title>Film</title><id>tag:1</id>
            <link rel="alternate" href="https://example.org/watch"/>
            <link rel="enclosure" href="https://cdn.example.org/film.mp4"/>
        </entry>
    </feed>"#;

    #[test]
    fn an_rss_feed_reads_titles_and_enclosures() {
        let parsed = parse_feed(RSS);
        assert_eq!(parsed.title.as_deref(), Some("Example Cast"));
        assert_eq!(parsed.items.len(), 2);
        assert_eq!(parsed.items[0].title, "Episode & One");
        assert_eq!(
            parsed.items[0].link,
            "https://cdn.example.org/ep1.mp3?token=1"
        );
        assert_eq!(parsed.items[0].id, "a1");
    }

    #[test]
    fn an_atom_feed_prefers_the_enclosure_link() {
        let parsed = parse_feed(ATOM);
        assert_eq!(parsed.title.as_deref(), Some("Atom Test"));
        assert_eq!(parsed.items.len(), 1);
        assert_eq!(parsed.items[0].link, "https://cdn.example.org/film.mp4");
        assert_eq!(parsed.items[0].id, "tag:1");
    }

    #[test]
    fn include_and_exclude_keywords_filter_titles() {
        assert!(matches_filter("Ubuntu 24.04 ISO", "ubuntu, debian", ""));
        assert!(!matches_filter("Ubuntu 24.04 ISO", "ubuntu", "24.04"));
        assert!(matches_filter("Anything", "", ""));
        assert!(!matches_filter("Anything", "linux", ""));
    }
}
