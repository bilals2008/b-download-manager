//! The download queue scheduler.
//!
//! A download parked with `queue: true` waits here until `start_queue` is
//! called. The scheduler starts queued downloads in order, up to
//! `max_simultaneous` at a time, and starts the next one whenever a
//! queue-managed download finishes. A download started directly by the user
//! (not through the queue) never counts against the limit.
//!
//! The order holds two kinds of row: an engine download, named by its own id,
//! and a video job, named by the negative row id the window already draws it
//! under ([`media_row`]). One order and one running set mean the download
//! list, the queue panel and the Scheduler all read the same queue.
//!
//! The queue holds only data — the order of waiting rows, the set of rows it
//! currently has running, the simultaneous limit, and whether it is active.
//! Starting and holding is orchestrated through `crate::actions` and
//! `crate::video::queued`, so the queue never duplicates the resume logic.

use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Mutex;

use tauri::{AppHandle, Emitter};

use idm_core::downloader::Status;

use crate::actions;
use crate::state::AppState;
use crate::video::MediaJob;

/// The event the queue sends when its order, its running set or its limit
/// changes, so a queue panel follows the scheduler without polling.
pub const UPDATE_EVENT: &str = "queue://update";

/// The row id a media job has in the window's list.
///
/// The download store draws a video job above the engine's own ids with this
/// same base, so the queue can name a video row without a second order and
/// the panel can resolve every id it is given.
pub const MEDIA_ROW_BASE: i64 = -1_000_000_000;

/// The queue row of a video job.
pub fn media_row(job: u64) -> i64 {
    MEDIA_ROW_BASE + job as i64
}

/// The video job a negative row id names, if it names one.
pub fn media_job_of(row: i64) -> Option<u64> {
    (row < 0 && row > MEDIA_ROW_BASE).then(|| (row - MEDIA_ROW_BASE) as u64)
}

/// What a row in the order is doing right now.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Slot {
    /// The row can start now.
    Ready,
    /// The row is transferring already.
    Running,
    /// Nothing is left to start.
    Finished,
}

impl Slot {
    /// The slot an engine download is in. A stopped or failed row is started
    /// again on purpose: Start Queue is the reader's second chance.
    pub fn of_download(status: Status) -> Self {
        match status {
            Status::Running => Slot::Running,
            Status::Completed => Slot::Finished,
            _ => Slot::Ready,
        }
    }

    /// The slot a video job is in. A job that was held by Stop Queue is ready:
    /// Start Queue picks it up from the bytes it already has.
    pub fn of_media(job: &MediaJob) -> Self {
        if job.downloading {
            Slot::Running
        } else if job.done {
            Slot::Finished
        } else {
            Slot::Ready
        }
    }
}

/// A snapshot of the queue for the UI.
#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QueueSnapshot {
    /// Row IDs waiting to run, highest priority first. A negative id is a
    /// video job ([`media_row`]).
    pub order: Vec<i64>,
    /// Row IDs the queue currently has running.
    pub running: Vec<i64>,
    /// Maximum simultaneous downloads the queue may start.
    pub max_simultaneous: u32,
    /// Whether `start_queue` has been activated.
    pub active: bool,
}

/// The scheduler. All fields are interior-mutable so the Tauri state wrapper
/// can hold one instance for the whole application.
pub struct Queue {
    /// Row IDs waiting to run, highest priority first.
    order: Mutex<Vec<i64>>,
    /// Row IDs the queue currently has running.
    running: Mutex<HashSet<i64>>,
    /// Maximum simultaneous downloads the queue may start.
    max_simultaneous: AtomicU32,
    /// Whether `start_queue` has been activated.
    active: AtomicBool,
}

impl Default for Queue {
    fn default() -> Self {
        Self {
            order: Mutex::new(Vec::new()),
            running: Mutex::new(HashSet::new()),
            max_simultaneous: AtomicU32::new(3),
            active: AtomicBool::new(false),
        }
    }
}

impl Queue {
    /// Park a row in the queue. A row already queued is left alone.
    pub fn enqueue(&self, row: i64) {
        let mut order = self.order.lock().expect("queue order lock poisoned");
        if !order.contains(&row) {
            order.push(row);
        }
    }

    /// Take a row out of the queue. A running row is removed from the running
    /// set too, so a replacement can start.
    pub fn dequeue(&self, row: i64) {
        let mut order = self.order.lock().expect("queue order lock poisoned");
        order.retain(|&x| x != row);
        drop(order);
        let mut running = self.running.lock().expect("queue running lock poisoned");
        running.remove(&row);
    }

