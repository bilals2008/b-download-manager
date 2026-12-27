//! The resume state: the manifest on disk and the plan it describes.

use super::*;

/// Rebuild the segment list, keeping every byte on disk that the file the
/// server serves now can still use.
///
/// The plan on disk is not thrown away because a validator changed or the file
/// is another length. Ranges are cut on byte offsets, so the bytes below the
/// end of the file that is there now are the bytes of that file. What is kept
/// is checked the way every range is checked anyway: the ranges carry
/// `If-Range` with the validator the probe just saw, and the head of the file
/// is compared with the head of every other range.
pub(super) fn restore(
    download: &Arc<Download>,
    probe: &Probe,
    max_connections: u32,
) -> Vec<Segment> {
    // The head is rebuilt from the range that starts at the first byte: from
    // the part on disk when the download resumes, from the stream when it
    // starts over. An old run's head belongs to none of them.
    download.head.lock().expect("head lock poisoned").clear();

    if let Some(manifest) = read_manifest(download) {
        // An offset cannot be asked of a server that answers every request
        // with the whole file, so nothing on disk can be continued from.
        if probe.ranges {
            if let Some(total) = probe.total {
                if manifest.total == total {
                    // The same length: the ranges still cover the file,
                    // whatever the validator says. The validator only names
                    // the version the probe saw; it travels with every range
                    // as `If-Range`, so the server is the one that refuses to
                    // mix two versions into one file.
                    log::write(
                        "info",
                        "the ranges on disk cover the file, the download continues from them",
                    );
                    return adopt(download, manifest.segments, max_connections);
                }
                // Another length: the bytes below the shorter of the two ends
                // belong to the file that is there now, and the bytes above it
                // belong to nothing.
                log::write(
                    "info",
                    "the file is another length, the bytes inside it are kept",
                );
                let segments = clip_to_size(download, &manifest, total);
                return adopt(download, segments, max_connections);
            }
            // Without a size, only a matching validator proves that the bytes
            // on disk are the first bytes of the stream the server serves.
            let unchanged = matches!(
                (&manifest.validator, probe.validator()),
                (Some(old), Some(new)) if *old == new
            );
            if manifest.total == 0
                && manifest.segments.len() == 1
                && manifest.segments[0].is_unknown()
                && unchanged
            {
                return adopt(download, manifest.segments, max_connections);
            }
        }

        // Nothing on disk maps onto what the server serves now. Its bytes are
        // not used again, and every part goes, not only the ones whose ids the
        // new plan reuses.
        remove_orphan_parts(&download.dir, &download.stem, &[]);
        let _ = std::fs::remove_file(&download.manifest);
        log::write(
            "info",
            "the resume state cannot be continued, the file starts over",
        );
    }

    let segments = match probe.total {
        Some(total) => segmenter::plan(total, max_connections, &download.dir, &download.stem),
        // The server did not tell us the size, so the file is fetched by a
        // single connection, from the first byte to the end of the response.
        None => segmenter::plan_unknown(&download.dir, &download.stem),
    };
    adopt(download, segments, max_connections)
}

/// The ranges of a plan, cut down to the length of the file the server has
/// now, with a fresh range for a tail the file gained.
fn clip_to_size(download: &Arc<Download>, manifest: &Manifest, total: u64) -> Vec<Segment> {
    let mut segments = manifest.segments.clone();
    segments.sort_by_key(|segment| segment.start);
    let mut kept: Vec<Segment> = Vec::new();
    for mut segment in segments {
        // A range that starts past the new end holds bytes of a file that is
        // not there any more.
        if segment.start >= total {
            continue;
        }
        if segment.end > total {
            segment.end = total;
        }
        segment.downloaded = segment.downloaded.min(segment.len());
        kept.push(segment);
    }
    // The file may have grown: its tail has no range yet.
    let covered = kept.last().map(|segment| segment.end).unwrap_or(0);
    if covered < total {
        let id = kept.iter().map(|segment| segment.id).max().unwrap_or(0) + 1;
        let part = segmenter::part_path(&download.dir, &download.stem, id);
        // A part left under this id by an older plan is not this range.
        let _ = std::fs::remove_file(&part);
        kept.push(Segment {
            id,
            start: covered,
            end: total,
            downloaded: 0,
            part,
            status: SegmentStatus::Pending,
        });
    }
    kept
}

