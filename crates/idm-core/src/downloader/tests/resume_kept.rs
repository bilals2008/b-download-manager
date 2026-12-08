//! A resume that keeps what it has: the bytes that are on disk, and the
//! connections the file runs on.

use super::*;

/// A validator that changed is not a reason to throw the bytes away. The
/// ranges still cover the same file, and every range carries the validator the
/// probe just saw as `If-Range`, so the server is the one that refuses to mix
/// two versions of it.
#[tokio::test]
async fn a_resume_keeps_its_bytes_when_only_the_validator_changed() {
    let data = sample_data();
    let served = data.clone();
    let (url, requests) = spawn_scripted_server(move |head, _| {
        let (start, end) = requested_range(head, served.len());
        Some(partial_response(&served, start, end, "ETag: \"new\"\r\n"))
    });
    let dir = temp_dir("changed-validator");
    let dest = dir.join("out.bin");
    let download = Download::new(51, url, dest.clone(), 1, None, None).expect("download");

    // The plan on disk belongs to the version the probe saw before.
    let mut segments = segmenter::plan(data.len() as u64, 1, &dir, &download.stem);
    segments[0].downloaded = 400;
    std::fs::write(&segments[0].part, &data[..400]).expect("part file");
    let manifest = Manifest {
        url: download.url.clone(),
        total: data.len() as u64,
        segments,
        validator: Some("\"old\"".to_string()),
    };
    std::fs::write(
        &download.manifest,
        serde_json::to_string(&manifest).expect("manifest"),
    )
    .expect("write manifest");

    run(silent(), Limits::default(), download.clone()).await;

    assert_eq!(
        download.info().status,
        Status::Completed,
        "error: {:?}",
        download.info().error
    );
    assert_eq!(std::fs::read(&dest).expect("destination"), data);

    let heads = requests_so_far(&requests);
    assert!(
        heads.iter().any(|head| head.contains("range: bytes=400-")),
        "the download must continue where it stopped: {heads:?}"
    );
    assert!(
        !heads
            .iter()
            .any(|head| head.contains("range: bytes=0-1023")),
        "the bytes on disk must not be fetched again: {heads:?}"
    );
    assert!(
        heads.iter().any(|head| head.contains("if-range: \"new\"")),
        "the resumed range must name the version the server serves now: {heads:?}"
    );

    let _ = std::fs::remove_dir_all(&dir);
}

/// The copy on the server grew. The bytes that are already on disk are the
/// first bytes of it, so they stay and only the rest is fetched.
#[tokio::test]
async fn a_resume_keeps_the_bytes_inside_the_file_the_server_has_now() {
    let old = sample_data();
    let mut grown = old.clone();
    grown.extend_from_slice(&old);
    let served = grown.clone();
    let (url, requests) = spawn_scripted_server(move |head, _| {
        let (start, end) = requested_range(head, served.len());
        Some(partial_response(&served, start, end, ""))
    });
    let dir = temp_dir("changed-size-resume");
    let dest = dir.join("out.bin");
    let download = Download::new(53, url, dest.clone(), 2, None, None).expect("download");

    // The run before this one saw the shorter copy and got 400 bytes in.
    let mut segments = segmenter::plan(old.len() as u64, 1, &dir, &download.stem);
    segments[0].downloaded = 400;
    std::fs::write(&segments[0].part, &old[..400]).expect("part file");
    let manifest = Manifest {
        url: download.url.clone(),
        total: old.len() as u64,
        segments,
        validator: Some("\"v1\"".to_string()),
    };
    std::fs::write(
        &download.manifest,
        serde_json::to_string(&manifest).expect("manifest"),
    )
    .expect("write manifest");

    run(silent(), Limits::default(), download.clone()).await;

    assert_eq!(
        download.info().status,
        Status::Completed,
        "error: {:?}",
        download.info().error
    );
    assert_eq!(std::fs::read(&dest).expect("destination"), grown);

    let heads = requests_so_far(&requests);
    assert!(
        heads
            .iter()
            .any(|head| head.contains("range: bytes=400-1023")),
        "the range continues where it stopped: {heads:?}"
    );
    assert!(
        heads
            .iter()
            .any(|head| head.contains("range: bytes=1024-2047")),
        "the tail the file gained is fetched: {heads:?}"
    );
    assert!(
        !heads
            .iter()
            .any(|head| head.contains("range: bytes=0-1023")),
        "the bytes below the new end must not be fetched again: {heads:?}"
    );

    let _ = std::fs::remove_dir_all(&dir);
}

/// A resume keeps the plan the run that made it wrote, and half of it can be
/// finished: the rest of the file then sits on half its connections, which is
/// half its speed. The bytes that are left are what decides, so they are cut
/// up until the file is on every connection it is allowed — without asking
/// for a byte that is already on disk.
#[tokio::test]
async fn a_resume_brings_the_file_back_to_its_connections() {
    // A linear congruential generator: its period is the whole address space,
    // so no two stretches of the file look alike and the range-head check
    // cannot mistake one range for another.
    let mut seed: u32 = 0x1234_5678;
    let data: Vec<u8> = (0..16 * 1024 * 1024u32)
        .map(|_| {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (seed >> 24) as u8
        })
        .collect();
    let (url, requests) = spawn_range_server(data.clone());
    let dir = temp_dir("resume-connections");
    let dest = dir.join("out.bin");
    let download = Download::new(54, url, dest.clone(), 8, None, None).expect("download");

    // Four ranges of four megabytes; the first two are complete.
    let mut segments = segmenter::plan(data.len() as u64, 4, &dir, &download.stem);
    assert_eq!(segments.len(), 4);
    for segment in segments.iter_mut().take(2) {
        let start = segment.start as usize;
        std::fs::write(&segment.part, &data[start..segment.end as usize]).expect("part");
        segment.downloaded = segment.len();
    }
    let on_disk: u64 = segments.iter().map(|segment| segment.downloaded).sum();
    let manifest = Manifest {
        url: download.url.clone(),
        total: data.len() as u64,
        segments,
        validator: None,
    };
    std::fs::write(
        &download.manifest,
        serde_json::to_string(&manifest).expect("manifest"),
    )
    .expect("write manifest");

    run(silent(), Limits::default(), download.clone()).await;

    assert_eq!(
        download.info().status,
        Status::Completed,
        "error: {:?}",
        download.info().error
    );
    assert_eq!(std::fs::read(&dest).expect("destination"), data);

    let heads = requests_so_far(&requests);
    let mut data_requests = 0usize;
    let mut lowest_start = u64::MAX;
    for head in &heads {
        let Some(line) = head.lines().find(|line| line.starts_with("range:")) else {
            continue;
        };
        // The probe asks for the first byte only.
        if line.contains("bytes=0-0") {
            continue;
        }
        data_requests += 1;
        let value = line.trim_start_matches("range: bytes=");
        let (start, _) = value.split_once('-').expect("a range");
        let start: u64 = start.trim().parse().expect("a start");
        lowest_start = lowest_start.min(start);
    }
    assert!(
        data_requests >= 8,
        "a resumed download must be back on its eight connections, it made {data_requests}"
    );
    assert_eq!(
        lowest_start, on_disk,
        "not a byte that is on disk may be asked for again"
    );

    let _ = std::fs::remove_dir_all(&dir);
}
