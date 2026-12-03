//! The list of downloads the app knows about, kept on disk.
//!
//! The reference download manager keeps the equivalent in the registry, under
//! `HKCU\Software\DownloadManager\<id>`. The clone keeps a JSON index in the
//! application data directory, so a download survives a restart of the app:
//! the part files and the manifest are still on disk, and the index says
//! which files they belong to.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::downloader::Status;

/// One download the app remembers.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KnownDownload {
    pub id: u64,
    pub url: String,
    pub dest: String,
    pub connections: u32,
    pub total: u64,
    pub downloaded: u64,
    /// The status the download had when the app was closed.
    pub status: Status,
    pub error: Option<String>,
    /// The page the link was on, when the browser knew it. Older index files
    /// do not have it.
    #[serde(default)]
    pub referer: Option<String>,
    /// The bandwidth cap the download had, in bytes per second. Older index
    /// files have no cap.
    #[serde(default)]
    pub speed_limit: u64,
    /// The category the user picked in the add dialog. Older index files have
    /// none, and the list falls back to the file name.
    #[serde(default)]
    pub category: Option<String>,
    /// The note the user typed in the add dialog. Older index files have none.
    #[serde(default)]
    pub description: Option<String>,
    /// The hash the reader expects the finished file to have, when they gave
    /// one. Older index files have none.
    #[serde(default)]
    pub expected_checksum: Option<String>,
    /// Whether the user confirmed replacing the file at the destination. A
    /// resumed download has to remember that answer, or it would refuse to
    /// put its own finished file where the one it replaced still is.
    #[serde(default)]
    pub replace: bool,
    /// The folder the parts and the manifest live in. It is the
    /// application's own storage for the bytes of an unfinished download;
    /// older index files have none, and their parts sit beside the file.
    #[serde(default)]
    pub unfinished_dir: Option<String>,
}

/// What is left on disk for a remembered download.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Recovered {
    /// The destination file is there, the download finished.
    Finished,
    /// The manifest and the part files are there, the download can resume.
    Resumable,
    /// Nothing is left of it.
    Gone,
}

/// Look at the disk and decide what can be done with a remembered download.
pub fn inspect(known: &KnownDownload) -> Recovered {
    let dest = PathBuf::from(&known.dest);
    if dest.exists() {
        return Recovered::Finished;
    }
    let unfinished = known.unfinished_dir.as_deref().map(Path::new);
    if manifest_path(&dest, unfinished).exists() {
        return Recovered::Resumable;
    }
    Recovered::Gone
}

/// The manifest that belongs to a destination file.
///
/// The parts and the manifest sit in the unfinished folder when one is
/// configured, and beside the file otherwise.
pub fn manifest_path(dest: &Path, unfinished: Option<&Path>) -> PathBuf {
    let stem = dest
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "download".to_string());
    unfinished
        .filter(|path| !path.as_os_str().is_empty())
        .map(PathBuf::from)
        .or_else(|| {
            dest.parent()
                .filter(|p| !p.as_os_str().is_empty())
                .map(PathBuf::from)
        })
        .unwrap_or_else(|| PathBuf::from("."))
        .join(format!("{stem}.idm.json"))
}

/// The index of remembered downloads.
#[derive(Debug, Clone)]
pub struct Index {
    path: PathBuf,
}

impl Index {
    pub fn new(path: PathBuf) -> Self {
        Self { path }
    }

    /// Read the index. A missing or broken file is an empty index, and one
    /// entry this build cannot read is skipped rather than taking the whole
    /// history down with it: the application must still start.
    pub fn load(&self) -> Vec<KnownDownload> {
        let Ok(text) = std::fs::read_to_string(&self.path) else {
            return Vec::new();
        };
        let Ok(values) = serde_json::from_str::<Vec<serde_json::Value>>(&text) else {
            return Vec::new();
        };
        values
            .into_iter()
            .filter_map(|value| serde_json::from_value(value).ok())
            .collect()
    }

