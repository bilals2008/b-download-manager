//! File integrity verification: one hash of one file, and what it means.
//!
//! The engine crate does the reading ([`idm_core::checksum`]); this module is
//! the window's side of it. A check runs on a blocking thread of its own, so a
//! multi-gigabyte file never freezes the window, reports how far it has got,
//! and can be stopped between two pieces.
//!
//! The four outcomes are kept apart on purpose:
//!
//! - **Verified** — the file's hash is the expected one.
//! - **Mismatch** — a hash was expected and the file has another one.
//! - **Calculated** — the file was hashed and no hash was expected. A
//!   calculated hash is never reported as verified.
//! - **Failed** — the file could not be read through (missing, locked, changed
//!   while it was read), so there is nothing to compare.
//!
//! The results are kept in `verification.json` beside the application's other
//! data, newest first, so the window can show what was checked before.

mod auto;
mod commands;
mod job;
mod report;
mod window;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

pub(crate) use auto::verify_automatically;
pub(crate) use commands::*;
pub(crate) use report::VerificationReport;

/// The most results kept in the history file.
const MAX_HISTORY: usize = 100;

/// The checks this application has run, and the ones it is running.
///
/// One of these is managed by the application. Its history is read from disk
/// once at start-up and written whole after every new result.
#[derive(Default)]
pub struct Verifier {
    history: Mutex<Vec<VerificationReport>>,
    /// Where the results are kept. `None` until setup has resolved the folder,
    /// which is what the tests run with: a check still works, it is just not
    /// remembered.
    path: Mutex<Option<PathBuf>>,
    next_job: AtomicU64,
    /// The stop flag of every check that is running.
    running: Mutex<HashMap<u64, Arc<AtomicBool>>>,
}

impl Verifier {
    /// Point the history at its file and read what is there.
    pub fn set_path(&self, path: PathBuf) {
        let loaded = Self::read(&path);
        *self.history.lock().expect("history lock poisoned") = loaded;
        *self.path.lock().expect("path lock poisoned") = Some(path);
    }

    /// The results, newest first.
    pub fn history(&self) -> Vec<VerificationReport> {
        self.history.lock().expect("history lock poisoned").clone()
    }

    /// The newest result for one file, if it was checked before.
    pub fn latest_for(&self, path: &str) -> Option<VerificationReport> {
        self.history
            .lock()
            .expect("history lock poisoned")
            .iter()
            .find(|report| report.path == path)
            .cloned()
    }

    /// Add a result to the history and write the file.
    ///
    /// A repeated check of the same file replaces the earlier result rather
    /// than piling up: the list is a record of what each file is, not a log of
    /// every click.
    pub fn record(&self, report: &VerificationReport) {
        {
            let mut history = self.history.lock().expect("history lock poisoned");
            history.retain(|entry| {
                !(entry.path == report.path && entry.algorithm == report.algorithm)
            });
            history.insert(0, report.clone());
            history.truncate(MAX_HISTORY);
        }
        self.save();
    }

    /// Forget every result.
    pub fn clear(&self) {
        self.history
            .lock()
            .expect("history lock poisoned")
            .clear();
        self.save();
    }

    /// Start a check: a job number and the flag that stops it.
    pub fn begin(&self) -> (u64, Arc<AtomicBool>) {
        let job = self.next_job.fetch_add(1, Ordering::SeqCst) + 1;
        let cancelled = Arc::new(AtomicBool::new(false));
        self.running
            .lock()
            .expect("running lock poisoned")
            .insert(job, cancelled.clone());
        (job, cancelled)
    }

    /// Ask a running check to stop. False when there is no such check.
    pub fn cancel(&self, job: u64) -> bool {
        match self
            .running
            .lock()
            .expect("running lock poisoned")
            .get(&job)
        {
            Some(flag) => {
                flag.store(true, Ordering::SeqCst);
                true
            }
            None => false,
        }
    }

    /// Forget a finished job.
    pub fn finish(&self, job: u64) {
        self.running
            .lock()
            .expect("running lock poisoned")
            .remove(&job);
    }

