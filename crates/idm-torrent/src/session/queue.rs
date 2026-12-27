//! The torrent queue: which job runs now, which waits, and in what order.
//!
//! Every job that is not paused by the reader and not finished is a candidate.
//! The candidates are ordered by priority (higher first), then by the order
//! they were added in, and the first `max_active` of them run. A candidate
//! past the ceiling waits with the `Queued` status and starts by itself when a
//! slot frees. Zero means no ceiling.

use std::sync::Arc;

use tokio::task::spawn_blocking;

use crate::engine::{Control, JobState};
use crate::error::TorrentError;
use crate::pieces::{file_selection, present_bytes, PieceMap};
use crate::storage::pieces_on_disk_with;

use super::{JobStatus, RecheckProgress, Source, TorrentClient};

/// Called when a slot may have come free, so the application can look again.
pub type SlotHook = Arc<dyn Fn() + Send + Sync>;

/// One job as the queue planner sees it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Slot {
    pub id: String,
    pub priority: i32,
    pub order: u64,
    /// Paused by the reader, or finished, or failed: the queue leaves it be.
    pub hold: bool,
    /// A check of the files is running: the job holds its slot and is not
    /// touched until the check is done.
    pub rechecking: bool,
}

/// Pick the jobs that should run right now.
///
/// Higher priority first, then the older job first. A check that is running
/// keeps its slot, so a job already at work is not pushed out by a new one.
pub(crate) fn choose_active(slots: &[Slot], max_active: usize) -> Vec<String> {
    let occupied = slots
        .iter()
        .filter(|slot| !slot.hold && slot.rechecking)
        .count();
    let mut candidates: Vec<&Slot> = slots
        .iter()
        .filter(|slot| !slot.hold && !slot.rechecking)
        .collect();
    candidates.sort_by(|a, b| b.priority.cmp(&a.priority).then(a.order.cmp(&b.order)));
    let allowed = if max_active == 0 {
        usize::MAX
    } else {
        max_active.saturating_sub(occupied)
    };
    candidates
        .into_iter()
        .take(allowed)
        .map(|slot| slot.id.clone())
        .collect()
}

impl TorrentClient {
    /// The hook the engine calls when a job finishes or fails.
    pub fn set_slot_hook(&self, hook: SlotHook) {
        if let Ok(mut held) = self.hook.lock() {
            *held = Some(hook);
        }
    }

    /// How many torrents may run at once; zero is no limit.
    pub fn set_max_active(&self, max: usize) {
        if let Ok(mut held) = self.max_active.lock() {
            *held = max;
        }
        self.reconcile();
    }

    /// How many torrents may run at once, as it is now.
    pub fn max_active(&self) -> usize {
        self.max_active.lock().map(|held| *held).unwrap_or(0)
    }

    /// Set the queue priority of a job: higher runs first, zero is normal.
    pub fn set_priority(&self, id: &str, priority: i32) -> Result<(), TorrentError> {
        {
            let mut jobs = self.jobs.lock().expect("the jobs");
            let entry = jobs.get_mut(id).ok_or_else(|| {
                TorrentError::Failed(format!("{id} is not a job of this session"))
            })?;
            entry.priority = priority.clamp(-100, 100);
        }
        self.reconcile();
        Ok(())
    }

    /// Bring the running set in line with the queue: start what fits under
    /// the ceiling, hold the rest as queued, and leave the reader's pauses,
    /// finished jobs and running checks alone.
    pub fn reconcile(&self) {
        let slots: Vec<Slot> = {
            let jobs = self.jobs.lock().expect("the jobs");
            jobs.values()
                .map(|entry| {
                    let (status, rechecking) = entry
                        .state
                        .lock()
                        .map(|state| (state.status.clone(), state.recheck.is_some()))
                        .unwrap_or((JobStatus::Idle, false));
                    Slot {
                        id: entry.id.clone(),
                        priority: entry.priority,
                        order: entry.order,
                        hold: entry.user_paused
                            || matches!(
                                status,
                                JobStatus::Completed | JobStatus::Seeding | JobStatus::Failed(_)
                            ),
                        rechecking,
                    }
                })
                .collect()
        };
        let active = choose_active(&slots, self.max_active());
        let mut to_start: Vec<String> = Vec::new();
        {
            let jobs = self.jobs.lock().expect("the jobs");
            for slot in &slots {
                let Some(entry) = jobs.get(&slot.id) else {
                    continue;
                };
                if slot.hold || slot.rechecking {
                    continue;
                }
                if active.contains(&slot.id) {
                    entry.control.set_queued(false);
                    if entry.task.is_some() {
                        entry.control.set_paused(false);
                    } else {
                        to_start.push(slot.id.clone());
                    }
                } else {
                    entry.control.set_queued(true);
                    entry.control.set_paused(true);
                    if let Ok(mut state) = entry.state.lock() {
                        if state.recheck.is_none() {
                            state.status = JobStatus::Queued;
                        }
                    }
                }
            }
        }
        for id in to_start {
            if let Ok(mut jobs) = self.jobs.lock() {
                if let Some(entry) = jobs.get_mut(&id) {
                    if let Ok(mut state) = entry.state.lock() {
                        if state.status == JobStatus::Queued {
                            state.status = JobStatus::Looking;
                        }
                    }
                }
            }
            let _ = self.start(&id);
        }
    }

