//! The measuring half of the benchmark: samples, process cost and medians.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use idm_core::downloader::Download;
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Trial {
    pub bytes: u64,
    pub files: usize,
    pub connections: u32,
    pub seconds: f64,
    /// Seconds from the run starting to the first byte on disk.
    pub ttfb_seconds: f64,
    /// Seconds between the first byte and the last byte arriving.
    pub transfer_seconds: f64,
    pub avg_mbps: f64,
    /// The rate over the transfer window alone: what the connections carried
    /// while they were carrying anything, without the probe, the joining and
    /// the disk work that follows.
    pub transfer_mbps: f64,
    pub peak_mbps: f64,
    pub cpu_percent: f64,
    pub peak_rss_bytes: u64,
    /// TCP connections the benchmark server accepted during the trial.
    pub http_connections: u64,
    pub integrity: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Scenario {
    pub name: String,
    pub size: u64,
    pub files: usize,
    pub connections: u32,
    pub rate: u64,
    pub trials: Vec<Trial>,
}

pub struct Sampler {
    stop: Arc<AtomicBool>,
}

pub struct Samples {
    pub first_byte: Option<Duration>,
    pub last_byte: Option<Duration>,
    pub peak_mbps: f64,
    pub peak_rss: u64,
}

/// Sample the bytes and the process while the engine runs.
///
/// The sampler is a thread of its own rather than a task: the engine's
/// connections share the async pool with it, and a busy pool must not decide
/// whether a sample was taken. A sampling interval that drifts would decide
/// the peak rate rather than the download itself.
pub fn start_sampler(
    downloads: Vec<Arc<Download>>,
    started: Instant,
) -> (Sampler, std::thread::JoinHandle<Samples>) {
    let stop = Arc::new(AtomicBool::new(false));
    let running = stop.clone();
    let handle = std::thread::spawn(move || {
        let mut first_byte: Option<Duration> = None;
        let mut last_byte: Option<Duration> = None;
        let mut history: Vec<(Duration, u64)> = Vec::new();
        let mut peak_rss = 0u64;
        let mut previous = 0u64;
        while !running.load(Ordering::SeqCst) {
            let now = started.elapsed();
            let bytes: u64 = downloads.iter().map(|download| download.downloaded()).sum();
            if bytes > 0 {
                if first_byte.is_none() {
                    first_byte = Some(now);
                }
                if bytes > previous {
                    last_byte = Some(now);
                }
            }
            previous = bytes;
            history.push((now, bytes));
            peak_rss = peak_rss.max(process_rss().unwrap_or(0));
            std::thread::sleep(Duration::from_millis(10));
        }
        // The peak is taken over windows of at least 50 ms, so the first and
        // the last partial windows do not decide it.
        let mut peak_mbps = 0.0f64;
        let mut at = 0usize;
        for index in 0..history.len() {
            while at < index && (history[index].0 - history[at].0) < Duration::from_millis(50) {
                at += 1;
            }
            if at >= index {
                continue;
            }
            let span = (history[index].0 - history[at].0).as_secs_f64();
            let bytes = history[index].1.saturating_sub(history[at].1);
            if span > 0.03 {
                peak_mbps = peak_mbps.max(bytes as f64 / span / 1_000_000.0);
            }
        }
        Samples {
            first_byte,
            last_byte,
            peak_mbps,
            peak_rss,
        }
    });
    (Sampler { stop }, handle)
}

impl Drop for Sampler {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
    }
}

pub fn median(values: &[f64]) -> f64 {
    let mut sorted = values.to_vec();
    if sorted.is_empty() {
        return 0.0;
    }
    sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    sorted[sorted.len() / 2]
}

#[cfg(windows)]
pub fn process_cpu_seconds() -> Option<f64> {
    use windows_sys::Win32::Foundation::FILETIME;
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, GetProcessTimes};

    fn tenths(value: FILETIME) -> u64 {
        ((value.dwHighDateTime as u64) << 32) | value.dwLowDateTime as u64
    }
    let mut creation = FILETIME {
        dwLowDateTime: 0,
        dwHighDateTime: 0,
    };
    let mut exit = creation;
    let mut kernel = creation;
    let mut user = creation;
    let ok = unsafe {
        GetProcessTimes(
            GetCurrentProcess(),
            &mut creation,
            &mut exit,
            &mut kernel,
            &mut user,
        )
    };
    if ok == 0 {
        return None;
    }
    Some((tenths(kernel) + tenths(user)) as f64 / 10_000_000.0)
}

#[cfg(not(windows))]
pub fn process_cpu_seconds() -> Option<f64> {
    None
}

#[cfg(windows)]
pub fn process_rss() -> Option<u64> {
    use windows_sys::Win32::System::ProcessStatus::{
        GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS,
    };
    use windows_sys::Win32::System::Threading::GetCurrentProcess;

    let mut counters: PROCESS_MEMORY_COUNTERS = unsafe { std::mem::zeroed() };
    let ok = unsafe {
        GetProcessMemoryInfo(
            GetCurrentProcess(),
            &mut counters,
            std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32,
        )
    };
    if ok == 0 {
        None
    } else {
        Some(counters.WorkingSetSize as u64)
    }
}

#[cfg(not(windows))]
pub fn process_rss() -> Option<u64> {
    None
}
