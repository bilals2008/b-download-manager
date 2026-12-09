use super::*;
use crate::media::fixtures;
use crate::media::testserver::TestServer;
use std::sync::atomic::AtomicUsize;
use std::sync::Condvar;
use std::time::Duration;

fn temp_dir(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("idm-media-download-{tag}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("the test folder");
    dir
}

fn server() -> TestServer {
    TestServer::start_with_files(vec![
        ("/v/init.mp4".to_string(), fixtures::init()),
        ("/v/seg0.m4s".to_string(), fixtures::segment("SEG0")),
        ("/v/seg1.m4s".to_string(), fixtures::segment("SEG1")),
    ])
}

fn track(server: &TestServer, dir: &Path) -> TrackSource {
    TrackSource {
        init: Some(TrackSegment {
            url: server.url("/v/init.mp4"),
            range: None,
        }),
        segments: vec![
            TrackSegment {
                url: server.url("/v/seg0.m4s"),
                range: None,
            },
            TrackSegment {
                url: server.url("/v/seg1.m4s"),
                range: None,
            },
        ],
        dest: dir.join("film.ts"),
        work_dir: dir.to_path_buf(),
        stem: "film".to_string(),
        connections: 2,
        proxy: None,
        referer: None,
        headers: Vec::new(),
        header_origin: None,
        fingerprint: None,
    }
}

#[tokio::test]
async fn a_track_is_joined_in_order() {
    let dir = temp_dir("join");
    let server = server();
    let outcome = download_track(Limits::default(), track(&server, &dir), None, None)
        .await
        .expect("a track");
    assert_eq!(outcome, TrackOutcome::Done);

    let mut expected = fixtures::init();
    expected.extend(fixtures::segment("SEG0"));
    expected.extend(fixtures::segment("SEG1"));
    assert_eq!(
        std::fs::read(dir.join("film.ts")).expect("the track"),
        expected
    );
    assert!(!dir.join("film.init").exists(), "the pieces are gone");
    assert!(!dir.join("film.seg0").exists());
    assert!(!dir.join("film.seg1").exists());
    let _ = std::fs::remove_dir_all(&dir);
}

/// A server that answers only when two of its requests are open at the same
/// time, and reports the most it ever saw open together.
///
/// A track fetched one fragment after another can never satisfy that: its
/// first request waits alone until the wait runs out. The wait is bounded, so
/// a sequential run is slow rather than hung, and the count is what the test
/// reads.
fn barrier_server(body: Vec<u8>) -> (u16, Arc<AtomicUsize>) {
    use std::io::{Read, Write};

    let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind");
    let port = listener.local_addr().expect("addr").port();
    let most = Arc::new(AtomicUsize::new(0));
    let seen = most.clone();
    let gate = Arc::new((Mutex::new(0usize), Condvar::new()));
    let body = Arc::new(body);

    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { break };
            let most = seen.clone();
            let gate = gate.clone();
            let body = body.clone();
            std::thread::spawn(move || {
                let mut buf = [0u8; 4096];
                let Ok(read) = stream.read(&mut buf) else {
                    return;
                };
                let head = String::from_utf8_lossy(&buf[..read]).to_string();

                let (lock, ready) = &*gate;
                {
                    let mut open = lock.lock().expect("the gate");
                    *open += 1;
                    most.fetch_max(*open, Ordering::SeqCst);
                    if *open >= 2 {
                        ready.notify_all();
                    } else {
                        let _ = ready.wait_timeout(open, Duration::from_millis(1500));
                    }
                }

                let range = head
                    .lines()
                    .find(|line| line.to_ascii_lowercase().starts_with("range:"))
                    .and_then(|line| line.split(':').nth(1))
                    .map(|value| value.trim().trim_start_matches("bytes=").to_string());
                let (start, end) = match range {
                    Some(value) => {
                        let mut parts = value.split('-');
                        let start: usize = parts.next().unwrap_or("0").parse().unwrap_or(0);
                        let end: usize = parts
                            .next()
                            .unwrap_or("")
                            .parse()
                            .unwrap_or(body.len().saturating_sub(1))
                            .min(body.len().saturating_sub(1));
                        (start, end)
                    }
                    None => (0, body.len().saturating_sub(1)),
                };
                let slice = &body[start..=end];
                let response = format!(
                    "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {start}-{end}/{}\r\nAccept-Ranges: bytes\r\nConnection: close\r\n\r\n",
                    slice.len(),
                    body.len()
                );
                let _ = stream.write_all(response.as_bytes());
                let _ = stream.write_all(slice);
                let _ = stream.flush();
                let mut open = lock.lock().expect("the gate");
                *open = open.saturating_sub(1);
            });
        }
    });

    (port, most)
}

