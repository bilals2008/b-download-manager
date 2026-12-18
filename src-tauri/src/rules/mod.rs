//! Smart download rules.
//!
//! A rule is a small decision the application makes before a new download
//! starts: the file's name, the address it came from and — when it is known —
//! its size decide the folder it lands in, the queue it waits in and how fast
//! it may run. The rules live in the engine's own settings file, so a
//! hand-over from the browser meets them before any window is open.
//!
//! Evaluation is deterministic. The highest-priority enabled rule whose
//! conditions match wins; a tie is broken by the order the rules are stored
//! in. A fact the start does not have yet — a size, usually — is *unknown*,
//! never a match, so a rule cannot act on a number nobody knows.

pub mod eval;

#[cfg(test)]
mod tests;

use std::path::{Component, Path};

use serde::{Deserialize, Serialize};

pub use eval::{decide, MatchReport};

/// The most rules one settings file may hold.
pub const MAX_RULES: usize = 64;

/// The most conditions one rule may hold.
pub const MAX_CONDITIONS: usize = 8;

/// The most entries one condition list may hold.
pub const MAX_LIST: usize = 32;

/// The longest rule name, in characters.
pub const MAX_NAME: usize = 60;

/// The largest per-download rate a rule may set, one gigabyte a second.
pub const MAX_SPEED: u64 = 1024 * 1024 * 1024;

/// The largest connection count a rule may name.
pub const MAX_CONNECTIONS: u32 = 32;

/// The longest category name a rule may name, matching the categories pane.
const MAX_CATEGORY: usize = 40;

/// The longest rename template, in characters.
const MAX_RENAME: usize = 120;

/// The order a size is compared in.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum SizeOp {
    /// The file is smaller than the boundary.
    #[default]
    Less,
    /// The file is larger than the boundary.
    Greater,
    /// The file is at least `min` and at most `max`.
    Between,
}

/// One test a rule applies to a download.
///
/// The tag is the field the window edits, so the same object travels from the
/// rule editor to the engine without a second shape.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Condition {
    /// The file's extension is one of these, without the dot.
    Extension {
        #[serde(default)]
        extensions: Vec<String>,
    },
    /// The link's host is one of these, or a subdomain of one.
    Host {
        #[serde(default)]
        hosts: Vec<String>,
    },
    /// The file's size is compared with these bounds, in bytes.
    Size {
        #[serde(default)]
        op: SizeOp,
        #[serde(default)]
        min: u64,
        #[serde(default)]
        max: u64,
    },
}

/// What a matching rule does with the download.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Action {
    /// An absolute folder, or empty to keep the destination the start came
    /// with. A rule never moves a file that is already on disk.
    pub folder: String,
    /// The category to record, or empty to keep the detected one.
    pub category: String,
    /// Add the download to the download queue instead of starting it now.
    pub queue: bool,
    /// A per-download cap in bytes per second. Zero means no cap.
    pub speed_limit: u64,
    /// The connections this download uses. Zero means the app default.
    pub connections: u32,
    /// A file name template. Empty keeps the name the start came with.
    /// Tokens: `{name}`, `{ext}`, `{host}`, `{date}`.
    pub rename: String,
}

/// One smart rule.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SmartRule {
    /// The window's identity for the rule. Two rules never share one.
    pub id: String,
    pub name: String,
    pub enabled: bool,
    /// Higher wins. A negative priority runs after every default one.
    pub priority: i32,
    /// Whether every condition has to hold, or only one of them.
    pub match_all: bool,
    pub conditions: Vec<Condition>,
    pub action: Action,
}

impl Default for SmartRule {
    fn default() -> Self {
        Self {
            id: String::new(),
            name: String::new(),
            enabled: true,
            priority: 0,
            match_all: true,
            conditions: Vec::new(),
            action: Action::default(),
        }
    }
}

/// What a start knows about the download it is about to create.
#[derive(Debug, Clone, Default)]
pub struct Facts {
    /// The address the engine will fetch, after a service or Drive rewrote it.
    pub url: String,
    /// The file name at the destination, before any rule folder is applied.
    pub file_name: String,
    /// The size the probe reported. `None` means nobody knows it yet.
    pub size: Option<u64>,
}

impl Facts {
    /// The facts of a start, taken from the destination it came with.
    pub fn of(url: &str, dest: &Path, size: Option<u64>) -> Self {
        Self {
            url: url.trim().to_string(),
            file_name: dest
                .file_name()
                .map(|name| name.to_string_lossy().to_string())
                .unwrap_or_default(),
            size,
        }
    }

