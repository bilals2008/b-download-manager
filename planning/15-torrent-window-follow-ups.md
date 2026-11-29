# Torrent window: follow-ups

The torrent window was redesigned as a modern client: a rail with search,
filters and sorting, a hero with the live meter and speeds, five pages
(Overview, Files, Pieces, Peers, Trackers), an inline remove confirmation and
a right-click menu. This file records what that pass shipped and, more
importantly, the torrent-client features that are still missing, so the next
agent starts from the same list instead of rediscovering it.

Measured against the source on 29 November 2026.

## What the redesign shipped

| Piece | Where |
|---|---|
| Rail: search, All/Active/Done, sort (Recent, Name, Size, Progress), row context menu, arrow keys | `src/components/windows/torrent/torrent-rail.tsx`, `torrent-job-list.tsx`, `torrent-context-menu.tsx` |
| Hero: name, percent, meter, Down/Up/Peers/Left, activity chart | `torrent-hero.tsx`, `torrent-activity.ts` |
| Overview: piece map, facts, live peers table, connection line | `torrent-overview.tsx`, `torrent-connection.tsx`, `torrent-peers-table.tsx` |
| Files: keep/drop a file through `torrent_set_files`, sort by name/size/progress | `torrent-files.tsx`, `torrent-actions.ts` |
| Peers: sortable columns, connected dot, per-peer speeds | `torrent-peers-table.tsx` |
| Smaller controls: copy magnet / hash / path, export `.torrent`, pause and resume, recheck | `torrent-context-menu.tsx`, `src-tauri/src/torrent.rs` |
| Notifications when a torrent finishes or fails, window closed | `src-tauri/src/torrent_notify.rs` |
| Font-size tokens survive `cn()` | `src/lib/utils.ts` (`extendTailwindMerge`) |

## Still missing

Each entry names what the reader cannot do today, why it matters, and the
module the change belongs in. None of them may be faked in the window: a
control that draws but changes nothing is worse than a missing one.

### 1. Piece availability

The piece map says what this machine has, not what the swarm has. Clients put
the peer count per piece beside the map, which is the answer to "why is this
one piece stuck".

- **Why**: a torrent at 60% with every peer missing the same pieces looks
  identical to a torrent with a slow peer.
- **Touches**: `crates/idm-torrent/src/peerconn.rs` (bitfields are consumed
  there and never kept), `engine.rs` (per-job tally), `session/mod.rs` (a
  compact payload — one byte a piece, base64), `piece-grid.tsx` (draw it).
- **Done when**: a job with two peers of different bitfields shows a map whose
  cells carry 0, 1 or 2 and the payload stays small for a 100k-piece torrent.

### 2. Per-torrent speed limits and ratio targets

Only the whole session has an upload cap, and only the session has a ratio
that stops seeding. A reader on a metered line cannot say "this torrent may
use 100 kB/s and seed until ratio 1.5".

- **Why**: shared connections are the normal case, and the current global
  switch trades one torrent against every other.
- **Touches**: `engine.rs` (`Limits` is one value for the session),
  `peerconn.rs` (the upload limiter is applied per connection),
  `session/mod.rs` (per-job limits), the job's page for the controls, and
  `TorrentJob` so the window can show what is set.
- **Done when**: two jobs with different caps each stay under their own, shown
  by measured speed, and a per-job ratio stops that job's upload only.

### 3. Torrent queue, priorities and maximum active

Every torrent starts at once. There is no order, no "wait your turn", no
ceiling on how many download together, and no priority to reorder them.

- **Why**: ten torrents at once is slower than two, and the app-level queue in
  `src-tauri/src/queue.rs` covers plain downloads only.
- **Touches**: a scheduler in `crates/idm-torrent/src/session/mod.rs`,
  a `priority` and `max_active` in `TorrentSettings`, pause/resume driven by
  the scheduler instead of the reader, the rail for the order and the settings
  page for the ceiling.
- **Done when**: with a ceiling of two, a third torrent stays paused with a
  queued status and starts by itself when a slot frees.

### 4. Recheck progress

`Recheck` hashes every file and returns when it is done; the button spins and
nothing else moves. On a 50 GB torrent the window looks frozen.

- **Why**: a reader cannot tell a slow check from a hung one, and the answer
  decides whether they wait or restart.
- **Touches**: `crates/idm-torrent/src/storage.rs` (`pieces_on_disk` hashes
  without reporting), `session/mod.rs` (run it off the command thread and keep
  a counter), `TorrentJob` plus the hero and the piece map.
- **Done when**: the page shows "checked 4 200 of 9 000 pieces" and the map
  fills as pieces pass.

### 5. Peer flags, source, ban and disconnect

The peer table shows an address, a client, a percentage and two speeds.
There is no seed/leech mark, no encryption state, no record of how the peer
was found, no way to drop a connection and no blocklist.

- **Why**: a peer sending nothing while holding the pieces is the usual reason
  a torrent stalls, and today the only cure is stopping the job.
- **Touches**: `crate::peer::PeerInfo` (new fields), `peerconn.rs` (report the
  handshake and the encryption), `tracker.rs` / `dht` / `lpd` (name the
  source), `session/mod.rs` (a banned set consulted before dialling and a
  disconnect command), `torrent-peers-table.tsx` (the marks and the two
  commands).
- **Done when**: a banned peer is never dialled again in the same run, and a
  disconnect drops the connection without pausing the job.

## Order

1. Recheck progress and peer flags are the cheapest and answer the two
   questions readers ask most ("is it stuck?" and "who is not sending?").
2. Availability next: it shares the peer plumbing the flags need.
3. Per-torrent limits, then the queue: both change how a job is started and
   stopped, so they land after the read-only work.