/// Take a plan into use: cut every part back to the length the plan records,
/// keep the head of the file, and give the bytes that are left the number of
/// connections the file deserves.
fn adopt(
    download: &Arc<Download>,
    mut segments: Vec<Segment>,
    max_connections: u32,
) -> Vec<Segment> {
    // A crash can leave extra bytes behind. Cut the part file back to the
    // recorded length, the way the reference binary truncates the file when it
    // resumes ("Trucate at %I64d").
    for segment in &mut segments {
        // The part file of this range is gone. The range starts over, the
        // other ranges keep the bytes they have: one lost part costs one
        // range, not the whole file.
        if segment.downloaded > 0 && !segment.part.exists() {
            segment.downloaded = 0;
        }
        // The part file can be longer than the manifest says (the bytes
        // reached the disk, the manifest did not) or shorter (the manifest was
        // written, the bytes were not flushed). Only a longer file is cut
        // back: `set_len` would pad a shorter one with zeros.
        if let Ok(file) = OpenOptions::new().write(true).open(&segment.part) {
            if let Ok(length) = file.metadata().map(|meta| meta.len()) {
                if length > segment.downloaded {
                    let _ = file.set_len(segment.downloaded);
                } else if length < segment.downloaded {
                    segment.downloaded = length;
                }
            }
        }
        // The connections of a plan on disk are not running now.
        segment.status = if segment.done() {
            SegmentStatus::Done
        } else {
            SegmentStatus::Pending
        };
    }

    // The other ranges are checked against the head of the file. A resumed
    // download already has the head in its first part.
    if let Some(first) = segments.iter().find(|segment| segment.start == 0) {
        let len = first.downloaded.min(verify::HEAD_BUFFER as u64) as usize;
        let head = read_head(&first.part, 0, len);
        *download.head.lock().expect("head lock poisoned") = head;
    }

    let mut next_id = segments.iter().map(|segment| segment.id).max().unwrap_or(0) + 1;
    share_remaining(&mut segments, max_connections, &mut next_id, download);

    // A range that was dropped (a shorter file) leaves a part nothing will
    // ever join.
    remove_orphan_parts(&download.dir, &download.stem, &segments);

    download.next_segment_id.store(next_id, Ordering::SeqCst);
    *download.segments.lock().expect("segments lock poisoned") = segments.clone();
    segments
}

/// Split what is left until the file is on as many connections as it is
/// allowed.
///
/// A resume keeps the plan of the run that made it, and half of that plan can
/// be finished: four finished ranges leave four connections for the rest of
/// the file, which is half the speed a fresh start of the same file would
/// get. The bytes that are left are what decides, so they are cut in half
/// until there are as many unfinished ranges as connections. Every byte
/// already on disk stays exactly where it is.
fn share_remaining(
    segments: &mut Vec<Segment>,
    target: u32,
    next_id: &mut u32,
    download: &Arc<Download>,
) {
    let target = target.max(1);
    loop {
        let unfinished = segments
            .iter()
            .filter(|segment| !segment.done() && !segment.is_unknown())
            .count() as u32;
        if unfinished >= target {
            return;
        }
        // The range with the most bytes left is the one another connection
        // helps most, and the one that can be cut without leaving either half
        // with nothing to fetch.
        let Some(index) = segments
            .iter()
            .enumerate()
            .filter(|(_, segment)| !segment.done() && !segment.is_unknown())
            .filter(|(_, segment)| segment.len().saturating_sub(segment.downloaded) >= MIN_SPLIT)
            .max_by_key(|(_, segment)| segment.len().saturating_sub(segment.downloaded))
            .map(|(index, _)| index)
        else {
            return;
        };
        let id = *next_id;
        let Some(new_segment) =
            segmenter::split_remaining(&mut segments[index], id, &download.dir, &download.stem)
        else {
            return;
        };
        *next_id += 1;
        // The new range starts empty, even when an earlier plan left a file
        // with the same name behind.
        let _ = std::fs::remove_file(&new_segment.part);
        segments.push(new_segment);
    }
}

/// Read the manifest of a download, when it is there and still matches.
pub(super) fn read_manifest(download: &Arc<Download>) -> Option<Manifest> {
    let text = std::fs::read_to_string(&download.manifest).ok()?;
    let manifest: Manifest = serde_json::from_str(&text).ok()?;
    if !same_resource(
        &manifest.url,
        &crate::transfer::redacted(&download.current_url()),
    ) || manifest.segments.is_empty()
        || !manifest.is_consistent()
    {
        return None;
    }
    Some(manifest)
}

