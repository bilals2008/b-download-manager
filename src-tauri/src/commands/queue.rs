//! The queue: order, the simultaneous limit, and starting or holding it.

use tauri::{AppHandle, State};

use crate::actions;
use crate::state::AppState;

/// Park a download in the queue, keeping the bytes it already received.
///
/// A negative id is a video job. The download list draws videos and downloads
/// in one list under one set of ids, so one command serves both and the two
/// cannot drift apart.
#[tauri::command]
pub(crate) fn queue_download(
    app: AppHandle,
    state: State<'_, AppState>,
    id: i64,
) -> Result<(), String> {
    if let Some(job) = crate::queue::media_job_of(id) {
        if state.media_job(job).is_none() {
            return Err("unknown video".to_string());
        }
        crate::video::queued::enqueue(&app, &state, job);
        return Ok(());
    }
    actions::queue(&app, &state, id as u64)
}

/// Take a download out of the queue and leave it paused.
#[tauri::command]
pub(crate) fn dequeue_download(
    app: AppHandle,
    state: State<'_, AppState>,
    id: i64,
) -> Result<(), String> {
    if let Some(job) = crate::queue::media_job_of(id) {
        if state.media_job(job).is_none() {
            return Err("unknown video".to_string());
        }
        crate::video::queued::dequeue(&app, &state, job);
        return Ok(());
    }
    actions::dequeue(&app, &state, id as u64)
}

/// Activate the queue and start queued downloads in order, up to the
/// simultaneous limit.
#[tauri::command]
pub(crate) fn start_queue(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    actions::start_queue(&app, &state)
}

/// Stop the queue and pause every download it has running.
#[tauri::command]
pub(crate) fn stop_queue(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    actions::stop_queue(&app, &state)
}

/// Move a queued row to a new position (0 = first).
#[tauri::command]
pub(crate) fn set_queue_position(
    app: AppHandle,
    state: State<'_, AppState>,
    id: i64,
    position: u32,
) -> Result<(), String> {
    actions::set_queue_position(&state, id, position)?;
    state.queue().announce(&app);
    Ok(())
}

/// Set the maximum number of simultaneous downloads the queue may start.
///
/// A higher limit is a free slot, so the next waiting downloads start now
/// rather than at the next download that happens to finish.
#[tauri::command]
pub(crate) fn set_max_simultaneous(app: AppHandle, state: State<'_, AppState>, max: u32) -> u32 {
    let limit = actions::set_max_simultaneous(&state, max);
    crate::queue::Queue::try_start_next(&app, &state);
    state.queue().announce(&app);
    limit
}

/// The queue's current state: order, running set, limit, active flag.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct QueueState {
    order: Vec<i64>,
    running: Vec<i64>,
    max_simultaneous: u32,
    active: bool,
}

/// Return the queue's current state for the UI.
#[tauri::command]
pub(crate) fn get_queue(state: State<'_, AppState>) -> QueueState {
    let snapshot = state.queue().snapshot();
    QueueState {
        order: snapshot.order,
        running: snapshot.running,
        max_simultaneous: snapshot.max_simultaneous,
        active: snapshot.active,
    }
}
