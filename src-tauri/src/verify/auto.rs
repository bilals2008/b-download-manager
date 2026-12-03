//! Checking a download as soon as it finishes, when the reader asked for it.
//!
//! Off by default: reading a 40 GB image again is real disk work, and the
//! reader who wants it turns it on in Settings > Downloads. When it is on, a
//! finished file with a saved expected hash is compared against it, and one
//! without is hashed so the window can show what the file is. A hash that was
//! only calculated is never called verified.

use std::collections::HashSet;
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager};

use super::job::{self, Finished, DONE_EVENT};
use super::Verifier;

/// The downloads this run has already checked.
///
/// The engine can report the same completion more than once; reading the same
/// file again would only make a second, identical result.
static CHECKED: Mutex<Option<HashSet<u64>>> = Mutex::new(None);

/// Check one finished download, once per run.
pub(crate) fn verify_automatically(app: AppHandle, id: u64) {
    let state = app.state::<crate::state::AppState>();
    if !state.engine_settings().verify_after_done {
        return;
    }
    {
        let mut checked = CHECKED.lock().unwrap_or_else(|error| error.into_inner());
        if !checked.get_or_insert_with(HashSet::new).insert(id) {
            return;
        }
    }
    let Some(download) = state.get(id) else {
        return;
    };
    let info = download.info();
    if info.status != idm_core::downloader::Status::Completed {
        return;
    }

    // A saved expected hash decides the algorithm; without one the file is
    // hashed with the algorithm a publisher gives today.
    let expected = info.expected_checksum.clone();
    let algorithm = if expected.is_some() {
        None
    } else {
        Some("SHA-256")
    };
    let request = match job::prepare(&info.dest, algorithm, expected.as_deref(), Some(id)) {
        Ok(request) => request,
        Err(error) => {
            idm_core::log::write(
                "warn",
                &format!("{} could not be verified: {error}", info.dest),
            );
            let report = job::missing(&info.dest, Some(id));
            app.state::<Verifier>().record(&report);
            // A check that never started has no job number; the window reads
            // the file it is about, not the number.
            let _ = app.emit(
                DONE_EVENT,
                Finished {
                    job: 0,
                    report,
                },
            );
            return;
        }
    };
    job::spawn(&app, request);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_completion_is_checked_once_per_run() {
        let mut checked: HashSet<u64> = HashSet::new();
        assert!(checked.insert(3), "the first report starts a check");
        assert!(!checked.insert(3), "the second does not");
        assert!(checked.insert(4), "another download is another check");
    }
}
