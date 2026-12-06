//! The queue side of a video job.
//!
//! A job picked in a playlist is registered before its page is read, put in
//! the download queue under the negative row id the window draws it with, and
//! started by the scheduler in its turn. Every move in or out of the order
//! goes through this module, so the download list, the queue panel and the
//! Scheduler cannot disagree about what is queued.

use std::time::Duration;

use tauri::{AppHandle, Manager};

use crate::queue::{media_row, Queue};
use crate::state::AppState;

use super::MediaState;

/// How long a queued video may take to have its page read before the slot is
/// given back with a message. The panel's own wait is the same length.
const READY_TIMEOUT: Duration = Duration::from_secs(90);
/// How often the waiting task looks at the job.
const POLL: Duration = Duration::from_millis(300);

/// Put one job in the queue and let the scheduler take it if it is running.
pub fn enqueue(app: &AppHandle, state: &AppState, job: u64) {
    enqueue_quiet(state, job);
    state.save_queue();
    state.save_media_index();
    state.queue().announce(app);
    Queue::try_start_next(app, state);
}

/// Put one job in the queue without waking the scheduler.
///
/// A playlist registers every chosen video first and wakes the scheduler once,
/// so a long list does not start its first three while the rest are still
/// being registered.
pub fn enqueue_quiet(state: &AppState, job: u64) {
    let Some(current) = state.media_job(job) else {
        return;
    };
    // A row that is already downloading, or has its file, has nothing to wait
    // for; queueing it again would leave a row in the order that never starts.
    if current.downloading || current.done {
        return;
    }
    state.update_media_job(job, |job| job.queued = true);
    state.queue().enqueue(media_row(job));
}

/// Start a row by hand while its page is still being read.
///
/// A queued video waits its turn in the order with its page still being
/// read, and Resume on that row used to be refused with "the manifest has not
/// been read yet": the click did nothing, while Start Queue on the same row
/// worked because it waits. A resume by hand leaves the order and begins the
/// moment the qualities arrive, which is what the button promises.
pub fn resume_when_ready(app: &AppHandle, state: &AppState, job: u64) {
    state.update_media_job(job, |job| {
        // The row says so at once, so Resume does not read as a button that
        // silently did nothing while the page is still being read.
        job.stage = Some("Starting".to_string());
    });
    state.save_media_index();
    start(app, state, job);
    state.queue().announce(app);
}

/// Wake the scheduler after a batch of `enqueue_quiet` calls.
pub fn wake(app: &AppHandle, state: &AppState) {
    state.save_queue();
    state.save_media_index();
    state.queue().announce(app);
    Queue::try_start_next(app, state);
}

/// Take a job out of the queue. It keeps the bytes it already received.
///
/// A job that never started leaves the queue as a suggestion that was never a
/// download: it has no file and no bytes, so it is not drawn as a paused row.
pub fn dequeue(app: &AppHandle, state: &AppState, job: u64) {
    state.queue().dequeue(media_row(job));
    state.update_media_job(job, |job| {
        job.queued = false;
        if job.request.is_none() && !job.done {
            job.stage = Some("Stopped".to_string());
        }
    });
    state.save_queue();
    state.save_media_index();
    state.queue().announce(app);
    Queue::try_start_next(app, state);
}

/// The queue starts one job: wait for its page, then start or continue it.
///
/// The slot the scheduler claimed is only given back when the job cannot start
/// at all; a job that starts keeps it until its run ends.
pub fn start(app: &AppHandle, state: &AppState, job: u64) {
    let Some(epoch) = state.media_job(job).map(|job| job.epoch) else {
        // The row left the list between the plan and the start: drop it from
        // the order and give the slot back to the next row.
        state.queue().dequeue(media_row(job));
        state.save_queue();
        state.queue().announce(app);
        Queue::try_start_next(app, state);
        return;
    };
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let state = app.state::<AppState>();
        match start_when_ready(&app, &state, job, epoch).await {
            Ok(()) => {}
            Err(message) => {
                // A row that was stopped while it waited has nothing to say:
                // its epoch no longer matches, and a newer request owns it.
                if !state.media_job(job).is_some_and(|job| job.epoch == epoch) {
                    return;
                }
                state.update_media_job_epoch(job, epoch, |job| {
                    job.downloading = false;
                    job.error = Some(message);
                    job.stage = Some("Failed".to_string());
                });
                state.save_media_index();
                finished(&app, job, epoch);
            }
        }
    });
}

