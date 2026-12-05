//! A reproducible benchmark for the download engine.
//!
//! It is deliberately self-contained: it serves its own file over a local
//! Range-capable HTTP server, so a run measures the engine, the loopback stack
//! and the disk rather than the internet. That is what separates an
//! application bottleneck from a network one, and it makes every number
//! repeatable on any machine. `--rate` and `--latency` make the local link
//! behave like a slower one.
//!
//! ```text
//! # every small scenario (a second or two each), three trials, results as JSON
//! cargo run --release -p idm-core --example download_bench -- suite --json out.json
//!
//! # the same with the large sizes, for a wide link
//! cargo run --release -p idm-core --example download_bench -- suite --full
//!
//! # a media track: many small fragments, as HLS and DASH deliver them
//! cargo run --release -p idm-core --example download_bench -- track --segments 40
//!
//! # the server alone, so another client can be measured against the very same
//! # file and URL (the benchmark driver uses this for the comparison)
//! cargo run --release -p idm-core --example download_bench -- serve --port 8117 --size 10000000
//!
//! # one engine run against any address, local or real
//! cargo run --release -p idm-core --example download_bench -- run --url URL
//! ```
//!
//! The payload is a repeating block, so a file of any size is served without
//! allocating it, and the downloaded file is verified byte for byte against
//! the same block after every trial.

mod metrics;
mod server;

use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Instant;

use futures_util::future::join_all;
use futures_util::StreamExt;
use idm_core::downloader::{self, Download, DownloadInfo, Reporter, Status};
use idm_core::limits::Limits;
use idm_core::media::download::{download_track_typed, TrackOutcome, TrackSource};
use idm_core::media::TrackSegment;

use metrics::{median, process_cpu_seconds, start_sampler, Scenario, Trial};
use server::{byte_at, Server, BLOCK};

/// A reporter that remembers whether the row reached a final state.
struct Quiet(std::sync::atomic::AtomicBool);

impl Reporter for Quiet {
    fn report(&self, info: &DownloadInfo) {
        if matches!(
            info.status,
            Status::Completed | Status::Failed | Status::Cancelled
        ) {
            self.0.store(true, Ordering::SeqCst);
        }
    }
}

struct RunSpec {
    url: String,
    size: u64,
    files: usize,
    connections: u32,
    work: PathBuf,
    /// Whether the bytes can be compared with the benchmark payload. A real
    /// address is not this payload, so its run is measured and not verified.
    verify: bool,
}

/// One download of the benchmark file, ended by the engine itself.
async fn bench_one(download: Arc<Download>, limits: Limits) -> Result<(), String> {
    let reporter: Arc<dyn Reporter> = Arc::new(Quiet(std::sync::atomic::AtomicBool::new(false)));
    downloader::run(reporter, limits, download.clone()).await;
    let info = download.info();
    match info.status {
        Status::Completed => Ok(()),
        other => Err(format!(
            "the download ended as {other:?}: {}",
            info.error.unwrap_or_else(|| "no message".to_string())
        )),
    }
}

