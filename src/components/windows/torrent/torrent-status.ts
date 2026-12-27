import type { TorrentJob, TorrentStatus } from "@/lib/ipc-torrent";

/** How a job looks in the list: at work, held, done, or broken. */
export type TorrentTone = "active" | "paused" | "done" | "failed";

/** The words a job shows for what it is doing. */
export function statusSentence(status: TorrentStatus): string {
  switch (status.state) {
    case "idle":
      return "Ready";
    case "looking":
      return "Finding peers";
    case "noPeers":
      return "Waiting for peers";
    case "downloading":
      return "Downloading";
    case "paused":
      return "Paused";
    case "queued":
      return "Queued";
    case "completed":
      return "Finished";
    case "seeding":
      return "Seeding";
    case "failed":
      return status.message || "Failed";
  }
}

/** The tone a job is shown in. */
export function statusTone(status: TorrentStatus): TorrentTone {
  switch (status.state) {
    case "paused":
    case "queued":
      return "paused";
    case "completed":
    case "seeding":
      return "done";
    case "failed":
      return "failed";
    default:
      return "active";
  }
}

/** Whether the job is still asking, connecting or pulling bytes. */
export function isMoving(status: TorrentStatus): boolean {
  return (
    status.state === "looking" ||
    status.state === "noPeers" ||
    status.state === "downloading"
  );
}

/** Whether a held job can be let go again. */
export function canResume(job: TorrentJob): boolean {
  return job.status.state === "paused";
}

/** Whether a working job can be held. */
export function canPause(job: TorrentJob): boolean {
  return (
    isMoving(job.status) ||
    job.status.state === "idle" ||
    job.status.state === "queued"
  );
}

/** How much of the job is on disk, from 0 to 1. */
export function fraction(job: TorrentJob): number {
  if (job.totalLength <= 0) {
    return 0;
  }
  return Math.min(1, Math.max(0, job.downloaded / job.totalLength));
}

/** Whether the job has everything it was asked for. */
export function isDone(job: TorrentJob): boolean {
  return job.status.state === "completed" || job.status.state === "seeding";
}

/** The uploaded over downloaded ratio, when anything has gone out. */
export function ratioOf(job: TorrentJob): string | null {
  if (job.uploaded <= 0) {
    return null;
  }
  return (job.uploaded / Math.max(1, job.downloaded)).toFixed(2);
}