    /// Move a queued row to a new position (0 = first). Returns an error when
    /// the row is not queued or the position is out of range.
    pub fn reorder(&self, row: i64, new_position: usize) -> Result<(), String> {
        let mut order = self.order.lock().expect("queue order lock poisoned");
        let idx = order
            .iter()
            .position(|&x| x == row)
            .ok_or_else(|| "this download is not in the queue".to_string())?;
        if new_position >= order.len() {
            return Err("the position is past the end of the queue".to_string());
        }
        order.remove(idx);
        order.insert(new_position, row);
        Ok(())
    }

    /// Set the maximum number of simultaneous downloads the queue may start.
    pub fn set_max_simultaneous(&self, n: u32) {
        // A queue that may start nothing would never move; eight at a time is
        // as many as one reader can usefully watch.
        self.max_simultaneous.store(n.clamp(1, 8), Ordering::SeqCst);
    }

    pub fn max_simultaneous(&self) -> u32 {
        self.max_simultaneous.load(Ordering::SeqCst)
    }

    /// Activate or deactivate the queue.
    pub fn set_active(&self, active: bool) {
        self.active.store(active, Ordering::SeqCst);
    }

    pub fn is_active(&self) -> bool {
        self.active.load(Ordering::SeqCst)
    }

    /// Replace the waiting order, used when restoring from saved preferences.
    pub(crate) fn set_order(&self, order: Vec<i64>) {
        *self.order.lock().expect("queue order lock poisoned") = order;
    }

    /// Whether a row is currently running because the queue started it.
    ///
    /// Only the tests ask this: the scheduler reads the running set under the
    /// same lock it plans with, and a second lock there would deadlock.
    #[cfg(test)]
    pub fn is_running_via_queue(&self, row: i64) -> bool {
        self.running
            .lock()
            .expect("queue running lock poisoned")
            .contains(&row)
    }

    /// A snapshot for the UI.
    pub fn snapshot(&self) -> QueueSnapshot {
        let order = self
            .order
            .lock()
            .expect("queue order lock poisoned")
            .clone();
        let mut running: Vec<i64> = self
            .running
            .lock()
            .expect("queue running lock poisoned")
            .iter()
            .copied()
            .collect();
        running.sort_unstable();
        QueueSnapshot {
            order,
            running,
            max_simultaneous: self.max_simultaneous(),
            active: self.is_active(),
        }
    }

    /// Record that a queue-managed row has finished. Returns `true` when the
    /// row was being run by the queue, so the caller knows whether to try
    /// starting the next one.
    pub fn on_finished(&self, row: i64) -> bool {
        let mut running = self.running.lock().expect("queue running lock poisoned");
        running.remove(&row)
    }

    /// Activate the queue and start queued rows up to the limit.
    pub fn start_queue(&self, app: &AppHandle, state: &AppState) {
        self.set_active(true);
        Self::try_start_next(app, state);
    }

    /// Deactivate the queue and hold every row it owns.
    ///
    /// Every row in the order that is transferring is held, not only the ones
    /// the scheduler spawned: a row the reader resumed by hand while it waited
    /// belongs to the queue just as much, and a Stop Queue that skipped it was
    /// a Stop Queue that did nothing.
    ///
    /// The rows stay in the waiting order, so Start Queue picks them up again;
    /// only the running set is emptied here, because no task of the queue is
    /// left running.
    pub fn stop_queue(&self, app: &AppHandle, state: &AppState) {
        self.set_active(false);
        let mut stopping: Vec<i64> = self
            .running
            .lock()
            .expect("queue running lock poisoned")
            .drain()
            .collect();
        for row in self.snapshot().order {
            if stopping.contains(&row) {
                continue;
            }
            let busy = match media_job_of(row) {
                Some(job) => state
                    .media_job(job)
                    .is_some_and(|job| job.downloading),
                None => state.get(row as u64).is_some_and(|download| {
                    download.is_running() || download.status() == Status::Running
                }),
            };
            if busy {
                stopping.push(row);
            }
        }
        // `hold`, not `pause`: a pause by hand takes the row out of the order,
        // and these rows have to be waiting for the next Start Queue.
        for row in stopping {
            match media_job_of(row) {
                Some(job) => crate::video::queued::hold(app, state, job),
                None => {
                    let _ = actions::hold(app, state, row as u64);
                }
            }
        }
    }

    /// The rows the queue would start next, in order, given what each waiting
    /// row is doing now.
    ///
    /// Pure, so the decisions are tested without a window, an engine or a
    /// file: the order decides, the running set takes the slots, and a row
    /// that is running or finished is skipped.
    pub(crate) fn next_to_start(&self, slots: &[(i64, Slot)], max: u32) -> Vec<i64> {
        let order = self
            .order
            .lock()
            .expect("queue order lock poisoned")
            .clone();
        let running = self.running.lock().expect("queue running lock poisoned");
        let mut count = running.len() as u32;
        let mut chosen = Vec::new();
        for row in order {
            if count >= max {
                break;
            }
            if running.contains(&row) {
                continue;
            }
            let Some((_, slot)) = slots.iter().find(|(id, _)| *id == row) else {
                continue;
            };
            if *slot != Slot::Ready {
                continue;
            }
            chosen.push(row);
            count += 1;
        }
        chosen
    }