    /// Write the index. The write goes to a temporary file that is renamed
    /// into place, so a crash cannot leave a half written index behind.
    pub fn save(&self, known: &[KnownDownload]) -> std::io::Result<()> {
        if let Some(parent) = self.path.parent() {
            std::fs::create_dir_all(parent)?;
        }

        let text = serde_json::to_string_pretty(known)
            .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;

        let temp = self.path.with_extension("json.tmp");
        std::fs::write(&temp, text)?;
        std::fs::rename(&temp, &self.path)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "my-idm-clone-session-{tag}-{}-{:?}",
            std::process::id(),
            std::thread::current().id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("temp dir");
        dir
    }

    fn known(dest: &Path) -> KnownDownload {
        KnownDownload {
            id: 1,
            url: "https://example.com/a.bin".to_string(),
            dest: dest.to_string_lossy().to_string(),
            connections: 8,
            total: 100,
            downloaded: 40,
            status: Status::Paused,
            error: None,
            referer: None,
            speed_limit: 0,
            category: None,
            description: None,
            expected_checksum: None,
            replace: false,
            unfinished_dir: None,
        }
    }

    #[test]
    fn the_index_round_trips() {
        let dir = temp_dir("round-trip");
        let index = Index::new(dir.join("downloads.json"));
        let entry = known(&dir.join("a.bin"));

        index.save(std::slice::from_ref(&entry)).expect("save");
        let loaded = index.load();

        assert_eq!(loaded.len(), 1);
        assert_eq!(loaded[0].url, entry.url);
        assert_eq!(loaded[0].downloaded, 40);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_missing_index_is_an_empty_index() {
        let dir = temp_dir("missing");
        let index = Index::new(dir.join("nothing.json"));
        assert!(index.load().is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_broken_index_is_an_empty_index() {
        let dir = temp_dir("broken");
        let path = dir.join("downloads.json");
        std::fs::write(&path, "{ not json").expect("write");
        let index = Index::new(path);
        assert!(index.load().is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn one_broken_entry_does_not_take_the_history_down() {
        let dir = temp_dir("broken-entry");
        let path = dir.join("downloads.json");
        let entry = known(&dir.join("a.bin"));
        let mut values = serde_json::to_value(vec![entry]).expect("json");
        values
            .as_array_mut()
            .unwrap()
            .push(serde_json::json!({ "id": "not a number" }));
        std::fs::write(&path, serde_json::to_string(&values).unwrap()).expect("write");
        let loaded = Index::new(path).load();
        assert_eq!(loaded.len(), 1, "the readable entry survives");
        assert_eq!(loaded[0].id, 1);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_download_with_its_file_on_disk_is_finished() {
        let dir = temp_dir("finished");
        let dest = dir.join("a.bin");
        std::fs::write(&dest, b"done").expect("write");
        assert_eq!(inspect(&known(&dest)), Recovered::Finished);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_download_with_its_manifest_on_disk_can_resume() {
        let dir = temp_dir("resumable");
        let dest = dir.join("a.bin");
        std::fs::write(manifest_path(&dest, None), "{}").expect("write");
        assert_eq!(inspect(&known(&dest)), Recovered::Resumable);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_manifest_in_the_unfinished_folder_proves_a_resume() {
        let dir = temp_dir("unfinished");
        let dest = dir.join("final").join("a.bin");
        let unfinished = dir.join("unfinished");
        std::fs::create_dir_all(&unfinished).expect("folder");
        std::fs::write(manifest_path(&dest, Some(&unfinished)), "{}").expect("write");

        let mut entry = known(&dest);
        entry.unfinished_dir = Some(unfinished.to_string_lossy().to_string());
        assert_eq!(inspect(&entry), Recovered::Resumable);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_download_with_nothing_left_is_gone() {
        let dir = temp_dir("gone");
        assert_eq!(inspect(&known(&dir.join("a.bin"))), Recovered::Gone);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
