# Download benchmarks

A repeatable measurement of the download engine, and the record of what the
measurements found. The engine's benchmark lives in
`crates/idm-core/examples/download_bench/`; `scripts/bench-download.mjs` runs
it and compares two runs.

## What is measured, and what is not

The benchmark serves its own file over a Range-capable HTTP server on
`127.0.0.1`. That is deliberate: a run measures **the engine, the disk and the
local stack**, never the reader's internet. A slow download has two possible
causes — a slow connection or a slow application — and only a test that removes
the first can say which one it is. `--rate` and `--latency` put a slower link
back under the test in a controlled way.

Every trial verifies the downloaded file byte for byte against the payload the
server generated, so a fast run that wrote the wrong bytes is a failure, not a
result.

| Metric | How it is taken |
| --- | --- |
| Average speed | bytes ÷ total wall time |
| Speed during the transfer | bytes ÷ time between the first and the last byte on disk |
| Peak speed | the fastest 50 ms window |
| Time to first byte | run start → first byte on disk |
| Completion time | run start → the engine reports the row finished |
| CPU | the process's own user + kernel time ÷ wall time |
| Peak memory | the process's working set, sampled every 10 ms |
| TCP connections | counted by the benchmark server |
| Integrity | the file compared with the payload, byte for byte |

## Running it

```bash
# the small suite (2 MB, 10 MB, 25 MB, 5 × 5 MB, 20 × 1 MB), three trials each
node scripts/bench-download.mjs run --label after

# the media track: 40 fragments of 256 KB, 40 ms link, both orchestrations
node scripts/bench-download.mjs track --label after-track

# the large pass (10 MB, 100 MB, 1 GB, 5 × 100 MB), only on a wide link
node scripts/bench-download.mjs run --label after --full

# before and after, from the JSON the two runs wrote
node scripts/bench-download.mjs compare benchmarks/before-local.json benchmarks/after-local.json
```

`run` writes `benchmarks/<label>-local.json`, `<label>-wan.json` (5 MB/s per
connection, 40 ms round trip) and `<label>-curl.json`, which is `curl` against
the same server and file: one connection, the reference client.

The raw benchmark takes the same flags:

```bash
cargo run --release -p idm-core --example download_bench -- suite --trials 3 --json out.json
cargo run --release -p idm-core --example download_bench -- suite --rate 5000000 --latency 40
cargo run --release -p idm-core --example download_bench -- track --segments 40 --legacy
cargo run --release -p idm-core --example download_bench -- run --url https://example.com/file --connections 8
```

`--legacy` is the control for the media track: it fetches every fragment as
its own download with its own HTTP client, which is the orchestration the
media layer used before the fix. It is written against the engine's public API,
so both sides measure the same engine and only the orchestration differs.

`run --url` measures any address for real. Use it for a wide-link check; it is
not part of the suite because it depends on the internet and cannot be
repeated exactly. It measures the engine against that address and does not
compare the file with the payload — `bytes` and `integrity` describe what the
engine reported, not what the server sent.

## The baselines

Measured on 4 December 2026, on the development machine (Windows, release
build, local loopback). Three to five trials, medians reported.

### Media (HLS/DASH): 40 fragments of 256 KB, 8 at a time, 40 ms link

| Metric | One client per fragment | One client per track | Improvement |
| --- | ---: | ---: | ---: |
| Average speed | 8.71 MB/s | 11.48 MB/s | **+31.8 %** |
| Completion time | 1.204 s | 0.914 s | **−24.1 %** |
| TCP connections opened | 44 | 10 | **−77 %** |
| CPU | 36.3 % | 34.0 % | within noise |

The connection count is the cause and the speed is the effect: forty-one of
those connections were handshakes for fragments that could have used the
connection the previous fragment left open. On a real address each handshake
also carries a TLS round trip, which loopback does not charge for, so a real
connection saves more than this.

### Plain HTTP ranges: 8 connections, 5 MB/s per connection, 40 ms link

| Scenario | Before, during transfer | After, during transfer | Link used |
| --- | ---: | ---: | ---: |
| 10 MB | 38.18 MB/s | 38.29 MB/s | 8 × 5 = 40 MB/s |
| 25 MB | 40.10 MB/s | 39.62 MB/s | 100 % |
| 5 × 5 MB | 83.31 MB/s | 85.88 MB/s | 25 connections |
| 20 × 1 MB | 71.93 MB/s | 73.71 MB/s | 20 connections |

The plain path **already used the link**: eight ranges reached exactly eight
times the per-connection rate, and no change moved it. That is a result worth
recording as much as a speedup: for a single HTTP file the engine is not the
bottleneck, and the remaining difference against another manager on the same
file is the number of connections it is allowed, not the code that uses them.
The `run` and `suite` output shows `learnedConnections` per row for the same
reason: a host that once answered a range request with the whole file is
remembered and asked for one connection, and `reset_learned_host` forgets it.

The local (unpaced) suite is bound by the disk — 153 MB/s sustained write on
this machine — once the transfer passes it, so its numbers are for comparing
two builds, not for judging the network. The WAN-emulated run is the one that
measures bandwidth use.

### A real file over a real connection (10 MB, `proof.ovh.net`)

Measured on 4 December 2026 on a slow home link (~0.6 MB/s), three trials:

| | Median speed | Trials |
| --- | ---: | ---: |
| curl, one connection | 0.58 MB/s | 0.58, 0.80, 0.34 |
| engine, 8 connections, before the head-check fix | 0.35 MB/s | 0.35, 0.21, 0.38 |
| engine, 8 connections, after the head-check fix | 0.88 MB/s | 0.88, 0.81, 1.19 |

The file is all zeros, and that is what exposed the bug: `verify::check`
compares the first 512 bytes of every range with the first 512 bytes of the
file, and on a file whose head is one repeated value every range matches. The
engine concluded that each range had been answered with the head of the file,
gave the ranges back, and fetched the whole file again on one connection — the
log says `the data of the ranges did not match, the download goes on with one
connection`. A head of one value is now not judged at all, and the same file
is fetched **2.5 times faster**, faster than curl's single connection on the
same link. Sparse images, padded installers and preallocated containers have
the same head, so the fix is not about this one server.

## What changed because of these numbers

- **One HTTP client per media track** instead of one per fragment
  (`crates/idm-core/src/media/download/segment.rs`). A client owns the
  connection pool, so a client per fragment was a connection and a handshake
  per fragment. `Source::http_clients` / `Source::http_with` and
  `Download::new_in_with_source` let the media layer share it. Fragments that
  may carry different page headers still get their own client.
- **The join buffer is 1 MiB, not 11 KB** (`downloader/assembly.rs`). The old
  size was the reference binary's stack buffer; joining a 100 MB file paid for
  nine thousand reads and writes.
- **A media window reports progress ten times a second, not once per piece of
  the response** (`media/download/segment.rs`). Every report locks the job and
  reaches the window.
- **A file whose head is one repeated value is no longer judged against that
  head** (`verify.rs`). All-zero and padded files matched every range, so the
  ranges were given back and the file was fetched twice.

## Limits

- Loopback has no TLS, no middleboxes and no loss. The suite measures the
  engine; it cannot measure a provider's per-connection throttling.
- The 20-file "playlist" scenario is twenty jobs of the engine, not YouTube.
  Resolving a real page is a network action and is not in a benchmark that must
  be repeatable offline. A real playlist is measured by running the desktop
  app and comparing wall time and `cargo`-side logs.
- The media track uses the same fragment download path as HLS and DASH, and the
  same engine a YouTube file goes through (`run_files` is two whole-file
  downloads). It does not reproduce a provider's address renewal.
