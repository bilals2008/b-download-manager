//! The benchmark's HTTP server: a file of any size, served in ranges.
//!
//! It is deliberately small and local. Every run is against the same bytes and
//! the same rules, so a difference between two builds is the engine and not
//! the internet. `--rate` and `--latency` make a fast local link behave like a
//! slower one, which is what a reader's connection actually is.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

/// The payload, repeated to make a file of any size. It is a multiple of the
/// pattern's 251-byte period, so a byte's value depends only on its absolute
/// offset and not on where the window it came from began.
pub const BLOCK: usize = 251 * 4096;

pub fn block() -> Vec<u8> {
    (0..BLOCK).map(|i| (i % 251) as u8).collect()
}

/// The byte at an absolute offset of the benchmark file.
pub fn byte_at(offset: u64) -> u8 {
    (offset % 251) as u8
}

pub struct Server {
    port: u16,
    stop: Arc<AtomicBool>,
    /// TCP connections accepted since the server started. A track that opens
    /// one connection per fragment and a track that reuses eight show up here
    /// as different numbers, measured rather than assumed.
    accepted: Arc<AtomicU64>,
}

impl Server {
    pub async fn start(
        port: u16,
        size: u64,
        rate: u64,
        latency: u64,
    ) -> Result<Self, String> {
        let listener = TcpListener::bind(("127.0.0.1", port))
            .await
            .map_err(|error| format!("the benchmark server could not bind: {error}"))?;
        let port = listener
            .local_addr()
            .map_err(|error| error.to_string())?
            .port();
        let stop = Arc::new(AtomicBool::new(false));
        let accepted = Arc::new(AtomicU64::new(0));
        let running = stop.clone();
        let counted = accepted.clone();
        tokio::spawn(async move {
            loop {
                if running.load(Ordering::SeqCst) {
                    break;
                }
                let Ok((stream, _)) = listener.accept().await else {
                    break;
                };
                counted.fetch_add(1, Ordering::SeqCst);
                tokio::spawn(async move {
                    let _ = serve(stream, size, rate, latency).await;
                });
            }
        });
        Ok(Self {
            port,
            stop,
            accepted,
        })
    }

    pub fn url(&self) -> String {
        format!("http://127.0.0.1:{}/file.bin", self.port)
    }

    pub fn url_for(&self, path: &str) -> String {
        format!("http://127.0.0.1:{}/{path}", self.port)
    }

    /// TCP connections accepted so far.
    pub fn connections(&self) -> u64 {
        self.accepted.load(Ordering::SeqCst)
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
    }
}

/// Serve one connection, keep-alive, until the client closes it.
async fn serve(
    mut stream: TcpStream,
    size: u64,
    rate: u64,
    latency: u64,
) -> std::io::Result<()> {
    let _ = stream.set_nodelay(true);
    // The connection itself costs a round trip: a TCP handshake, and on a real
    // address a TLS one. Charging it here is what makes a reused connection
    // worth more than a fresh one.
    if latency > 0 {
        tokio::time::sleep(Duration::from_millis(latency)).await;
    }
    let mut buffer: Vec<u8> = Vec::with_capacity(4096);
    let mut chunk = [0u8; 4096];
    loop {
        let end = loop {
            if let Some(at) = buffer.windows(4).position(|window| window == b"\r\n\r\n") {
                break at + 4;
            }
            let read = stream.read(&mut chunk).await?;
            if read == 0 {
                return Ok(());
            }
            buffer.extend_from_slice(&chunk[..read]);
            if buffer.len() > 64 * 1024 {
                return Ok(());
            }
        };

        let head = String::from_utf8_lossy(&buffer[..end]).to_string();
        buffer.drain(..end);
        let range = head
            .split("\r\n")
            .find_map(|line| {
                let (name, value) = line.split_once(':')?;
                if !name.eq_ignore_ascii_case("range") {
                    return None;
                }
                parse_range(value.trim())
            })
            .unwrap_or((0, u64::MAX));

        // A real link answers after a round trip. The delay is paid per
        // request, so a plan that opens more connections than it needs shows
        // up in the total time.
        if latency > 0 {
            tokio::time::sleep(Duration::from_millis(latency)).await;
        }

        let (status, from, to) = if range.0 >= size {
            ("416 Range Not Satisfiable", 0, 0)
        } else {
            ("206 Partial Content", range.0, range.1.min(size - 1))
        };

        let mut head = format!("HTTP/1.1 {status}\r\n");
        head.push_str("Accept-Ranges: bytes\r\n");
        head.push_str("ETag: \"benchmark\"\r\n");
        head.push_str("Last-Modified: Wed, 01 Jan 2025 00:00:00 GMT\r\n");
        head.push_str("Connection: keep-alive\r\n");
        if status.starts_with("416") {
            head.push_str(&format!("Content-Range: bytes */{size}\r\n"));
            head.push_str("Content-Length: 0\r\n\r\n");
            stream.write_all(head.as_bytes()).await?;
            continue;
        }
        let length = to - from + 1;
        head.push_str(&format!(
            "Content-Range: bytes {from}-{to}/{size}\r\nContent-Length: {length}\r\n\r\n"
        ));
        stream.write_all(head.as_bytes()).await?;

        stream_body(&mut stream, from, length, rate).await?;
    }
}

/// Write `length` bytes of the benchmark payload starting at `from`.
async fn stream_body(
    stream: &mut TcpStream,
    from: u64,
    length: u64,
    rate: u64,
) -> std::io::Result<()> {
    let block = block();
    // A small write for a paced run keeps the sleeps short; a big one for an
    // unpaced run keeps the syscalls out of the measurement.
    let step: u64 = if rate > 0 { 64 * 1024 } else { 256 * 1024 };
    let started = Instant::now();
    let mut sent = 0u64;

    while sent < length {
        let want = step.min(length - sent) as usize;
        let offset = (from + sent) as usize % BLOCK;
        let first = (BLOCK - offset).min(want);
        let mut piece = Vec::with_capacity(want);
        piece.extend_from_slice(&block[offset..offset + first]);
        if first < want {
            piece.extend_from_slice(&block[..want - first]);
        }
        stream.write_all(&piece).await?;
        sent += want as u64;

        if rate > 0 {
            let target = Duration::from_secs_f64(sent as f64 / rate as f64);
            let elapsed = started.elapsed();
            if target > elapsed {
                tokio::time::sleep(target - elapsed).await;
            }
        }
    }
    stream.flush().await
}

/// `bytes=<from>-<to>`, `bytes=<from>-`.
fn parse_range(value: &str) -> Option<(u64, u64)> {
    let rest = value.strip_prefix("bytes=")?;
    let (from, to) = rest.split_once('-')?;
    let from: u64 = from.trim().parse().ok()?;
    let to = if to.trim().is_empty() {
        u64::MAX
    } else {
        to.trim().parse().ok()?
    };
    Some((from, to))
}