    /// Start the next queued rows, up to the simultaneous limit.
    ///
    /// A row that is already running (by the queue or directly) does not take
    /// a slot. A row that is not in a startable state is skipped.
    pub(crate) fn try_start_next(app: &AppHandle, state: &AppState) {
        let queue = state.queue();
        if !queue.is_active() {
            return;
        }

        let order = queue
            .order
            .lock()
            .expect("queue order lock poisoned")
            .clone();
        let slots: Vec<(i64, Slot)> = order
            .iter()
            .filter_map(|row| match media_job_of(*row) {
                Some(job) => state.media_job(job).map(|job| (*row, Slot::of_media(&job))),
                None => state
                    .get(*row as u64)
                    .map(|download| (*row, Slot::of_download(download.status()))),
            })
            .collect();
        let chosen = queue.next_to_start(&slots, queue.max_simultaneous());

        let mut started = 0u32;
        for row in chosen {
            // Claim the slot before spawning, so a concurrent stop cannot
            // start two downloads for one slot or go past the limit.
            {
                let mut running = queue.running.lock().expect("queue running lock poisoned");
                if running.len() as u32 >= queue.max_simultaneous() || !running.insert(row) {
                    continue;
                }
            }
            started += 1;
            match media_job_of(row) {
                // A video job is resolved and started on its own task; it
                // reports back through `video::queued::on_finished`.
                Some(job) => crate::video::queued::start(app, state, job),
                None => {
                    if actions::resume(app, state, row as u64, true).is_err() {
                        queue
                            .running
                            .lock()
                            .expect("queue running lock poisoned")
                            .remove(&row);
                        started -= 1;
                    }
                }
            }
        }
        if started > 0 {
            state.save_queue();
            queue.announce(app);
        }
    }

    /// Deactivate a queue that has nothing left to run, and say whether it did.
    ///
    /// Both the engine and the video path call this when one of their rows
    /// ends, so the panel stops offering Stop for a queue that is not moving.
    pub fn settle_drained(&self) -> bool {
        if !self.is_active() {
            return false;
        }
        let snapshot = self.snapshot();
        if !snapshot.order.is_empty() || !snapshot.running.is_empty() {
            return false;
        }
        self.set_active(false);
        true
    }

