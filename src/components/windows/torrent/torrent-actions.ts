import type { TorrentJob } from "@/lib/ipc-torrent";

/**
 * The magnet address of a job, rebuilt from what the window knows.
 *
 * The engine keeps the info hash and the trackers, which is everything a
 * magnet needs. The name travels as the display name and the trackers as
 * announce addresses, so the link works when it is pasted somewhere else and
 * the job it came from is not needed.
 */
export function magnetOf(job: TorrentJob): string {
  const parts = [`xt=urn:btih:${job.infoHash}`];
  const name = job.magnet?.name ?? job.name;
  if (name) {
    parts.push(`dn=${encodeURIComponent(name)}`);
  }
  for (const tracker of job.trackers) {
    parts.push(`tr=${encodeURIComponent(tracker.url)}`);
  }
  return `magnet:?${parts.join("&")}`;
}

/**
 * The files of a job that are kept, as indexes.
 *
 * The engine says nothing in `selected` when every file is taken, so an empty
 * list means all of them rather than none.
 */
export function wantedOf(job: TorrentJob): number[] {
  if (job.selected.length > 0) {
    return [...job.selected];
  }
  return job.files.map((_, index) => index);
}

/** Whether one file is kept. */
export function isKept(job: TorrentJob, index: number): boolean {
  return wantedOf(job).includes(index);
}

/**
 * The kept files with one of them taken or put back.
 *
 * The last kept file is not taken away: a torrent with no file is a job that
 * can never finish, and the engine refuses it. The toggle says nothing and
 * the box stays as it was.
 */
export function toggleWanted(job: TorrentJob, index: number): number[] {
  const wanted = new Set(wantedOf(job));
  if (wanted.has(index)) {
    if (wanted.size === 1) {
      return [...wanted].sort((a, b) => a - b);
    }
    wanted.delete(index);
  } else {
    wanted.add(index);
  }
  return [...wanted].sort((a, b) => a - b);
}
