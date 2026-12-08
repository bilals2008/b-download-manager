//! Segmentation — the Rust analogue of the `ChunksList` / `ChunksListItem`
//! structures of the reference download manager.
//!
//! Reverse engineering the reference binary showed that it does **not**
//! download a file into one stream and then split it. It keeps a *list of
//! chunks*; every chunk owns a contiguous byte range of the target file and
//! writes the bytes of that range into its own temporary part file. The list
//! is persisted so an interrupted download can be resumed — in the reference
//! manager that is the registry key
//! `HKCU\Software\DownloadManager\<id>\ChList`, here it is a JSON manifest
//! written next to the part files.
//!
//! Evidence: `ChunksList::CreateNewItem()`, `ChunksList::InitFirst()`,
//! `ChunksList::JoinFile()`, `ChunksList::FindMaxFreeChunk()` and
//! `ChunksList::NeedNewConnection()` (assert strings in the reference binary).

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

/// What one connection is doing right now.
///
/// The window lists a row per connection, so every range carries the state
/// of the connection that owns it. The state lives beside the bytes in the
/// manifest, but it is never trusted from there: a manifest describes a
/// download that is not running, and its connections are reset to `Pending`
/// when they are read back.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SegmentStatus {
    /// In the plan, no connection is working on it yet.
    #[default]
    Pending,
    /// A connection is being opened.
    Connecting,
    /// Bytes are arriving.
    Receiving,
    /// The connection failed and will be tried again.
    Retrying,
    /// Held back by the pause control.
    Paused,
    /// The user stopped the download. The bytes of the range stay on disk, so
    /// a resume can pick them up again.
    Stopped,
    /// The whole range is on disk.
    Done,
    /// The range will not be fetched again without a new run.
    Failed,
}

/// One contiguous byte range of the target file.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Segment {
    pub id: u32,
    /// Absolute offset of the first byte of this range.
    pub start: u64,
    /// Absolute offset one past the last byte of this range.
    pub end: u64,
    /// How many bytes of this range are already stored in `part`.
    pub downloaded: u64,
    /// Temporary file holding the bytes of this range.
    pub part: PathBuf,
    /// What the connection of this range is doing. An older manifest has no
    /// status, and its ranges are waiting.
    #[serde(default)]
    pub status: SegmentStatus,
}

/// The end offset of a range whose length the server did not tell us.
///
/// The server answered `Content-Range: bytes 0-0/*`, so the file ends when
/// the response does.
pub const UNKNOWN_END: u64 = u64::MAX;

impl Segment {
    /// Number of bytes this segment is responsible for.
    pub fn len(&self) -> u64 {
        self.end.saturating_sub(self.start)
    }

    /// Whether this range holds no bytes at all.
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    pub fn done(&self) -> bool {
        self.downloaded >= self.len()
    }

    /// Whether the length of this range is known.
    pub fn is_unknown(&self) -> bool {
        self.end == UNKNOWN_END
    }

    /// Offset of the next byte that still has to be requested.
    pub fn next_offset(&self) -> u64 {
        self.start + self.downloaded
    }
}

/// Smallest remainder worth handing to another connection, and the size of
/// one range when the file is big enough to use every connection.
pub const MIN_SPLIT: u64 = 1024 * 1024;

/// How many bytes one connection should get.
///
/// The reference binary divides the bytes that are still to download by
/// `0x2800` (10,240) to find the number of connections a file deserves:
/// `FUN_005bad00` computes `__alldiv(bytes_left, 0x2800)` and takes the
/// smaller of that and the number of connections that are allowed. A small
/// file therefore gets fewer connections than a large one.
pub const BYTES_PER_CONNECTION: u64 = 0x2800;

/// The number of connections a file of this size deserves.
///
/// At least one, at most the number that is allowed.
pub fn connections_for(total: u64, max: u32) -> u32 {
    let wanted = total / BYTES_PER_CONNECTION;
    wanted.clamp(1, max.max(1) as u64) as u32
}

/// Split `total` bytes into at most `max_segments` contiguous ranges.
///
/// The caller passes the number of connections the file deserves, so this
/// makes one range per megabyte and stops at that count. Dividing by a fixed
/// target size instead gave every file under 16 MiB a single connection,
/// whatever the reader asked for, which is what made small videos crawl.
pub fn plan(total: u64, max_segments: u32, dir: &Path, stem: &str) -> Vec<Segment> {
    let max_segments = max_segments.max(1) as u64;
    let count = (total / MIN_SPLIT).clamp(1, max_segments);

    let base = total / count;
    let mut remainder = total % count;
    let mut start = 0u64;
    let mut out = Vec::with_capacity(count as usize);

    for i in 0..count {
        let mut size = base;
        if remainder > 0 {
            size += 1;
            remainder -= 1;
        }
        let end = start + size;
        out.push(Segment {
            id: i as u32,
            start,
            end,
            downloaded: 0,
            part: part_path(dir, stem, i as u32),
            status: SegmentStatus::Pending,
        });
        start = end;
    }

    out
}

