//! One verification run, off the thread that draws the window.
//!
//! The file is read through the engine's hasher ([`idm_core::checksum`]),
//! which reads it a piece at a time: a 40 GB image is checked in the same
//! memory as a 4 KB text file. Every piece reports its position, at most ten
//! times a second, and the run stops between two pieces when it is asked to.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use idm_core::checksum::{self, Algorithm};
use tauri::{AppHandle, Emitter, Manager};

use super::report::{now_millis, VerificationReport, VerificationStatus};
use super::Verifier;

/// How far a running check has got.
pub const PROGRESS_EVENT: &str = "verify://progress";
/// What a finished check found.
pub const DONE_EVENT: &str = "verify://done";
/// A check that was stopped before it finished.
pub const STOPPED_EVENT: &str = "verify://stopped";

/// The least time between two progress events. The read reports a piece every
/// 256 KB; a file on a fast disk would otherwise send thousands of events a
/// second for a bar that can only move so often.
const EMIT_INTERVAL: Duration = Duration::from_millis(100);

/// What one check is asked to do.
#[derive(Debug, Clone)]
pub struct Request {
    pub path: PathBuf,
    pub algorithm: Algorithm,
    /// The expected hash, already normalised. `None` is a calculation.
    pub expected: Option<String>,
    pub download_id: Option<u64>,
    pub total: u64,
}

/// The progress of a running check, as the window reads it.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub job: u64,
    pub bytes: u64,
    pub total: u64,
    /// The download the file belongs to, so a completion window shows only
    /// the progress of its own file.
    pub download_id: Option<u64>,
}

/// A check that was stopped.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stopped {
    pub job: u64,
}

/// What a finished check found, and which check it was. The job number lets a
/// window tell its own result from one another window started.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Finished {
    pub job: u64,
    pub report: VerificationReport,
}

/// Check what the window asked for before a job is started.
///
/// The file must be there and must be a file; the algorithm is the reader's
/// choice or, when they did not make one, the one the expected hash's length
/// names, falling back to SHA-256 for a calculation. An expected hash is
/// normalised here, so the read never starts on a hash it cannot compare.
pub fn prepare(
    path: &str,
    algorithm: Option<&str>,
    expected: Option<&str>,
    download_id: Option<u64>,
) -> Result<Request, String> {
    let path = path.trim();
    if path.is_empty() {
        return Err("Choose a file to check.".to_string());
    }
    let file = PathBuf::from(path);
    let metadata = std::fs::metadata(&file).map_err(|_| {
        "The file is not there. It may have been moved, renamed or deleted.".to_string()
    })?;
    if metadata.is_dir() {
        return Err("That is a folder. Choose a file.".to_string());
    }

    let expected = expected
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(str::to_string);

    let named = algorithm.unwrap_or("auto").trim();
    let algorithm = if named.is_empty() || named.eq_ignore_ascii_case("auto") {
        expected
            .as_deref()
            .and_then(algorithm_for_hash)
            .unwrap_or(Algorithm::Sha256)
    } else {
        Algorithm::parse(named)
            .ok_or_else(|| format!("{named} is not a checksum this build knows."))?
    };

    let expected = match expected {
        Some(text) => Some(
            checksum::normalise(&text, algorithm)
                .map_err(|error| explain(error, algorithm))?,
        ),
        None => None,
    };

    Ok(Request {
        path: file,
        algorithm,
        expected,
        download_id,
        total: metadata.len(),
    })
}

/// The algorithm a copied hash names by its length.
fn algorithm_for_hash(text: &str) -> Option<Algorithm> {
    let digits = text.chars().filter(char::is_ascii_hexdigit).count();
    if digits % 2 != 0 {
        return None;
    }
    checksum::algorithm_for_length(digits / 2)
}

/// The engine's refusal in words the window can show beside the field.
fn explain(error: checksum::Error, algorithm: Algorithm) -> String {
    match error {
        checksum::Error::Length { found: 0, .. } => format!(
            "Paste the {} hash the publisher gave, or leave the field empty to only calculate one.",
            algorithm.name()
        ),
        checksum::Error::Length { expected, found } => format!(
            "A {} hash has {expected} hex digits; this one has {found}.",
            algorithm.name()
        ),
        other => other.to_string(),
    }
}

/// Run a check off the window's thread and tell every window what it found.
///
/// The job number is returned at once, so the page can show a bar and offer
/// Stop before the first piece has been read.
pub fn spawn(app: &AppHandle, request: Request) -> u64 {
    let (job, cancelled) = app.state::<Verifier>().begin();
    let total = request.total;
    let download_id = request.download_id;
    let _ = app.emit(
        PROGRESS_EVENT,
        Progress {
            job,
            bytes: 0,
            total,
            download_id,
        },
    );
    let app_for_task = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let found = run(job, &request, &cancelled, &app_for_task);
        let verifier = app_for_task.state::<Verifier>();
        verifier.finish(job);
        match found {
            Some(report) => {
                verifier.record(&report);
                let _ = app_for_task.emit(DONE_EVENT, Finished { job, report });
            }
            None => {
                let _ = app_for_task.emit(STOPPED_EVENT, Stopped { job });
            }
        }
    });
    job
}