    /// Whether a check is running right now.
    pub fn is_running(&self) -> bool {
        !self
            .running
            .lock()
            .expect("running lock poisoned")
            .is_empty()
    }

    /// Read the history file. A missing or damaged file is an empty history:
    /// the application must still start.
    fn read(path: &PathBuf) -> Vec<VerificationReport> {
        let Ok(text) = std::fs::read_to_string(path) else {
            return Vec::new();
        };
        let Ok(values) = serde_json::from_str::<Vec<serde_json::Value>>(&text) else {
            return Vec::new();
        };
        values
            .into_iter()
            .filter_map(|value| serde_json::from_value(value).ok())
            .take(MAX_HISTORY)
            .collect()
    }

    /// Write the history whole, through a temporary file, so a crash leaves
    /// either the old file or the new one.
    fn save(&self) {
        let path = self.path.lock().expect("path lock poisoned").clone();
        let Some(path) = path else { return };
        let history = self.history();
        let Ok(json) = serde_json::to_vec_pretty(&history) else {
            return;
        };
        if let Some(dir) = path.parent().filter(|dir| !dir.as_os_str().is_empty()) {
            let _ = std::fs::create_dir_all(dir);
        }
        let temporary = path.with_extension("json.new");
        let _ = std::fs::write(&temporary, &json);
        if std::fs::rename(&temporary, &path).is_err() {
            let _ = std::fs::write(&path, &json);
            let _ = std::fs::remove_file(&temporary);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::report::VerificationStatus;
    use super::*;

    fn a_report(path: &str, algorithm: &str) -> VerificationReport {
        VerificationReport {
            algorithm: algorithm.to_string(),
            status: VerificationStatus::Calculated,
            expected: None,
            actual: Some("0".repeat(64)),
            path: path.to_string(),
            file_name: "a.bin".to_string(),
            size: 12,
            checked_at: 1,
            elapsed_ms: 1,
            download_id: None,
            message: None,
        }
    }

    #[test]
    fn a_result_replaces_the_earlier_one_for_the_same_file() {
        let verifier = Verifier::default();
        verifier.record(&a_report("C:\\a.bin", "SHA-256"));
        verifier.record(&a_report("C:\\b.bin", "SHA-256"));
        verifier.record(&a_report("C:\\a.bin", "SHA-256"));
        let history = verifier.history();
        assert_eq!(history.len(), 2, "the repeat replaced the first result");
        assert_eq!(history[0].path, "C:\\a.bin", "newest first");
    }

    #[test]
    fn the_same_file_under_two_algorithms_keeps_both_results() {
        let verifier = Verifier::default();
        verifier.record(&a_report("C:\\a.bin", "SHA-256"));
        verifier.record(&a_report("C:\\a.bin", "MD5"));
        assert_eq!(verifier.history().len(), 2);
    }

    #[test]
    fn a_job_can_be_stopped_by_its_number() {
        let verifier = Verifier::default();
        let (job, flag) = verifier.begin();
        assert!(verifier.is_running());
        assert!(verifier.cancel(job));
        assert!(flag.load(Ordering::SeqCst));
        verifier.finish(job);
        assert!(!verifier.is_running());
        assert!(!verifier.cancel(job), "a finished job has no flag left");
    }

    #[test]
    fn the_history_is_written_and_read_back() {
        let dir = std::env::temp_dir().join(format!("bdm-verify-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("a folder");
        let path = dir.join("verification.json");

        let verifier = Verifier::default();
        verifier.set_path(path.clone());
        verifier.record(&a_report("C:\\a.bin", "SHA-256"));

        let reopened = Verifier::default();
        reopened.set_path(path);
        let history = reopened.history();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].path, "C:\\a.bin");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_missing_history_file_is_an_empty_history() {
        let verifier = Verifier::default();
        verifier.set_path(std::env::temp_dir().join("bdm-no-such-verification.json"));
        assert!(verifier.history().is_empty());
    }
}