    /// The link's host, lower-case and without a trailing dot, when the
    /// address is one the engine can read.
    pub fn host(&self) -> Option<String> {
        let parsed = reqwest::Url::parse(&self.url).ok()?;
        let host = parsed
            .host_str()?
            .trim_end_matches('.')
            .to_ascii_lowercase();
        (!host.is_empty()).then_some(host)
    }

    /// The file's extension, lower-case and without the dot. A name with no
    /// dot has no extension.
    pub fn extension(&self) -> String {
        Path::new(&self.file_name)
            .extension()
            .map(|value| value.to_string_lossy().to_ascii_lowercase())
            .unwrap_or_default()
    }
}

/// Clean and bound a rule list: what the settings file, and therefore every
/// start, will actually use.
///
/// A damaged rule is dropped rather than allowed to make the list ambiguous:
/// no name, no id, a duplicate id, or no usable condition means the rule
/// cannot do anything. Order is kept, because it is the tie-breaker between
/// two rules of the same priority.
pub fn normalize(rules: Vec<SmartRule>) -> Vec<SmartRule> {
    let mut out: Vec<SmartRule> = Vec::new();
    for mut rule in rules {
        rule.id = rule.id.trim().to_string();
        rule.name = rule.name.trim().chars().take(MAX_NAME).collect::<String>();
        if rule.id.is_empty() || rule.name.is_empty() || out.iter().any(|kept| kept.id == rule.id) {
            continue;
        }
        rule.priority = rule.priority.clamp(-1_000, 1_000);
        rule.conditions = rule
            .conditions
            .into_iter()
            .filter_map(clean_condition)
            .take(MAX_CONDITIONS)
            .collect();
        if rule.conditions.is_empty() {
            continue;
        }
        rule.action = clean_action(rule.action);
        out.push(rule);
        if out.len() >= MAX_RULES {
            break;
        }
    }
    out
}

/// Clean one condition, or drop it when it would match nothing.
fn clean_condition(condition: Condition) -> Option<Condition> {
    match condition {
        Condition::Extension { extensions } => {
            let extensions = clean_list(extensions, clean_extension);
            (!extensions.is_empty()).then_some(Condition::Extension { extensions })
        }
        Condition::Host { hosts } => {
            let hosts = clean_list(hosts, clean_host);
            (!hosts.is_empty()).then_some(Condition::Host { hosts })
        }
        Condition::Size { op, min, max } => match op {
            SizeOp::Less if max > 0 => Some(Condition::Size { op, min: 0, max }),
            SizeOp::Greater if min > 0 => Some(Condition::Size { op, min, max: 0 }),
            SizeOp::Between if max > 0 && min <= max => Some(Condition::Size { op, min, max }),
            _ => None,
        },
    }
}

/// Clean one action into something the start can apply safely.
fn clean_action(action: Action) -> Action {
    Action {
        folder: clean_folder(&action.folder),
        category: clean_category(&action.category),
        queue: action.queue,
        speed_limit: action.speed_limit.min(MAX_SPEED),
        connections: if (1..=MAX_CONNECTIONS).contains(&action.connections) {
            action.connections
        } else {
            0
        },
        rename: clean_rename(&action.rename),
    }
}

/// A rename template the start can apply safely: no path separators, no
/// characters Windows refuses in a file name, and a bounded length.
fn clean_rename(pattern: &str) -> String {
    let trimmed = pattern.trim();
    if trimmed.is_empty()
        || trimmed == "."
        || trimmed == ".."
        || trimmed.chars().count() > MAX_RENAME
        || trimmed.char_indices().any(|(_, c)| {
            c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*' | '/' | '\\')
        })
    {
        return String::new();
    }
    trimmed.to_string()
}

/// The file name a rule's template gives an original name.
///
/// `{name}` is the original stem, `{ext}` the extension without its dot,
/// `{host}` the link's host and `{date}` today as `YYYY-MM-DD`. A template
/// without `{ext}` keeps the original extension, so `{name}-{date}` is a
/// safe way to tag files without losing their type.
pub fn rename_file(original: &str, pattern: &str, url: &str) -> String {
    let pattern = clean_rename(pattern);
    if pattern.is_empty() {
        return original.to_string();
    }
    let path = Path::new(original);
    let stem = path
        .file_stem()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_else(|| original.to_string());
    let extension = path
        .extension()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_default();
    let host = reqwest::Url::parse(url)
        .ok()
        .and_then(|parsed| parsed.host_str().map(|value| value.to_string()))
        .unwrap_or_default();
    let mut name = pattern
        .replace("{name}", &stem)
        .replace("{ext}", &extension)
        .replace("{host}", &host)
        .replace("{date}", &date_stamp());
    if !extension.is_empty()
        && !pattern.contains("{ext}")
        && !name
            .to_ascii_lowercase()
            .ends_with(&format!(".{}", extension.to_ascii_lowercase()))
    {
        name.push('.');
        name.push_str(&extension);
    }
    let cleaned: String = name
        .chars()
        .filter(|c| {
            !c.is_control() && !matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*' | '/' | '\\')
        })
        .take(180)
        .collect();
    let trimmed = cleaned.trim().trim_end_matches([' ', '.']);
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        original.to_string()
    } else {
        trimmed.to_string()
    }
}