/// One range that reaches to the end of a file whose size is unknown.
///
/// The server answered `Content-Range: bytes 0-0/*`, so the file is fetched
/// by a single connection, from the first byte to the end of the response.
pub fn plan_unknown(dir: &Path, stem: &str) -> Vec<Segment> {
    vec![Segment {
        id: 0,
        start: 0,
        end: UNKNOWN_END,
        downloaded: 0,
        part: part_path(dir, stem, 0),
        status: SegmentStatus::Pending,
    }]
}

/// Split a segment in two and hand the tail to a new connection.
///
/// This mirrors `ChunksList::AddAlternative()` of the reference binary and
/// its "Add alternative connection (%ld) for connection %ld": the running
/// connection keeps the bytes it already wrote, and a fresh connection
/// continues from the point it reached. The original range end is preserved
/// on the new segment.
pub fn split(seg: &mut Segment, new_id: u32, dir: &Path, stem: &str) -> Option<Segment> {
    let old_end = seg.end;
    let split_at = if seg.downloaded > 0 {
        seg.next_offset()
    } else {
        seg.start + seg.len() / 2
    };

    if split_at <= seg.start || split_at >= old_end {
        return None;
    }

    seg.end = split_at;
    seg.downloaded = seg.downloaded.min(split_at - seg.start);

    Some(Segment {
        id: new_id,
        start: split_at,
        end: old_end,
        downloaded: 0,
        part: part_path(dir, stem, new_id),
        status: SegmentStatus::Pending,
    })
}

/// Split the bytes a range has *not* fetched yet in half and hand the second
/// half to a new connection.
///
/// The connection that is already on the range keeps every byte it wrote and
/// stops at the midpoint of what is left; the new range starts there and runs
/// to the old end. Both halves are then fetched at the same time, which is
/// what adding a connection means: handing the whole tail over (the way a
/// stalled range is shed) leaves the file on the same number of connections it
/// had before.
///
/// A remainder smaller than [`MIN_SPLIT`] is not split: half of it is a range
/// too small to be worth a request of its own.
pub fn split_remaining(seg: &mut Segment, new_id: u32, dir: &Path, stem: &str) -> Option<Segment> {
    if seg.is_unknown() {
        return None;
    }
    let left = seg.len().saturating_sub(seg.downloaded);
    if left < MIN_SPLIT {
        return None;
    }
    let split_at = seg.next_offset() + left / 2;
    if split_at <= seg.start || split_at >= seg.end {
        return None;
    }

    let old_end = seg.end;
    seg.end = split_at;

    Some(Segment {
        id: new_id,
        start: split_at,
        end: old_end,
        downloaded: 0,
        part: part_path(dir, stem, new_id),
        status: SegmentStatus::Pending,
    })
}

