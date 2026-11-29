import type { TorrentJob } from "@/lib/ipc-torrent";

import { PeersTable } from "./torrent-peers-table";

interface TorrentPeersProps {
  /** The job the reader is looking at. */
  job: TorrentJob;
}

/** The swarm of a job, on its own page: who is connected, who is still to
 * come, and what each of them is sending. */
export function TorrentPeers({ job }: TorrentPeersProps) {
  if (job.peers.length === 0) {
    return (
      <p className="py-8 text-center text-xs text-chrome-muted">
        No peers yet. The trackers are asked again every minute.
      </p>
    );
  }

  const connected = job.peers.filter((peer) => peer.connected).length;

  return (
    <div className="flex flex-col gap-2 pb-2">
      <p className="text-chrome-micro tabular-nums text-chrome-muted">
        {connected} connected · {job.peers.length} known · {job.seeders}{" "}
        {job.seeders === 1 ? "seeder" : "seeders"}
      </p>
      <PeersTable peers={job.peers} />
    </div>
  );
}
