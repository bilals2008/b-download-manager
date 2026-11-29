import { Tooltip } from "@/components/ui/tooltip";
import { formatDate, formatSize } from "@/lib/downloads";
import type { TorrentJob } from "@/lib/ipc-torrent";

import { TorrentConnection } from "./torrent-connection";
import { PieceGrid } from "./piece-grid";
import { PeersTable } from "./torrent-peers-table";
import { Legend } from "./torrent-pieces";
import { ratioOf } from "./torrent-status";

interface TorrentOverviewProps {
  /** The job the reader is looking at. */
  job: TorrentJob;
}

/** One fact: its label on the left, its value on the right. */
function Row({
  label,
  value,
  title,
}: {
  label: string;
  value: string;
  title?: string;
}) {
  const text = (
    <span className="block truncate text-right text-xs tabular-nums text-chrome-menu-text">
      {value}
    </span>
  );
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-3 py-1">
      <dt className="shrink-0 text-chrome-micro text-chrome-muted">{label}</dt>
      {title ? (
        <Tooltip content={title} side="left" className="min-w-0 flex-1 justify-end">
          {text}
        </Tooltip>
      ) : (
        <span className="min-w-0 flex-1">{text}</span>
      )}
    </div>
  );
}

/**
 * The one thing worth saying when the swarm is not answering.
 *
 * A torrent that finds nobody is the state a reader meets most often, and a
 * meter at zero explains nothing. One short sentence says who was asked and
 * what happens next, and it disappears as soon as peers arrive.
 */
function swarmHint(job: TorrentJob): string | null {
  const connected = job.peers.filter((peer) => peer.connected).length;
  if (connected > 0) {
    return null;
  }
  if (job.peers.length > 0) {
    return `${job.peers.length} known, none connected yet.`;
  }
  if (job.trackers.length > 0) {
    const answered = job.trackers.filter(
      (tracker) => tracker.state === "ok",
    ).length;
    return `${answered} of ${job.trackers.length} trackers answered. Asking again every minute.`;
  }
  return "No trackers. Peers come from the peer table and the local network.";
}

/** How many peers the summary page lists before pointing at the full page. */
const PEER_ROWS = 8;

/**
 * The swarm under the map: a live table of who is sharing, the same rows the
 * Peers page lists, answering as the job is read again.
 *
 * A torrent client puts the peers under the pieces and this one does too: the
 * map says what is left, the table says who is sending it. Connected peers
 * come first, then the ones sending the most.
 */
function Swarm({ job }: { job: TorrentJob }) {
  const connected = job.peers.filter((peer) => peer.connected).length;
  const order = [...job.peers].sort(
    (a, b) =>
      Number(b.connected) - Number(a.connected) || b.downSpeed - a.downSpeed,
  );
  const listed = order.slice(0, PEER_ROWS);

  return (
    <section className="min-w-0">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-chrome-micro text-chrome-muted">Peers</p>
        <p className="text-chrome-micro tabular-nums text-chrome-menu-text">
          {job.peers.length === 0
            ? "None yet"
            : `${connected} connected · ${job.seeders} of ${job.seeders + job.leechers} seeders`}
        </p>
      </div>
      {job.peers.length === 0 ? (
        <p className="mt-1 text-chrome-micro text-chrome-muted">
          The trackers are asked again every minute.
        </p>
      ) : (
        <>
          <div className="mt-1">
            <PeersTable peers={listed} compact />
          </div>
          {job.peers.length > listed.length ? (
            <p className="mt-1 text-chrome-caption text-chrome-muted">
              {job.peers.length - listed.length} more on the Peers page.
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}

/**
 * The summary page of a job: its piece map on the left, its facts on the
 * right.
 *
 * Both columns carry information rather than decoration — the map answers
 * "what is left", the column answers "what is it" — and neither repeats the
 * hero above, which already holds the speed and the time left.
 */
export function TorrentOverview({ job }: TorrentOverviewProps) {
  const count = job.pieceMap.count;
  const have = job.pieceMap.have;
  const onDisk = formatSize(job.downloaded);
  const answered = job.trackers.filter(
    (tracker) => tracker.state === "ok",
  ).length;
  const ratio = ratioOf(job);
  const hint = swarmHint(job);

  const files =
    job.files.length === 0
      ? "—"
      : job.selected.length > 0 && job.selected.length < job.files.length
        ? `${job.selected.length} of ${job.files.length}`
        : `${job.files.length}`;

  const coming =
    job.pieceInflight === null
      ? ""
      : ` Piece ${job.pieceInflight + 1} is coming in.`;
  const gridLabel = `${have} of ${count} pieces on disk, ${onDisk}.${coming}`;

  return (
    <div className="flex flex-col gap-4 pb-3">
      <div className="grid grid-cols-[minmax(0,1fr)_13rem] gap-x-6 gap-y-4">
        <section className="flex min-w-0 flex-col">
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-chrome-micro text-chrome-muted">Pieces</p>
            <p className="text-chrome-micro tabular-nums text-chrome-menu-text">
              {count > 0 ? `${have} of ${count} · ${onDisk}` : "Not known yet"}
            </p>
          </div>
          {count > 0 ? (
            <>
              <div className="mt-2">
                <PieceGrid
                  bits={job.pieceBits}
                  count={count}
                  inflight={job.pieceInflight}
                  label={gridLabel}
                />
              </div>
              <Legend />
            </>
          ) : (
            <p className="mt-1 text-chrome-micro text-chrome-muted">
              {job.peers.length > 0
                ? `Fetching the file list from ${job.peers.length} ${job.peers.length === 1 ? "peer" : "peers"}.`
                : "Waiting for a peer to send the file list."}
            </p>
          )}
          {hint ? (
            <p className="mt-2 text-chrome-micro text-chrome-muted">{hint}</p>
          ) : null}
        </section>

        <dl className="flex min-w-0 flex-col">
          <Row label="Size" value={formatSize(job.totalLength)} />
          <Row label="On disk" value={onDisk} />
          <Row label="Uploaded" value={formatSize(job.uploaded)} />
          {ratio ? <Row label="Ratio" value={ratio} /> : null}
          <Row label="Files" value={files} />
          <Row
            label="Trackers"
            value={`${answered} of ${job.trackers.length}`}
          />
          <Row label="Added" value={formatDate(job.addedAt)} />
          <Row label="Saved in" value={job.directory} title={job.directory} />
        </dl>
      </div>

      <Swarm job={job} />

      <TorrentConnection />
    </div>
  );
}