    /// Check the files on disk against the torrent again. The pieces are
    /// hashed in the background one at a time and the progress is kept on the
    /// job, so the window shows how far the check has got; when it is done the
    /// job goes on with the pieces that are really there.
    pub fn recheck(&self, id: &str) -> Result<(), TorrentError> {
        let jobs = self.jobs.lock().expect("the jobs");
        let entry = jobs
            .get(id)
            .ok_or_else(|| TorrentError::Failed(format!("{id} is not a job of this session")))?;
        let (metainfo, wanted) = {
            let state = entry
                .state
                .lock()
                .map_err(|_| TorrentError::Failed("the job is not running".into()))?;
            if state.recheck.is_some() {
                return Err(TorrentError::Failed(
                    "a check of the files is already running".into(),
                ));
            }
            let metainfo = match &entry.source {
                Source::Metainfo(metainfo) => Some(metainfo.clone()),
                Source::Magnet(_) => state.metainfo.clone(),
            };
            (
                metainfo.ok_or_else(|| {
                    TorrentError::Failed("the torrent has no file list yet".into())
                })?,
                state.wanted.clone(),
            )
        };
        let chosen = file_selection(&metainfo, &wanted);
        let piece_map = PieceMap::new(metainfo.piece_length, metainfo.total_length);
        let directory = entry.directory.clone();
        let state: Arc<std::sync::Mutex<JobState>> = entry.state.clone();
        let control: Arc<Control> = entry.control.clone();
        let was_paused = control.paused();
        if let Ok(mut held) = state.lock() {
            held.recheck = Some(RecheckProgress {
                done: 0,
                total: piece_map.count,
            });
            held.inflight = None;
        }
        control.set_paused(true);
        let hook = self.hook.lock().ok().and_then(|held| held.clone());
        drop(jobs);
        spawn_blocking(move || {
            let result = pieces_on_disk_with(&directory, &metainfo, &chosen, |done, total| {
                if let Ok(mut held) = state.lock() {
                    if let Some(progress) = held.recheck.as_mut() {
                        progress.done = done;
                        progress.total = total;
                    }
                }
            });
            if let Ok(mut held) = state.lock() {
                match result {
                    Ok(have) => {
                        held.have = have;
                        held.downloaded = present_bytes(&piece_map, &held.have);
                        held.error = None;
                    }
                    Err(error) => held.error = Some(error.to_string()),
                }
                held.recheck = None;
            }
            control.set_paused(was_paused);
            control.request_reload();
            if let Some(hook) = hook {
                hook();
            }
        });
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn slot(id: &str, priority: i32, order: u64) -> Slot {
        Slot {
            id: id.into(),
            priority,
            order,
            hold: false,
            rechecking: false,
        }
    }

    #[test]
    fn higher_priority_runs_first_and_older_breaks_the_tie() {
        let slots = vec![
            slot("old-normal", 0, 0),
            slot("low", -1, 1),
            slot("high", 1, 2),
            slot("new-normal", 0, 3),
        ];
        assert_eq!(
            choose_active(&slots, 0),
            vec!["high", "old-normal", "new-normal", "low"]
        );
    }

    #[test]
    fn the_ceiling_holds_the_rest_in_priority_order() {
        let slots = vec![
            slot("a", 0, 0),
            slot("b", 0, 1),
            slot("c", 1, 2),
            slot("d", 1, 3),
        ];
        assert_eq!(choose_active(&slots, 2), vec!["c", "d"]);
    }

    #[test]
    fn zero_is_no_ceiling() {
        let slots = vec![slot("a", 0, 0), slot("b", 0, 1), slot("c", 0, 2)];
        assert_eq!(choose_active(&slots, 0).len(), 3);
    }

    #[test]
    fn paused_and_finished_jobs_never_take_a_slot() {
        let mut held = slot("held", 5, 0);
        held.hold = true;
        let open = slot("open", 0, 1);
        assert_eq!(choose_active(&[held, open.clone()], 1), vec!["open"]);
        assert!(choose_active(&[open], 0).contains(&"open".to_string()));
    }

    #[test]
    fn a_running_check_keeps_its_slot() {
        let mut checking = slot("checking", 0, 0);
        checking.rechecking = true;
        let waiting = slot("waiting", 1, 1);
        assert!(choose_active(&[checking.clone(), waiting.clone()], 1).is_empty());
        assert_eq!(choose_active(&[checking, waiting], 2), vec!["waiting"]);
    }
}
