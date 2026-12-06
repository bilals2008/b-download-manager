//! What a check found, in the four states the window draws differently.

use std::time::{SystemTime, UNIX_EPOCH};

use idm_core::checksum::Algorithm;

/// The outcome of one check.
///
/// A calculated hash is not a verification: the file was hashed and there was
/// nothing to compare it with, so the window says exactly that.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum VerificationStatus {
    /// The file's hash is the expected one.
    Verified,
    /// A hash was expected, and the file has another one.
    Mismatch,
    /// The file was hashed; no hash was expected.
    Calculated,
    /// The check could not be completed.
    Failed,
}

/// What one check found, as the window and the history keep it.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VerificationReport {
    /// The algorithm that was used, named the way the window prints it.
    pub algorithm: String,
    pub status: VerificationStatus,
    /// The expected hash, normalised, when one was given.
    #[serde(default)]
    pub expected: Option<String>,
    /// The hash the file has. Absent when the check failed before finishing.
    #[serde(default)]
    pub actual: Option<String>,
    /// The full path of the file that was checked.
    pub path: String,
    /// The name the window shows for it.
    pub file_name: String,
    /// The size of the file in bytes.
    #[serde(default)]
    pub size: u64,
    /// When the check finished, in milliseconds since the Unix epoch.
    #[serde(default)]
    pub checked_at: u64,
    /// How long the read took.
    #[serde(default)]
    pub elapsed_ms: u64,
    /// The download the file belongs to, when it is one from the list.
    #[serde(default)]
    pub download_id: Option<u64>,
    /// Why the check failed, in words, when it did.
    #[serde(default)]
    pub message: Option<String>,
}

impl VerificationReport {
    /// A check that could not be completed: the file was gone, locked, or
    /// changed while it was read.
    pub fn failed(
        path: &str,
        algorithm: Algorithm,
        message: String,
        download_id: Option<u64>,
        size: u64,
    ) -> VerificationReport {
        VerificationReport {
            algorithm: algorithm.name().to_string(),
            status: VerificationStatus::Failed,
            expected: None,
            actual: None,
            path: path.to_string(),
            file_name: Self::file_name_of(path),
            size,
            checked_at: now_millis(),
            elapsed_ms: 0,
            download_id,
            message: Some(message),
        }
    }

    /// The name of the file in a path, for the row of a result.
    pub fn file_name_of(path: &str) -> String {
        path.rsplit(['/', '\\'])
            .next()
            .filter(|name| !name.is_empty())
            .unwrap_or(path)
            .to_string()
    }
}

/// The clock as the history keeps it: milliseconds since the Unix epoch.
pub fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_millis().min(u128::from(u64::MAX)) as u64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_four_outcomes_are_named_for_the_window() {
        assert_eq!(
            serde_json::to_string(&VerificationStatus::Verified).expect("json"),
            "\"verified\""
        );
        assert_eq!(
            serde_json::to_string(&VerificationStatus::Mismatch).expect("json"),
            "\"mismatch\""
        );
        assert_eq!(
            serde_json::to_string(&VerificationStatus::Calculated).expect("json"),
            "\"calculated\""
        );
        assert_eq!(
            serde_json::to_string(&VerificationStatus::Failed).expect("json"),
            "\"failed\""
        );
    }

    #[test]
    fn a_path_gives_its_file_name() {
        assert_eq!(
            VerificationReport::file_name_of("C:\\Downloads\\a.bin"),
            "a.bin"
        );
        assert_eq!(VerificationReport::file_name_of("/tmp/a.bin"), "a.bin");
        assert_eq!(VerificationReport::file_name_of("a.bin"), "a.bin");
    }

    #[test]
    fn a_report_reads_back_from_the_history() {
        let report = VerificationReport {
            algorithm: "SHA-256".to_string(),
            status: VerificationStatus::Calculated,
            expected: None,
            actual: Some("ab".repeat(32)),
            path: "C:\\a.bin".to_string(),
            file_name: "a.bin".to_string(),
            size: 3,
            checked_at: 10,
            elapsed_ms: 1,
            download_id: Some(4),
            message: None,
        };
        let json = serde_json::to_string(&report).expect("json");
        let read: VerificationReport = serde_json::from_str(&json).expect("a report");
        assert_eq!(read, report);
        assert!(json.contains("\"status\":\"calculated\""));
    }
}