async fn trial(spec: &RunSpec, limits: &Limits, server: Option<&Server>) -> Trial {
    let work = spec.work.join(format!("trial-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&work);

    let mut downloads = Vec::with_capacity(spec.files);
    for index in 0..spec.files {
        let dest = work.join(format!("file-{index}.bin"));
        match Download::new_in(
            index as u64,
            spec.url.clone(),
            dest,
            Some(&work),
            spec.connections,
            None,
            None,
        ) {
            Ok(download) => downloads.push(download),
            Err(error) => {
                return Trial {
                    bytes: 0,
                    files: spec.files,
                    connections: spec.connections,
                    seconds: 0.0,
                    ttfb_seconds: 0.0,
                    transfer_seconds: 0.0,
                    avg_mbps: 0.0,
                    transfer_mbps: 0.0,
                    peak_mbps: 0.0,
                    cpu_percent: 0.0,
                    peak_rss_bytes: 0,
                    http_connections: 0,
                    integrity: false,
                    error: Some(error),
                }
            }
        }
    }

    let cpu_before = process_cpu_seconds();
    let connections_before = server.map(Server::connections).unwrap_or(0);
    let started = Instant::now();
    let (sampler, samples) = start_sampler(downloads.clone(), started);

    // Every connection a plan may open, plus room for the probe, so the
    // global budget never becomes the thing being measured.
    let budget = (spec.connections as usize * spec.files + 8).max(16);
    limits.budget.resize(budget as u32);

    let runs = downloads
        .iter()
        .cloned()
        .map(|download| bench_one(download, limits.clone()));
    let outcomes = join_all(runs).await;

    let seconds = started.elapsed().as_secs_f64();
    let cpu_after = process_cpu_seconds();
    let connections_after = server.map(Server::connections).unwrap_or(0);
    drop(sampler);
    let samples = samples.join().unwrap_or(metrics::Samples {
        first_byte: None,
        last_byte: None,
        peak_mbps: 0.0,
        peak_rss: 0,
    });

    let error = outcomes.into_iter().find_map(|outcome| outcome.err());
    // A run against a real address has no known size; the downloaded total is
    // what the engine itself reports, and there is no payload to verify.
    let total = if spec.size > 0 {
        spec.size * spec.files as u64
    } else {
        downloads
            .iter()
            .map(|download| download.total.load(Ordering::SeqCst))
            .sum()
    };

    // Every byte the server promised, at the offset it promised it.
    let mut integrity = error.is_none();
    let mut integrity_error = None;
    if integrity && spec.verify && spec.size > 0 {
        for index in 0..spec.files {
            if let Err(problem) = verify(&work.join(format!("file-{index}.bin")), spec.size) {
                integrity = false;
                integrity_error = Some(format!("file {index}: {problem}"));
                break;
            }
        }
    }

    let first = samples.first_byte;
    let last = samples.last_byte;
    let transfer = match (first, last) {
        (Some(first), Some(last)) if last > first => last - first,
        _ => std::time::Duration::ZERO,
    };
    let transfer_seconds = transfer.as_secs_f64();

    let trial = Trial {
        bytes: if error.is_none() { total } else { 0 },
        files: spec.files,
        connections: spec.connections,
        seconds,
        ttfb_seconds: first.map(|d| d.as_secs_f64()).unwrap_or(0.0),
        transfer_seconds,
        avg_mbps: if seconds > 0.0 {
            total as f64 / seconds / 1_000_000.0
        } else {
            0.0
        },
        transfer_mbps: if transfer_seconds > 0.0 {
            total as f64 / transfer_seconds / 1_000_000.0
        } else {
            0.0
        },
        peak_mbps: samples.peak_mbps,
        cpu_percent: match (cpu_before, cpu_after) {
            (Some(before), Some(after)) if seconds > 0.0 => (after - before) / seconds * 100.0,
            _ => 0.0,
        },
        peak_rss_bytes: samples.peak_rss,
        http_connections: connections_after.saturating_sub(connections_before),
        integrity,
        error: error.or(integrity_error),
    };

    let _ = std::fs::remove_dir_all(&work);
    trial
}

/// Compare a downloaded file with the benchmark payload, in 1 MiB pieces.
///
/// The first byte that is not where it belongs is named, because "the file
/// differs" is not something a reader of the results can act on.
fn verify(path: &Path, size: u64) -> Result<(), String> {
    use std::io::Read;

    let mut file =
        std::fs::File::open(path).map_err(|error| format!("{}: {error}", path.display()))?;
    let length = file.metadata().map_err(|error| error.to_string())?.len();
    if length != size {
        return Err(format!("the file is {length} bytes, it should be {size}"));
    }
    let mut buffer = vec![0u8; BLOCK];
    let mut offset = 0u64;
    while offset < size {
        let want = (size - offset).min(BLOCK as u64) as usize;
        file.read_exact(&mut buffer[..want])
            .map_err(|error| format!("at byte {offset}: {error}"))?;
        for (index, byte) in buffer[..want].iter().enumerate() {
            let at = offset + index as u64;
            if *byte != byte_at(at) {
                return Err(format!(
                    "byte {at} is {byte}, the payload has {} there",
                    byte_at(at)
                ));
            }
        }
        offset += want as u64;
    }
    Ok(())
}

fn summarize(
    name: &str,
    size: u64,
    files: usize,
    connections: u32,
    rate: u64,
    trials: Vec<Trial>,
) -> Scenario {
    Scenario {
        name: name.to_string(),
        size,
        files,
        connections,
        rate,
        trials,
    }
}

fn print_scenario(scenario: &Scenario) {
    let avg = median(
        &scenario
            .trials
            .iter()
            .map(|t| t.avg_mbps)
            .collect::<Vec<_>>(),
    );
    let transfer = median(
        &scenario
            .trials
            .iter()
            .map(|t| t.transfer_mbps)
            .collect::<Vec<_>>(),
    );
    let peak = median(
        &scenario
            .trials
            .iter()
            .map(|t| t.peak_mbps)
            .collect::<Vec<_>>(),
    );
    let seconds = median(
        &scenario
            .trials
            .iter()
            .map(|t| t.seconds)
            .collect::<Vec<_>>(),
    );
    let ttfb = median(
        &scenario
            .trials
            .iter()
            .map(|t| t.ttfb_seconds * 1000.0)
            .collect::<Vec<_>>(),
    );
    let cpu = median(
        &scenario
            .trials
            .iter()
            .map(|t| t.cpu_percent)
            .collect::<Vec<_>>(),
    );
    let connections = median(
        &scenario
            .trials
            .iter()
            .map(|t| t.http_connections as f64)
            .collect::<Vec<_>>(),
    );
    let integrity = scenario.trials.iter().all(|t| t.integrity);
    println!(
        "{:<10} avg {:>9.2} MB/s  during {:>9.2}  peak {:>8.2}  {:>8.3} s  ttfb {:>7.1} ms  cpu {:>5.1}%  tcp {:<5.0} {}",
        scenario.name,
        avg,
        transfer,
        peak,
        seconds,
        ttfb,
        cpu,
        connections,
        if integrity { "ok" } else { "FAILED" }
    );
    for trial in &scenario.trials {
        if let Some(error) = &trial.error {
            println!("           failed: {error}");
        }
    }
}

fn flag(args: &[String], name: &str) -> Option<String> {
    args.iter()
        .position(|arg| arg == name)
        .and_then(|at| args.get(at + 1).cloned())
}

fn number(args: &[String], name: &str, fallback: u64) -> u64 {
    flag(args, name)
        .and_then(|value| value.parse().ok())
        .unwrap_or(fallback)
}

/// A media track: many small fragments fetched beside each other, the way HLS
/// and DASH deliver a video. This is where a per-fragment connection shows up
/// as a handshake paid for every fragment.
async fn track_trials(args: &[String]) {
    let segments = number(args, "--segments", 40).max(1) as usize;
    let segment_size = number(args, "--segment-size", 256 * 1024).max(1024);
    let connections = number(args, "--connections", 8).clamp(1, 32) as u32;
    let trials = number(args, "--trials", 3).max(1);
    let rate = number(args, "--rate", 0);
    let latency = number(args, "--latency", 0);
    // The control: the orchestration the media layer used before the fix —
    // one download (and one client) per fragment. Kept here so the two ways
    // of fetching a track can be measured on one binary and one server.
    let legacy = args.iter().any(|arg| arg == "--legacy");

    let server = match Server::start(0, segment_size, rate, latency).await {
        Ok(server) => server,
        Err(error) => {
            eprintln!("{error}");
            std::process::exit(1);
        }
    };
    let work = std::env::temp_dir().join("bdm-bench-track");
    let total = segment_size * segments as u64;

    println!(
        "track: {segments} fragments of {} KB, {connections} connections{}",
        segment_size / 1024,
        if legacy {
            ", one client per fragment"
        } else {
            ""
        }
    );
    let mut runs = Vec::new();
    for run in 0..trials {
        let _ = std::fs::remove_dir_all(&work);
        let stem = format!("track{run}");
        let dest = work.join(format!("{stem}.mp4"));
        let source = TrackSource {
            init: None,
            segments: (0..segments)
                .map(|index| TrackSegment {
                    url: server.url_for(&format!("seg{index}")),
                    range: None,
                })
                .collect(),
            dest: dest.clone(),
            work_dir: work.clone(),
            stem,
            connections,
            proxy: None,
            referer: None,
            headers: Vec::new(),
            header_origin: None,
            fingerprint: None,
        };
        let limits = Limits::default();
        limits.budget.resize(connections + 8);

        let cpu_before = process_cpu_seconds();
        let connections_before = server.connections();
        let started = Instant::now();
        let outcome = if legacy {
            legacy_track(&server, segments, connections, &work)
                .await
                .map_err(idm_core::media::download::TrackError::transient)
        } else {
            download_track_typed(limits, source, None, None).await
        };
        let seconds = started.elapsed().as_secs_f64();
        let cpu_after = process_cpu_seconds();
        let opened = server.connections() - connections_before;

        let length = std::fs::metadata(&dest).map(|meta| meta.len()).unwrap_or(0);
        let error = match outcome {
            Ok(TrackOutcome::Done) if legacy || length == total => None,
            Ok(TrackOutcome::Done) => {
                Some(format!("the track is {length} bytes, it should be {total}"))
            }
            Ok(TrackOutcome::Cancelled) => Some("the track was cancelled".to_string()),
            Err(error) => Some(error.to_string()),
        };
        let cpu = match (cpu_before, cpu_after) {
            (Some(before), Some(after)) if seconds > 0.0 => (after - before) / seconds * 100.0,
            _ => 0.0,
        };
        println!(
            "  run {run}: {:>9.2} MB/s  {:>8.3} s  tcp {:<4} cpu {:>5.1}%  {}",
            total as f64 / seconds / 1_000_000.0,
            seconds,
            opened,
            cpu,
            match &error {
                None => "ok".to_string(),
                Some(error) => format!("FAILED: {error}"),
            }
        );
        runs.push(serde_json::json!({
            "mbps": total as f64 / seconds / 1_000_000.0,
            "seconds": seconds,
            "httpConnections": opened,
            "cpuPercent": cpu,
            "bytes": total,
            "integrity": error.is_none(),
            "error": error,
        }));
    }
    let _ = std::fs::remove_dir_all(&work);

    if let Some(path) = flag(args, "--json") {
        let document = serde_json::json!({
            "label": flag(args, "--label").unwrap_or_else(|| "unlabelled".to_string()),
            "kind": "track",
            "segments": segments,
            "segmentSize": segment_size,
            "connections": connections,
            "latency": latency,
            "rate": rate,
            "oneClientPerFragment": legacy,
            "runs": runs,
        });
        if let Err(error) = std::fs::write(
            &path,
            serde_json::to_string_pretty(&document).expect("JSON"),
        ) {
            eprintln!("the results could not be written: {error}");
        } else {
            println!("written: {path}");
        }
    }
}

/// The control: every fragment as its own download with its own client, the
/// way the media layer fetched a track before the connections were shared.
/// It is written against the engine's public API, so it measures the same
/// engine and only the orchestration differs.
async fn legacy_track(
    server: &Server,
    segments: usize,
    connections: u32,
    work: &Path,
) -> Result<TrackOutcome, String> {
    let limits = Limits::default();
    limits.budget.resize(connections + 8);
    let fetches = (0..segments).map(|index| {
        let url = server.url_for(&format!("seg{index}"));
        let file = work.join(format!("legacy-{index}.mp4"));
        let limits = limits.clone();
        async move {
            let download = Download::new_in_with_headers(
                index as u64,
                url,
                file,
                Some(work),
                1,
                None,
                None,
                &[],
            )?;
            bench_one(download, limits).await
        }
    });
    let mut running = futures_util::stream::iter(fetches).buffer_unordered(connections as usize);
    while let Some(result) = running.next().await {
        result?;
    }
    Ok(TrackOutcome::Done)
}

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let command = args.first().map(String::as_str).unwrap_or("suite");

    // The engine's own diagnostics. A run that stalls or rolls a range back
    // says so here, which is what turns a slow number into a reason.
    let log_path = std::env::temp_dir().join("bdm-bench.log");
    let _ = std::fs::remove_file(&log_path);
    idm_core::log::open(log_path.clone());

    match command {
        "serve" => {
            let port = number(&args, "--port", 8117) as u16;
            let size = number(&args, "--size", 10 * 1024 * 1024);
            let rate = number(&args, "--rate", 0);
            let latency = number(&args, "--latency", 0);
            let server = match Server::start(port, size, rate, latency).await {
                Ok(server) => server,
                Err(error) => {
                    eprintln!("{error}");
                    std::process::exit(1);
                }
            };
            println!("READY {}", server.url());
            // Serve until the driver stops the process.
            loop {
                tokio::time::sleep(std::time::Duration::from_secs(3600)).await;
            }
        }
        "run" => {
            let Some(url) = flag(&args, "--url") else {
                eprintln!("run needs --url");
                std::process::exit(2);
            };
            let connections = number(&args, "--connections", 8) as u32;
            let trials = number(&args, "--trials", 1).max(1);
            let size = number(&args, "--size", 0);
            let work = std::env::temp_dir().join("bdm-bench-run");
            let spec = RunSpec {
                url,
                size,
                files: 1,
                connections,
                work,
                verify: false,
            };
            let limits = Limits::default();
            let mut results = Vec::new();
            for _ in 0..trials {
                results.push(trial(&spec, &limits, None).await);
            }
            println!(
                "{}",
                serde_json::to_string_pretty(&results).expect("the trial as JSON")
            );
        }
        "track" => track_trials(&args).await,
        _ => {
            let trials = number(&args, "--trials", 3).max(1) as usize;
            let rate = number(&args, "--rate", 0);
            let latency = number(&args, "--latency", 0);
            let quick = args.iter().any(|arg| arg == "--quick");
            let work = std::env::temp_dir().join("bdm-bench-suite");
            let limits = Limits::default();

            // Name, file size, how many files, connections per file. The
            // default sizes are small on purpose: they finish in a second or
            // two, so the suite can be run again and again on an ordinary
            // connection. `--full` is the large-file pass, for a wide link.
            let full = args.iter().any(|arg| arg == "--full");
            let mut plan: Vec<(&str, u64, usize, u32)> = if full {
                vec![
                    ("small", 10 * 1024 * 1024, 1, 8),
                    ("medium", 100 * 1024 * 1024, 1, 8),
                    ("large", 1024 * 1024 * 1024, 1, 8),
                    ("multiple", 100 * 1024 * 1024, 5, 8),
                    ("playlist", 10 * 1024 * 1024, 20, 4),
                ]
            } else {
                vec![
                    ("small", 2 * 1024 * 1024, 1, 8),
                    ("medium", 10 * 1024 * 1024, 1, 8),
                    ("large", 25 * 1024 * 1024, 1, 8),
                    ("multiple", 5 * 1024 * 1024, 5, 8),
                    ("playlist", 1024 * 1024, 20, 4),
                ]
            };
            if quick {
                plan.truncate(2);
            }

            let mut scenarios = Vec::new();
            // One server per scenario: it serves the exact size the scenario
            // asks for, so a "small file" is never a gigabyte.
            for (name, size, files, connections) in plan {
                let server = match Server::start(0, size, rate, latency).await {
                    Ok(server) => server,
                    Err(error) => {
                        eprintln!("{error}");
                        std::process::exit(1);
                    }
                };
                let spec = RunSpec {
                    url: server.url(),
                    size,
                    files,
                    connections,
                    work: work.clone(),
                    verify: true,
                };
                let mut runs = Vec::new();
                for _ in 0..trials {
                    runs.push(trial(&spec, &limits, Some(&server)).await);
                }
                drop(server);
                scenarios.push(summarize(name, size, files, connections, rate, runs));
            }

            for scenario in &scenarios {
                print_scenario(scenario);
            }

            println!("log: {}", log_path.display());

            if let Some(path) = flag(&args, "--json") {
                let document = serde_json::json!({
                    "label": flag(&args, "--label").unwrap_or_else(|| "unlabelled".to_string()),
                    "rate": rate,
                    "latency": latency,
                    "trials": trials,
                    "scenarios": scenarios,
                });
                if let Err(error) = std::fs::write(
                    &path,
                    serde_json::to_string_pretty(&document).expect("JSON"),
                ) {
                    eprintln!("the results could not be written: {error}");
                    std::process::exit(1);
                }
                println!("written: {path}");
            }
        }
    }
}
