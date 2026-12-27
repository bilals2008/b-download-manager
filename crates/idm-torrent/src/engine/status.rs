//! The small status helpers of a job: what it is doing, whether it has
//! shared enough, and the peers it has met.

use std::sync::Arc;
use std::time::Duration;

use crate::peer::{client_name, PeerInfo};
use crate::peerconn::PeerSession;
use crate::session::JobStatus;
use crate::util::hex_encode;

use super::Job;

/// Whether a job has shared as much as the reader allowed: the ratio it stops
/// at, or the minutes it keeps sharing. A zero is no limit.
pub(super) fn shared_enough(job: &Arc<Job>, downloaded: u64, uploaded: u64) -> bool {
    let limits = job.control.limits();
    if limits.seed_ratio > 0.0
        && downloaded > 0
        && uploaded as f64 / downloaded as f64 >= limits.seed_ratio
    {
        return true;
    }
    if limits.seed_minutes > 0 {
        let minutes = Duration::from_secs(limits.seed_minutes.saturating_mul(60));
        if let Ok(state) = job.state.lock() {
            if state
                .seeding_since
                .is_some_and(|since| since.elapsed() >= minutes)
            {
                return true;
            }
        }
    }
    false
}

/// Stop sharing a job that has given what the reader allowed. The bytes are
/// not touched: what came in stays.
pub(super) fn stop_seeding(job: &Arc<Job>) {
    job.control.set_seeding(false);
    if let Ok(mut state) = job.state.lock() {
        state.seeding = false;
        state.seeding_since = None;
    }
}

/// The peers of a job, as they are shown: the ones the trackers named and the
/// one we are talking to, each with the program it runs and the speed it was
/// last measured at.
fn peers_of(
    known: &[PeerInfo],
    session: &Option<PeerSession>,
    previous: &[PeerInfo],
) -> Vec<PeerInfo> {
    let mut peers = known.to_vec();
    if let Some(peer) = session {
        let live = PeerInfo {
            address: peer.address.to_string(),
            peer_id: hex_encode(&peer.peer_id),
            client: client_name(&peer.peer_id),
            connected: true,
            downloaded: peer.downloaded,
            uploaded: peer.uploaded,
            progress: peer.progress(),
            down_speed: 0,
            up_speed: 0,
        };
        match peers.iter_mut().find(|known| known.address == live.address) {
            Some(known) => *known = live,
            None => peers.push(live),
        }
    }
    // A peer keeps the speed it was measured at: the counters carry on from
    // the last second, not from zero.
    for peer in peers.iter_mut() {
        if let Some(before) = previous
            .iter()
            .find(|before| before.address == peer.address)
        {
            peer.down_speed = before.down_speed;
            peer.up_speed = before.up_speed;
            if peer.client.is_empty() {
                peer.client = before.client.clone();
            }
        }
    }
    peers
}

/// Put the peers of a job in its state, keeping what was measured of them.
pub(super) fn set_peers(
    state: &mut super::JobState,
    known: &[PeerInfo],
    session: &Option<PeerSession>,
) {
    let previous = std::mem::take(&mut state.peers);
    state.peers = peers_of(known, session, &previous);
}

/// Say what the job is doing. A job that finishes, fails or starts sharing
/// tells the queue, so the next waiting torrent can take the free slot.
pub(super) fn set_status(job: &Arc<Job>, status: JobStatus) {
    let changed = if let Ok(mut state) = job.state.lock() {
        if state.status != status {
            state.status = status.clone();
            true
        } else {
            false
        }
    } else {
        false
    };
    if changed
        && matches!(
            status,
            JobStatus::Completed | JobStatus::Seeding | JobStatus::Failed(_)
        )
    {
        job.wake_slot();
    }
}

/// Say that the job stopped with an error.
pub(super) fn set_failed(job: &Arc<Job>, error: String) {
    if let Ok(mut state) = job.state.lock() {
        state.status = JobStatus::Failed(error.clone());
        state.error = Some(error);
    }
    job.wake_slot();
}