/// Today in UTC as `YYYY-MM-DD`.
fn date_stamp() -> String {
    let seconds = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs())
        .unwrap_or(0);
    let days = (seconds / 86_400) as i64;
    // Howard Hinnant's civil_from_days, so the rule needs no date crate.
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    format!("{y:04}-{m:02}-{d:02}")
}

/// A folder a rule may send a file to: an absolute path that does not climb
/// out of itself. Anything else is no folder at all, which keeps the start on
/// the destination the reader gave.
fn clean_folder(folder: &str) -> String {
    let trimmed = folder.trim();
    if trimmed.is_empty()
        || trimmed.chars().any(char::is_control)
        || trimmed
            .chars()
            .any(|c| matches!(c, '<' | '>' | '"' | '|' | '?' | '*'))
    {
        return String::new();
    }
    let path = Path::new(trimmed);
    if !path.is_absolute()
        || path
            .components()
            .any(|part| matches!(part, Component::ParentDir))
    {
        return String::new();
    }
    trimmed.to_string()
}

/// A category name the download list can show: a name, never a path.
fn clean_category(category: &str) -> String {
    let trimmed = category.trim();
    if trimmed.is_empty()
        || trimmed.chars().count() > MAX_CATEGORY
        || trimmed.contains(['/', '\\', ':'])
        || trimmed.chars().any(char::is_control)
        || trimmed == "."
        || trimmed == ".."
    {
        return String::new();
    }
    trimmed.to_string()
}

/// Clean a list of entries, dropping what the cleaner refuses and repeats.
pub fn clean_list(values: Vec<String>, clean: fn(&str) -> Option<String>) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for value in values {
        let Some(cleaned) = clean(&value) else {
            continue;
        };
        if !out.contains(&cleaned) {
            out.push(cleaned);
        }
        if out.len() >= MAX_LIST {
            break;
        }
    }
    out
}

/// `.MP4`, `*.mp4` and ` mp4 ` are the same file type.
pub fn clean_extension(value: &str) -> Option<String> {
    let cleaned = value
        .trim()
        .to_ascii_lowercase()
        .trim_start_matches('*')
        .trim_start_matches('.')
        .to_string();
    if cleaned.is_empty() || cleaned.len() > 16 {
        return None;
    }
    let mut chars = cleaned.chars();
    if !chars.next()?.is_ascii_alphanumeric() {
        return None;
    }
    chars
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '_' | '-'))
        .then_some(cleaned)
}

/// A host out of anything the reader may have typed, without a scheme or a
/// path. A subdomain is written without its `www.`.
pub fn clean_host(value: &str) -> Option<String> {
    let text = value.trim().trim_start_matches('*').trim_start_matches('.');
    if text.is_empty() {
        return None;
    }
    let with_scheme = if text.contains("://") {
        text.to_string()
    } else {
        format!("http://{text}")
    };
    let url = reqwest::Url::parse(&with_scheme).ok()?;
    if !url.username().is_empty() || url.password().is_some() {
        return None;
    }
    let host = url.host_str()?.trim_end_matches('.').to_ascii_lowercase();
    if host.is_empty() {
        return None;
    }
    if host == "localhost" {
        return Some(host);
    }
    // An address literal is a host too, and a rule may name one.
    if host.parse::<std::net::IpAddr>().is_ok() {
        return Some(host);
    }
    let labels: Vec<&str> = host.split('.').collect();
    if labels.len() < 2 {
        return None;
    }
    let valid = labels.iter().all(|label| {
        !label.is_empty()
            && label.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
            && !label.starts_with('-')
            && !label.ends_with('-')
    });
    valid.then_some(host)
}

/// Whether a rule's host covers the host of the link.
///
/// A named domain covers itself and every subdomain, and nothing that only
/// looks similar: `example.com` matches `cdn.example.com`, never
/// `notexample.com` or `example.com.evil.test`.
pub fn host_matches(rule: &str, host: &str) -> bool {
    host == rule
        || host
            .strip_suffix(rule)
            .is_some_and(|prefix| prefix.ends_with('.'))
}