/// Path of the temporary part file that holds one segment's bytes.
pub fn part_path(dir: &Path, stem: &str, id: u32) -> PathBuf {
    dir.join(format!("{stem}.part{id}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plan_covers_the_whole_file_without_gaps() {
        let dir = Path::new("/tmp");
        let total = 4 * MIN_SPLIT + 12345;
        let segments = plan(total, 4, dir, "file");

        assert_eq!(segments.len(), 4);
        assert_eq!(segments[0].start, 0);
        assert_eq!(segments.last().unwrap().end, total);
        for pair in segments.windows(2) {
            assert_eq!(pair[0].end, pair[1].start, "segments must be contiguous");
        }
        let sum: u64 = segments.iter().map(|s| s.len()).sum();
        assert_eq!(sum, total);
    }

    #[test]
    fn a_small_file_is_not_split() {
        let segments = plan(1000, 4, Path::new("/tmp"), "file");
        assert_eq!(segments.len(), 1);
        assert_eq!(segments[0].len(), 1000);
    }

    #[test]
    fn a_fifteen_megabyte_file_uses_every_connection() {
        // A fixed 16 MiB target gave this file one range and one connection,
        // which is the slow download this planner used to cause.
        let segments = plan(15 * MIN_SPLIT, 8, Path::new("/tmp"), "file");
        assert_eq!(segments.len(), 8);
        assert!(segments.iter().all(|segment| segment.len() >= MIN_SPLIT));
    }

    #[test]
    fn no_range_is_smaller_than_the_smallest_split() {
        let segments = plan(3 * MIN_SPLIT + 7, 8, Path::new("/tmp"), "file");
        assert_eq!(segments.len(), 3);
        assert!(segments.iter().all(|segment| segment.len() >= MIN_SPLIT));
    }

    #[test]
    fn plan_never_exceeds_the_connection_limit() {
        let segments = plan(64 * 1024 * 1024, 8, Path::new("/tmp"), "file");
        assert!(segments.len() <= 8);
    }

    #[test]
    fn a_small_file_gets_fewer_connections() {
        // One connection per 10 KB that is left, the way the reference binary
        // counts them.
        assert_eq!(connections_for(1024 * 1024, 8), 8);
        assert_eq!(connections_for(100 * 1024, 8), 8);
        assert_eq!(connections_for(20 * 1024, 8), 2);
        assert_eq!(connections_for(1024, 8), 1);
        assert_eq!(connections_for(0, 8), 1);
    }

    #[test]
    fn the_number_of_connections_never_passes_the_limit() {
        assert_eq!(connections_for(1024 * 1024 * 1024, 4), 4);
        assert_eq!(connections_for(1024 * 1024 * 1024, 0), 1);
    }

    #[test]
    fn split_hands_the_tail_to_the_new_segment() {
        let dir = Path::new("/tmp");
        let mut segments = plan(1000, 2, dir, "file");
        let original_end = segments[0].end;

        let new_segment = split(&mut segments[0], 99, dir, "file").expect("split");

        assert_eq!(segments[0].end, new_segment.start);
        assert_eq!(new_segment.end, original_end);
        assert_eq!(new_segment.downloaded, 0);
        assert_ne!(new_segment.part, segments[0].part);
    }

    #[test]
    fn a_range_from_an_older_manifest_is_waiting() {
        let json = r#"{"id":0,"start":0,"end":10,"downloaded":0,"part":"a.part0"}"#;
        let segment: Segment = serde_json::from_str(json).expect("a range without a status");
        assert_eq!(segment.status, SegmentStatus::Pending);
    }

    #[test]
    fn split_keeps_the_bytes_already_downloaded() {
        let dir = Path::new("/tmp");
        let mut segments = plan(1000, 2, dir, "file");
        segments[0].downloaded = 100;

        let new_segment = split(&mut segments[0], 99, dir, "file").expect("split");

        assert_eq!(new_segment.start, 100);
        assert_eq!(segments[0].downloaded, 100);
        assert!(segments[0].done());
    }

    #[test]
    fn split_remaining_halves_the_bytes_that_are_left() {
        let dir = Path::new("/tmp");
        let mut segments = plan(4 * MIN_SPLIT, 1, dir, "file");
        segments[0].downloaded = MIN_SPLIT;
        let before = segments[0].downloaded;

        let tail = split_remaining(&mut segments[0], 7, dir, "file").expect("split");

        // One of the four megabytes is on disk, three are left: the head stops
        // in the middle of those three, and the tail runs to the old end.
        assert_eq!(
            segments[0].downloaded, before,
            "no byte on disk is given up"
        );
        assert_eq!(
            segments[0].end,
            segments[0].start + MIN_SPLIT + 3 * MIN_SPLIT / 2
        );
        assert_eq!(tail.start, segments[0].end);
        assert_eq!(tail.end, 4 * MIN_SPLIT);
        assert_eq!(tail.downloaded, 0);
        assert!(!segments[0].done(), "the head still has bytes to fetch");
    }

    #[test]
    fn a_range_with_too_little_left_is_not_split() {
        let dir = Path::new("/tmp");
        let mut segments = plan(4 * MIN_SPLIT, 1, dir, "file");
        // Seven eighths of the range are in: what is left is smaller than the
        // smallest useful range, and a half of it would be smaller still.
        segments[0].downloaded = 4 * MIN_SPLIT - MIN_SPLIT / 2;

        assert!(split_remaining(&mut segments[0], 7, dir, "file").is_none());
    }

    #[test]
    fn a_range_whose_end_is_unknown_is_not_split() {
        let dir = Path::new("/tmp");
        let mut segments = plan_unknown(dir, "file");
        segments[0].downloaded = 4 * MIN_SPLIT;

        assert!(split_remaining(&mut segments[0], 7, dir, "file").is_none());
    }
}