#[tokio::test]
async fn the_fragments_of_a_track_are_fetched_side_by_side() {
    let dir = temp_dir("parallel");
    let body: Vec<u8> = (0..64 * 1024u32).map(|value| (value % 251) as u8).collect();
    let (port, most) = barrier_server(body.clone());
    let address = |name: &str| format!("http://127.0.0.1:{port}/{name}");

    let outcome = download_track(
        Limits::default(),
        TrackSource {
            init: None,
            segments: vec![
                TrackSegment {
                    url: address("seg0.m4s"),
                    range: None,
                },
                TrackSegment {
                    url: address("seg1.m4s"),
                    range: None,
                },
            ],
            dest: dir.join("film.mp4"),
            work_dir: dir.clone(),
            stem: "film".to_string(),
            connections: 2,
            proxy: None,
            referer: None,
            headers: Vec::new(),
            header_origin: None,
            fingerprint: None,
        },
        None,
        None,
    )
    .await
    .expect("a track");

    assert_eq!(outcome, TrackOutcome::Done);
    assert!(
        most.load(Ordering::SeqCst) >= 2,
        "the fragments were fetched one after another"
    );
    let mut expected = body.clone();
    expected.extend(body);
    assert_eq!(
        std::fs::read(dir.join("film.mp4")).expect("the track"),
        expected,
        "the track is joined in playlist order"
    );
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test]
async fn a_cancelled_track_resumes_without_fetching_a_finished_segment_again() {
    let dir = temp_dir("resume");
    let server = server();
    let control = TrackControl::new();
    let stopper = control.clone();
    let sink: ProgressSink = Arc::new(move |progress| {
        if progress.segments_done >= 1 {
            stopper.cancel();
        }
    });

    let outcome = download_track(
        Limits::default(),
        track(&server, &dir),
        Some(control),
        Some(sink),
    )
    .await
    .expect("the first run");
    assert_eq!(outcome, TrackOutcome::Cancelled);
    assert!(
        !dir.join("film.ts").exists(),
        "no half track is put in place"
    );
    // The fragments are fetched side by side, so which one was finished when
    // the cancel arrived is a race. What has to hold either way is that a
    // finished fragment stays, and the resumed run does not fetch it again.
    let kept: Vec<(&str, u32)> = [("film.seg0", "/v/seg0.m4s"), ("film.seg1", "/v/seg1.m4s")]
        .into_iter()
        .filter(|(file, _)| dir.join(file).is_file())
        .map(|(_, path)| (path, server.count(path)))
        .collect();
    assert!(!kept.is_empty(), "a finished fragment stays");

    let outcome = download_track(Limits::default(), track(&server, &dir), None, None)
        .await
        .expect("the resumed run");
    assert_eq!(outcome, TrackOutcome::Done);
    for (path, fetched) in kept {
        assert_eq!(
            server.count(path),
            fetched,
            "a finished fragment is not fetched again: {path}"
        );
    }

    let mut expected = fixtures::init();
    expected.extend(fixtures::segment("SEG0"));
    expected.extend(fixtures::segment("SEG1"));
    assert_eq!(
        std::fs::read(dir.join("film.ts")).expect("the track"),
        expected
    );
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test]
async fn byte_ranges_are_fetched_from_one_resource() {
    let dir = temp_dir("ranges");
    let bytes: Vec<u8> = (0..300u32).map(|value| (value % 251) as u8).collect();
    let server = TestServer::start_with_files(vec![("/all.ts".to_string(), bytes.clone())]);
    let url = server.url("/all.ts");

    let outcome = download_track(
        Limits::default(),
        TrackSource {
            init: None,
            segments: vec![
                TrackSegment {
                    url: url.clone(),
                    range: Some((0, 99)),
                },
                TrackSegment {
                    url: url.clone(),
                    range: Some((100, 199)),
                },
                TrackSegment {
                    url: url.clone(),
                    range: Some((200, 299)),
                },
            ],
            dest: dir.join("all.ts"),
            work_dir: dir.clone(),
            stem: "all".to_string(),
            connections: 2,
            proxy: None,
            referer: None,
            headers: Vec::new(),
            header_origin: None,
            fingerprint: None,
        },
        None,
        None,
    )
    .await
    .expect("a ranged track");
    assert_eq!(outcome, TrackOutcome::Done);
    assert_eq!(std::fs::read(dir.join("all.ts")).expect("the track"), bytes);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test]