    /// Tell every window what the queue looks like now.
    pub fn announce(&self, app: &AppHandle) {
        let _ = app.emit(UPDATE_EVENT, self.snapshot());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_queue() -> Queue {
        Queue::default()
    }

    #[test]
    fn a_video_job_has_a_negative_row_and_keeps_its_own_id() {
        let row = media_row(7);
        assert!(row < 0);
        assert_eq!(media_job_of(row), Some(7));
        assert_eq!(media_job_of(3), None, "an engine id is not a video row");
        assert_eq!(media_job_of(MEDIA_ROW_BASE), None);
    }

    #[test]
    fn enqueue_keeps_insertion_order_and_skips_duplicates() {
        let q = make_queue();
        q.enqueue(1);
        q.enqueue(2);
        q.enqueue(1);
        assert_eq!(q.snapshot().order, vec![1, 2]);
    }

    #[test]
    fn dequeue_removes_from_order_and_running() {
        let q = make_queue();
        q.enqueue(1);
        q.enqueue(2);
        q.running.lock().unwrap().insert(1);
        q.dequeue(1);
        assert_eq!(q.snapshot().order, vec![2]);
        assert!(!q.is_running_via_queue(1));
    }

    #[test]
    fn reorder_moves_a_download() {
        let q = make_queue();
        q.enqueue(1);
        q.enqueue(2);
        q.enqueue(3);
        q.reorder(3, 0).expect("a move");
        assert_eq!(q.snapshot().order, vec![3, 1, 2]);
    }

    #[test]
    fn reorder_out_of_range_is_an_error() {
        let q = make_queue();
        q.enqueue(1);
        assert!(q.reorder(1, 5).is_err());
    }

    #[test]
    fn reorder_unknown_is_an_error() {
        let q = make_queue();
        assert!(q.reorder(99, 0).is_err());
    }

    #[test]
    fn max_simultaneous_defaults_to_three() {
        let q = make_queue();
        assert_eq!(q.max_simultaneous(), 3);
    }

    #[test]
    fn start_queue_activates() {
        let q = make_queue();
        assert!(!q.is_active());
        q.set_active(true);
        assert!(q.is_active());
    }

    #[test]
    fn on_finished_removes_from_running() {
        let q = make_queue();
        q.running.lock().unwrap().insert(7);
        assert!(q.on_finished(7));
        assert!(!q.on_finished(7)); // not there any more
        assert!(!q.is_running_via_queue(7));
    }

    #[test]
    fn max_simultaneous_can_be_raised_and_lowered() {
        let q = make_queue();
        q.set_max_simultaneous(1);
        assert_eq!(q.max_simultaneous(), 1);
        q.set_max_simultaneous(8);
        assert_eq!(q.max_simultaneous(), 8);
        q.set_max_simultaneous(0);
        assert_eq!(q.max_simultaneous(), 1, "never below one");
        q.set_max_simultaneous(99);
        assert_eq!(q.max_simultaneous(), 8, "never more than eight");
    }

    #[test]
    fn the_plan_follows_the_order_and_stops_at_the_limit() {
        let q = make_queue();
        q.enqueue(1);
        q.enqueue(2);
        q.enqueue(3);
        let slots = [(1, Slot::Ready), (2, Slot::Ready), (3, Slot::Ready)];
        assert_eq!(q.next_to_start(&slots, 3), vec![1, 2, 3]);
        assert_eq!(q.next_to_start(&slots, 2), vec![1, 2]);
    }

    #[test]
    fn the_plan_skips_rows_that_are_running_or_finished() {
        let q = make_queue();
        q.enqueue(1);
        q.enqueue(2);
        q.enqueue(3);
        q.running.lock().unwrap().insert(1);
        let slots = [(1, Slot::Running), (2, Slot::Finished), (3, Slot::Ready)];
        assert_eq!(q.next_to_start(&slots, 3), vec![3]);
    }

    #[test]
    fn a_failed_or_stopped_row_is_offered_again() {
        let q = make_queue();
        q.enqueue(1);
        q.enqueue(2);
        let slots = [
            (1, Slot::of_download(Status::Cancelled)),
            (2, Slot::of_download(Status::Failed)),
        ];
        assert_eq!(q.next_to_start(&slots, 3), vec![1, 2]);
    }

    #[test]
    fn a_video_row_is_planned_beside_a_download() {
        let q = make_queue();
        q.enqueue(1);
        q.enqueue(media_row(4));
        let slots = [(1, Slot::Ready), (media_row(4), Slot::Ready)];
        assert_eq!(q.next_to_start(&slots, 3), vec![1, media_row(4)]);
    }

    #[test]
    fn a_download_that_is_not_in_the_queue_is_never_planned() {
        let q = make_queue();
        q.enqueue(1);
        let slots = [(1, Slot::Ready), (99, Slot::Ready)];
        assert_eq!(q.next_to_start(&slots, 8), vec![1]);
    }

    #[test]
    fn stopping_the_queue_empties_the_running_set_and_keeps_the_order() {
        let q = make_queue();
        q.enqueue(1);
        q.enqueue(2);
        q.running.lock().unwrap().insert(1);
        q.set_active(false);
        let running: Vec<i64> = q.running.lock().unwrap().drain().collect();
        assert_eq!(running, vec![1]);
        assert!(q.snapshot().running.is_empty());
        assert_eq!(q.snapshot().order, vec![1, 2], "the rows wait again");
    }

    #[test]
    fn start_and_stop_queue_toggle_active() {
        let q = make_queue();
        assert!(!q.is_active());
        q.set_active(true);
        assert!(q.is_active());
        q.set_active(false);
        assert!(!q.is_active());
    }

    #[test]
    fn a_drained_queue_is_deactivated() {
        let q = make_queue();
        q.set_active(true);
        assert!(q.settle_drained());
        assert!(!q.is_active());
        q.set_active(true);
        q.enqueue(1);
        assert!(!q.settle_drained());
        assert!(q.is_active());
    }

    #[test]
    fn snapshot_reflects_order_and_running() {
        let q = make_queue();
        q.enqueue(1);
        q.enqueue(2);
        q.running.lock().unwrap().insert(2);
        let snap = q.snapshot();
        assert_eq!(snap.order, vec![1, 2]);
        assert_eq!(snap.running, vec![2]);
        assert_eq!(snap.max_simultaneous, 3);
        assert!(!snap.active);
    }

    #[test]
    fn queue_is_empty_after_enqueue_and_dequeue() {
        let q = make_queue();
        q.enqueue(5);
        assert!(q.snapshot().order == vec![5]);
        q.dequeue(5);
        assert!(q.snapshot().order.is_empty());
    }

    #[test]
    fn dequeue_unknown_is_a_noop() {
        let q = make_queue();
        q.dequeue(99);
        assert!(q.snapshot().order.is_empty());
    }
}