/// Whether two addresses name the same resource.
///
/// A provider signs its addresses: the query carries a deadline and a
/// signature, and a stream is served by whichever CDN node answers, so the
/// host can change between two reads of the same page. The plan on disk was
/// written for the address of the run that made it, and comparing the whole
/// string threw every byte of a resumed stream away the moment the page was
/// read again — which is exactly what a video download does after its signed
/// address expires. The path is the part that names the resource; the probe
/// still proves the bytes are the same file (the size decides, and the
/// validator travels with every range as `If-Range`).
fn same_resource(old: &str, new: &str) -> bool {
    if old == new {
        return true;
    }
    match (reqwest::Url::parse(old), reqwest::Url::parse(new)) {
        (Ok(old), Ok(new)) => {
            if old.path().is_empty() || old.path() != new.path() {
                return false;
            }
            // A path alone is not a file on a provider that serves every
            // stream from one endpoint: YouTube's `/videoplayback` serves the
            // whole site. When both addresses name the video they serve, the
            // names have to agree, or a resume would write another video's
            // bytes into the part files of this one.
            match (named_by(&old, "id"), named_by(&new, "id")) {
                (Some(one), Some(other)) => one == other,
                _ => true,
            }
        }
        _ => false,
    }
}

/// The value a provider put under `name`, when it put one there.
fn named_by(url: &reqwest::Url, name: &str) -> Option<String> {
    url.query_pairs()
        .find(|(key, _)| key.eq_ignore_ascii_case(name))
        .map(|(_, value)| value.into_owned())
}

#[cfg(test)]
mod tests {
    use super::same_resource;

    #[test]
    fn a_renewed_signature_is_the_same_resource() {
        assert!(same_resource(
            "https://rr1.googlevideo.com/videoplayback?expire=1&sig=a",
            "https://rr4.googlevideo.com/videoplayback?expire=2&sig=b"
        ));
    }

    #[test]
    fn another_file_is_not_the_same_resource() {
        assert!(!same_resource(
            "https://example.org/a/film.mp4",
            "https://example.org/b/film.mp4"
        ));
        assert!(same_resource("not a url", "not a url"));
        assert!(!same_resource("not a url", "still not a url"));
    }

    /// One endpoint, two videos: the path is the same, so the video the
    /// address names is what tells them apart.
    #[test]
    fn two_videos_on_one_endpoint_are_not_the_same_resource() {
        assert!(!same_resource(
            "https://rr1.googlevideo.com/videoplayback?id=one&itag=137&sig=a",
            "https://rr4.googlevideo.com/videoplayback?id=two&itag=137&sig=b"
        ));
        assert!(same_resource(
            "https://rr1.googlevideo.com/videoplayback?id=one&itag=137&sig=a",
            "https://rr4.googlevideo.com/videoplayback?id=one&itag=137&sig=b"
        ));
    }
}

pub fn save_manifest(download: &Download) {
    let mut segments = download
        .segments
        .lock()
        .expect("segments lock poisoned")
        .clone();
    // The list is not in file order: a split appends the tail of a range to
    // the end. The manifest on disk is kept in file order, the order the
    // ranges cover the file in.
    segments.sort_by_key(|segment| segment.start);
    let manifest = Manifest {
        // The manifest lies next to the file, which may be in a folder that
        // is shared, so the password of the URL is not in it.
        url: crate::transfer::redacted(&download.current_url()),
        total: download.total.load(Ordering::SeqCst),
        segments,
        validator: download.validator(),
    };
    let Ok(text) = serde_json::to_string_pretty(&manifest) else {
        return;
    };

    // The manifest is written to a temporary file and renamed into place: a
    // crash in the middle of the write must not destroy the resume state.
    let temp = manifest_temp_path(&download.manifest);
    if std::fs::write(&temp, text).is_ok() {
        let _ = std::fs::rename(&temp, &download.manifest);
    }
}

/// What a relocation of a download's resume state produced.
#[derive(Debug, Clone)]
pub struct Relocated {
    /// The manifest that now describes the state, in its new folder.
    pub manifest: PathBuf,
    /// The files of the old folder that were copied. They may be removed
    /// once the index points at the new folder.
    pub old_files: Vec<PathBuf>,
}