/// Read one file through the hasher. `None` means the check was stopped.
fn run(
    job: u64,
    request: &Request,
    cancelled: &Arc<AtomicBool>,
    app: &AppHandle,
) -> Option<VerificationReport> {
    let started = Instant::now();
    let mut last = Instant::now()
        .checked_sub(EMIT_INTERVAL)
        .unwrap_or_else(Instant::now);
    let mut report_progress = |progress: checksum::Progress| {
        if last.elapsed() >= EMIT_INTERVAL {
            last = Instant::now();
            let _ = app.emit(
                PROGRESS_EVENT,
                Progress {
                    job,
                    bytes: progress.bytes,
                    total: progress.total,
                    download_id: request.download_id,
                },
            );
        }
    };
    let hash = checksum::hash_file_reported(
        &request.path,
        request.algorithm,
        &|| cancelled.load(Ordering::SeqCst),
        &mut report_progress,
    );
    let elapsed_ms = started.elapsed().as_millis().min(u128::from(u64::MAX)) as u64;
    let path = request.path.to_string_lossy().to_string();
    let file_name = VerificationReport::file_name_of(&path);

    match hash {
        Ok(actual) => {
            let status = match request.expected.as_deref() {
                None => VerificationStatus::Calculated,
                Some(expected) if expected == actual => VerificationStatus::Verified,
                Some(_) => VerificationStatus::Mismatch,
            };
            Some(VerificationReport {
                algorithm: request.algorithm.name().to_string(),
                status,
                expected: request.expected.clone(),
                actual: Some(actual),
                path,
                file_name,
                size: request.total,
                checked_at: now_millis(),
                elapsed_ms,
                download_id: request.download_id,
                message: None,
            })
        }
        Err(checksum::Error::Cancelled) => None,
        Err(error) => Some(VerificationReport::failed(
            &path,
            request.algorithm,
            error.to_string(),
            request.download_id,
            request.total,
        )),
    }
}

/// A request for a file that is no longer on disk, so the window can say so
/// rather than showing nothing.
pub fn missing(path: &str, download_id: Option<u64>) -> VerificationReport {
    VerificationReport::failed(
        path,
        Algorithm::Sha256,
        "The file is not there. It may have been moved, renamed or deleted.".to_string(),
        download_id,
        0,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn a_file_with(contents: &[u8]) -> PathBuf {
        static COUNT: std::sync::atomic::AtomicUsize =
            std::sync::atomic::AtomicUsize::new(0);
        let path = std::env::temp_dir().join(format!(
            "bdm-verify-job-{}-{}",
            std::process::id(),
            COUNT.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::write(&path, contents).expect("the file is written");
        path
    }

    const FOX_SHA256: &str = "d7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592";

    #[test]
    fn a_pasted_hash_decides_the_algorithm() {
        let path = a_file_with(b"The quick brown fox jumps over the lazy dog");
        let request = prepare(
            &path.to_string_lossy(),
            None,
            Some(FOX_SHA256),
            None,
        )
        .expect("a request");
        assert_eq!(request.algorithm, Algorithm::Sha256);
        assert_eq!(request.expected.as_deref(), Some(FOX_SHA256));
        let _ = std::fs::remove_file(path);

        let md5 = "d41d8cd98f00b204e9800998ecf8427e";
        assert_eq!(algorithm_for_hash(md5), Some(Algorithm::Md5));
        assert_eq!(algorithm_for_hash("not a hash"), None);
    }

    #[test]
    fn a_named_algorithm_wins_and_measures_the_hash() {
        let path = a_file_with(b"x");
        let error = prepare(&path.to_string_lossy(), Some("SHA-256"), Some(&"0".repeat(32)), None)
            .expect_err("the hash is too short");
        assert!(error.contains("64"), "{error}");
        assert!(prepare(&path.to_string_lossy(), Some("sha3"), None, None).is_err());
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn a_file_that_is_not_there_is_refused_with_words() {
        let error = prepare("C:\\no\\such\\file.bin", None, None, Some(3))
            .expect_err("the file is not there");
        assert!(error.contains("not there"), "{error}");
        assert!(prepare("   ", None, None, None).is_err());
        assert!(
            prepare(&std::env::temp_dir().to_string_lossy(), None, None, None)
                .expect_err("a folder")
                .contains("folder")
        );
    }

    #[test]
    fn a_calculation_has_no_expected_hash() {
        let path = a_file_with(b"abc");
        let request = prepare(&path.to_string_lossy(), None, Some("   "), None)
            .expect("a request");
        assert!(request.expected.is_none());
        assert_eq!(request.algorithm, Algorithm::Sha256, "the safe default");
        assert_eq!(request.total, 3);
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn a_missing_file_gets_a_failed_report() {
        let report = missing("C:\\gone.bin", Some(9));
        assert_eq!(report.status, VerificationStatus::Failed);
        assert_eq!(report.download_id, Some(9));
        assert!(report.message.expect("a reason").contains("not there"));
    }
}