/// Wait for the manifest, then start the download the queue claimed.
async fn start_when_ready(
    app: &AppHandle,
    state: &AppState,
    job: u64,
    epoch: u64,
) -> Result<(), String> {
    let deadline = tokio::time::Instant::now() + READY_TIMEOUT;
    loop {
        let current = state
            .media_job(job)
            .ok_or_else(|| "the video is gone".to_string())?;
        // A Stop Queue, a hand Stop or a Resume landed while this waited: the
        // newer request owns the row now.
        if current.epoch != epoch || current.downloading {
            return Ok(());
        }
        match current.state {
            MediaState::Ready => break,
            MediaState::Failed => {
                return Err(current
                    .error
                    .unwrap_or_else(|| "the video could not be read".to_string()));
            }
            MediaState::Parsing => {}
        }
        if tokio::time::Instant::now() >= deadline {
            return Err("the video took too long to read".to_string());
        }
        tokio::time::sleep(POLL).await;
    }

    let current = state
        .media_job(job)
        .ok_or_else(|| "the video is gone".to_string())?;
    if current.epoch != epoch {
        return Ok(());
    }
    // A job that was stopped before continues the file it already started;
    // one that never started picks its quality and begins.
    if current.request.is_some()
        && current.dest.is_some()
        && current.work_dir.is_some()
        && current.delivery.is_some()
    {
        super::download::resume(app, &current).map(|_| ())
    } else {
        super::playlist::start_planned(app, &current).map(|_| ())
    }
}

/// Hold a running job where it is, keeping its row in the order.
///
/// This is what Stop Queue does: the bytes stay, the row waits, and Start
/// Queue continues it. The run that was going is told to stop and its epoch is
/// moved on, so its last writes cannot land on the row that replaced it.
pub fn hold(app: &AppHandle, state: &AppState, job: u64) {
    let current = state.media_job(job);
    let control = current.as_ref().and_then(|job| job.control.clone());
    let dest = current.and_then(|job| job.dest);
    state.update_media_job(job, |job| {
        job.epoch += 1;
        job.downloading = false;
        job.stage = Some("Stopped".to_string());
    });
    if let Some(control) = control {
        control.cancel();
    }
    // A join that is already writing is stopped as well; the tracks on disk
    // stay, so the next run continues from them.
    if let Some(dest) = dest {
        super::mux::cancel(std::path::Path::new(&dest));
    }
    state.save_media_index();
    let _ = app;
}

/// Stop a job by hand: this also takes it out of the queue.
pub fn cancel(app: &AppHandle, state: &AppState, job: u64) {
    if state.media_job(job).is_some_and(|job| job.queued) {
        dequeue(app, state, job);
    }
    hold(app, state, job);
}

/// Settle the queue after a job's run ends.
///
/// The row leaves the order when it finished, or when the queue is running and
/// the attempt failed; a failure then stays a row with a message instead of a
/// retry loop. When the queue is stopped, the row waits for the next Start
/// Queue.
pub fn finished(app: &AppHandle, job: u64, epoch: u64) {
    let state = app.state::<AppState>();
    // A run that a newer one replaced has nothing to settle: the newer run
    // owns the row and the slot.
    if state.media_job(job).is_some_and(|job| job.epoch != epoch) {
        return;
    }
    if !state.queue().on_finished(media_row(job)) {
        // A row the reader started by hand holds no slot, but the rows it left
        // in the order still wait: the next one takes the free room now
        // instead of at the next queue-managed run.
        state.save_media_index();
        state.queue().announce(app);
        Queue::try_start_next(app, &state);
        return;
    }
    let leave = match state.media_job(job) {
        Some(job) if job.downloading => false,
        Some(job) if job.done => true,
        Some(_) => state.queue().is_active(),
        None => true,
    };
    if leave {
        state.queue().dequeue(media_row(job));
        state.update_media_job(job, |job| job.queued = false);
    }
    let drained = state.queue().settle_drained();
    state.save_queue();
    state.save_media_index();
    state.queue().announce(app);
    Queue::try_start_next(app, &state);
    if drained {
        crate::schedule::queue_finished(app, &state);
    }
}

/// Forget the queue row of a job that is leaving the list.
pub fn forget(app: &AppHandle, state: &AppState, job: u64) {
    state.queue().dequeue(media_row(job));
    state.save_queue();
    state.queue().announce(app);
}