/// Copy a download's whole resume state into `to_dir`, rewriting the part
/// paths the manifest records.
///
/// This is how an unfinished download survives a change of the application's
/// storage layout. The bytes are **copied**, not moved, and every copy is
/// measured in its new folder before it counts: a part that recorded bytes
/// must hold at least as many there. The old files stay where they are until
/// the caller has pointed its index at the new folder, so a crash anywhere in
/// between leaves one complete copy of the state and nothing is ever deleted
/// before its copy is verified. Files the old folder holds under this
/// download's own names — the ranges of an earlier plan, a join temporary, a
/// manifest temporary — travel with it rather than being dropped.
pub fn relocate_resume_state(manifest: &Path, to_dir: &Path) -> Result<Relocated, String> {
    let from_dir = manifest
        .parent()
        .filter(|dir| !dir.as_os_str().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."));
    if from_dir == to_dir {
        return Ok(Relocated {
            manifest: manifest.to_path_buf(),
            old_files: Vec::new(),
        });
    }

    let text = std::fs::read_to_string(manifest)
        .map_err(|error| format!("{}: {error}", manifest.display()))?;
    let mut plan: Manifest =
        serde_json::from_str(&text).map_err(|error| format!("{}: {error}", manifest.display()))?;

    std::fs::create_dir_all(to_dir).map_err(|error| format!("{}: {error}", to_dir.display()))?;

    let mut old_files = vec![manifest.to_path_buf()];

    // A range that recorded bytes must still have them; a range that recorded
    // none has no part yet and needs no copy.
    for segment in &mut plan.segments {
        if segment.part.parent() == Some(to_dir) {
            continue;
        }
        if !segment.part.exists() {
            if segment.downloaded > 0 {
                return Err(format!(
                    "the part {} of {} is missing",
                    segment.part.display(),
                    manifest.display()
                ));
            }
            continue;
        }
        let name = segment
            .part
            .file_name()
            .map(|name| name.to_string_lossy().to_string())
            .unwrap_or_else(|| format!("part{}", segment.id));
        let target = to_dir.join(name);
        std::fs::copy(&segment.part, &target)
            .map_err(|error| format!("cannot copy {}: {error}", segment.part.display()))?;
        let stored = target
            .metadata()
            .map_err(|error| format!("cannot check {}: {error}", target.display()))?
            .len();
        if stored < segment.downloaded {
            return Err(format!(
                "{} holds {stored} bytes, the manifest recorded {}",
                target.display(),
                segment.downloaded
            ));
        }
        old_files.push(segment.part.clone());
        segment.part = target;
    }

    // Anything else the engine wrote for this file name travels too: the
    // bytes of a range an older plan dropped, a join that died, a manifest
    // write that never finished. They are not trusted, but they are not
    // deleted on the way out of the user's folder either.
    let stem = manifest
        .file_name()
        .map(|name| name.to_string_lossy().to_string())
        .and_then(|name| name.strip_suffix(".idm.json").map(str::to_string))
        .unwrap_or_default();
    if !stem.is_empty() {
        if let Ok(entries) = std::fs::read_dir(&from_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if !path.is_file() || path == manifest {
                    continue;
                }
                let name = entry.file_name().to_string_lossy().to_string();
                let ours = name == format!("{stem}.idmtmp")
                    || name == format!("{stem}.idm.json.tmp")
                    || name
                        .strip_prefix(&format!("{stem}.part"))
                        .is_some_and(|id| {
                            !id.is_empty() && id.bytes().all(|byte| byte.is_ascii_digit())
                        });
                if ours {
                    let target = to_dir.join(&name);
                    if std::fs::copy(&path, &target).is_ok() {
                        old_files.push(path);
                    }
                }
            }
        }
    }

    // The rewritten manifest lands atomically and is read back: the entry the
    // index will point at must parse.
    let landing = manifest
        .file_name()
        .map(|name| to_dir.join(name))
        .ok_or("the manifest has no file name")?;
    let patched = serde_json::to_string_pretty(&plan)
        .map_err(|error| format!("the manifest could not be written: {error}"))?;
    let temp = manifest_temp_path(&landing);
    std::fs::write(&temp, patched).map_err(|error| format!("{}: {error}", temp.display()))?;
    std::fs::rename(&temp, &landing).map_err(|error| format!("{}: {error}", landing.display()))?;
    let reread = std::fs::read_to_string(&landing)
        .map_err(|error| format!("{}: {error}", landing.display()))?;
    serde_json::from_str::<Manifest>(&reread)
        .map_err(|_| format!("{} does not read back", landing.display()))?;

    Ok(Relocated {
        manifest: landing,
        old_files,
    })
}

/// Remove the files a relocation copied, once the index points at the new
/// folder. A file that is already gone is not an error: the state it
/// described lives in the new folder either way.
pub fn discard_relocated(state: &Relocated) {
    for file in &state.old_files {
        let _ = std::fs::remove_file(file);
    }
}