async fn a_protected_init_segment_is_refused_before_any_media() {
    let dir = temp_dir("protected");
    let server = TestServer::start_with_files(vec![
        ("/v/init.mp4".to_string(), b"    pssh    ".to_vec()),
        ("/v/seg0.m4s".to_string(), fixtures::segment("SEG0")),
    ]);
    let source = TrackSource {
        init: Some(TrackSegment {
            url: server.url("/v/init.mp4"),
            range: None,
        }),
        segments: vec![TrackSegment {
            url: server.url("/v/seg0.m4s"),
            range: None,
        }],
        dest: dir.join("film.mp4"),
        work_dir: dir.clone(),
        stem: "film".to_string(),
        connections: 2,
        proxy: None,
        referer: None,
        headers: Vec::new(),
        header_origin: None,
        fingerprint: None,
    };
    let error = download_track(Limits::default(), source, None, None)
        .await
        .expect_err("protected");
    assert!(error.contains("protected"), "the message was: {error}");
    assert!(!dir.join("film.mp4").exists());
    assert_eq!(
        server.count("/v/seg0.m4s"),
        0,
        "no media is fetched from a protected init"
    );
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test]
async fn a_flaky_server_is_survived_and_no_part_files_are_left() {
    let dir = temp_dir("flaky");
    let server = server();
    server.fail_next("/v/init.mp4", 500);
    server.fail_next("/v/seg0.m4s", 500);
    server.drop_next("/v/seg1.m4s", 5);

    let outcome = download_track(Limits::default(), track(&server, &dir), None, None)
        .await
        .expect("the retries");
    assert_eq!(outcome, TrackOutcome::Done);

    let mut expected = fixtures::init();
    expected.extend(fixtures::segment("SEG0"));
    expected.extend(fixtures::segment("SEG1"));
    assert_eq!(
        std::fs::read(dir.join("film.ts")).expect("the track"),
        expected
    );

    for entry in std::fs::read_dir(&dir).expect("the folder").flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        assert!(
            !name.contains(".part") && !name.ends_with(".idm.json"),
            "an orphan resume file was left: {name}"
        );
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test]
async fn a_cookie_that_the_site_needs_is_sent_and_never_echoed() {
    let server = server();
    server.require("/v/seg0.m4s", "cookie", "session=abc");
    let origin = format!("http://127.0.0.1:{}", server.port());

    let dir = temp_dir("cookie");
    let mut source = track(&server, &dir);
    source.segments.truncate(1);
    source.headers = vec![("cookie".to_string(), "session=abc".to_string())];
    source.header_origin = Some(origin.clone());
    download_track(Limits::default(), source, None, None)
        .await
        .expect("the cookie is enough");
    let _ = std::fs::remove_dir_all(&dir);

    let dir = temp_dir("cookie-missing");
    let mut source = track(&server, &dir);
    source.segments.truncate(1);
    source.header_origin = Some(origin);
    let error = download_track(Limits::default(), source, None, None)
        .await
        .expect_err("the site refuses an anonymous request");
    assert!(error.contains("403"), "the message was: {error}");
    assert!(
        !error.contains("session=abc"),
        "the cookie value must not be echoed: {error}"
    );
    assert!(!dir.join("film.ts").exists());
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test]
async fn headers_travel_only_to_their_origin() {
    let server = server();
    let origin = format!("http://127.0.0.1:{}", server.port());

    let dir = temp_dir("headers-same");
    let mut source = track(&server, &dir);
    source.segments.truncate(1);
    source.headers = vec![("cookie".to_string(), "a=b".to_string())];
    source.header_origin = Some(origin);
    download_track(Limits::default(), source, None, None)
        .await
        .expect("a track");
    assert_eq!(
        server.header("/v/seg0.m4s", "cookie").as_deref(),
        Some("a=b"),
        "the manifest's origin receives its cookie"
    );
    let _ = std::fs::remove_dir_all(&dir);

    let dir = temp_dir("headers-other");
    let mut source = track(&server, &dir);
    source.init = None;
    source.segments = vec![TrackSegment {
        url: server.url("/v/seg1.m4s"),
        range: None,
    }];
    source.headers = vec![("cookie".to_string(), "secret=1".to_string())];
    source.header_origin = Some("https://other.example".to_string());
    download_track(Limits::default(), source, None, None)
        .await
        .expect("a track");
    assert_eq!(
        server.header("/v/seg1.m4s", "cookie"),
        None,
        "another origin never receives the cookie"
    );
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test]
async fn a_refused_segment_is_a_failure_and_puts_no_track_in_place() {
    let dir = temp_dir("refused");
    let server = server();
    server.fail("/v/seg1.m4s", 403);
    let error = download_track(Limits::default(), track(&server, &dir), None, None)
        .await
        .expect_err("a refused segment");
    assert!(error.contains("403"), "the message was: {error}");
    assert!(!dir.join("film.ts").exists());
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test]
async fn a_refused_segment_is_reported_as_a_denial_not_only_as_words() {
    let dir = temp_dir("denied");
    let server = server();
    server.fail("/v/seg1.m4s", 403);
    let error = download_track_typed(Limits::default(), track(&server, &dir), None, None)
        .await
        .expect_err("a refused segment");
    assert!(error.is_denial(), "the problem was: {:?}", error.problem);
    assert!(
        error.message.contains("403"),
        "the message was: {}",
        error.message
    );
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test]
async fn the_bytes_of_another_representation_are_dropped() {
    let dir = temp_dir("representation");
    let server = server();
    let mut first = track(&server, &dir);
    first.fingerprint = Some("137|mp4|avc1|10".to_string());
    first.segments.truncate(1);
    download_track_typed(Limits::default(), first, None, None)
        .await
        .expect("the first track");
    assert!(dir.join("film.ts").is_file(), "the first track is in place");

    // A finished track of the old representation sits in the way. It must
    // not be accepted as this run's result.
    std::fs::write(dir.join("film.ts"), b"another representation").expect("the old track");
    let fetched = server.count("/v/seg0.m4s");

    let mut second = track(&server, &dir);
    second.fingerprint = Some("140|mp4|avc1|99".to_string());
    second.segments.truncate(1);
    download_track_typed(Limits::default(), second, None, None)
        .await
        .expect("the second track");

    assert!(
        server.count("/v/seg0.m4s") > fetched,
        "a segment of the other representation is fetched again"
    );
    let mut expected = fixtures::init();
    expected.extend(fixtures::segment("SEG0"));
    assert_eq!(
        std::fs::read(dir.join("film.ts")).expect("the track"),
        expected,
        "the file is this representation, not the old one"
    );
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test]
async fn the_bytes_of_the_same_representation_are_kept() {
    let dir = temp_dir("representation-same");
    let server = server();
    let control = TrackControl::new();
    let stopper = control.clone();
    let sink: ProgressSink = Arc::new(move |progress| {
        if progress.segments_done >= 1 {
            stopper.cancel();
        }
    });
    let mut first = track(&server, &dir);
    first.fingerprint = Some("137|mp4|avc1|10".to_string());
    assert_eq!(
        download_track_typed(Limits::default(), first, Some(control), Some(sink))
            .await
            .expect("the first run"),
        TrackOutcome::Cancelled
    );
    // Which fragment the cancel left finished is a race now that fragments
    // are fetched side by side; every fragment that is on disk must survive
    // the resumed run.
    let kept: Vec<(&str, u32)> = [("film.seg0", "/v/seg0.m4s"), ("film.seg1", "/v/seg1.m4s")]
        .into_iter()
        .filter(|(file, _)| dir.join(file).is_file())
        .map(|(_, path)| (path, server.count(path)))
        .collect();
    assert!(!kept.is_empty(), "a finished fragment stays");

    let mut second = track(&server, &dir);
    second.fingerprint = Some("137|mp4|avc1|10".to_string());
    assert_eq!(
        download_track_typed(Limits::default(), second, None, None)
            .await
            .expect("the resumed run"),
        TrackOutcome::Done
    );
    for (path, fetched) in kept {
        assert_eq!(
            server.count(path),
            fetched,
            "a finished fragment of the same representation is not fetched again: {path}"
        );
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_segment_failure_is_named_once() {
    // The engine already says "segment 0 failed"; the track must not put its
    // own segment in front of that sentence a second time.
    let engine = TrackError::denied(
        "segment 0 failed: the server refused the request (403); the link may have expired",
    );
    let named = with_segment(engine.clone(), 0);
    assert_eq!(named.message, engine.message);
    assert_eq!(named.message.matches("segment 0 failed").count(), 1);

    // A failure that names no segment is still given one.
    let plain = TrackError::denied("the server refused the request (403)");
    assert_eq!(
        with_segment(plain, 2).message,
        "segment 2 failed: the server refused the request (403)"
    );
}
