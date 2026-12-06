/**
 * What the floating panel shows, kept separate from the window that draws it.
 *
 * The panel is not a second download list: it only carries the transfers that
 * are still in flight or waiting, ordered so the live ones are the first thing
 * under the reader's cursor.
 */

import { fileNameFromUrl, splitPath } from "@/lib/downloads";
import { ACTIVE_STATUSES, type DownloadInfo, type DownloadStatus } from "@/types";

const RANK: Record<"running" | "paused" | "queued", number> = {
  running: 0,
  paused: 1,
  queued: 2,
};

/** The rows the panel carries: queued, running and paused, live ones first. */
export function miniDownloads(downloads: readonly DownloadInfo[]): DownloadInfo[] {
  return downloads
    .filter((item) => ACTIVE_STATUSES.includes(item.status))
    .sort(
      (a, b) =>
        RANK[a.status as keyof typeof RANK] - RANK[b.status as keyof typeof RANK] ||
        a.id - b.id,
    );
}

/** The file's name, from its destination, with the URL as a fallback. */
export function miniName(info: Pick<DownloadInfo, "dest" | "url">): string {
  return splitPath(info.dest).base || fileNameFromUrl(info.url);
}

/** How far along the transfer is, or `null` when the size is not known. */
export function miniPercent(
  info: Pick<DownloadInfo, "status" | "total" | "downloaded">,
): number | null {
  if (info.total <= 0) {
    return null;
  }
  return Math.min(100, Math.max(0, (info.downloaded / info.total) * 100));
}

/** The percentage as the panel prints it, with a tenth below ten percent. */
export function miniPercentText(info: DownloadInfo): string {
  const percent = miniPercent(info);
  if (percent === null) {
    return "";
  }
  return percent >= 100
    ? "100%"
    : `${percent.toFixed(percent < 10 ? 1 : 0)}%`;
}

export interface MiniSummary {
  /** Transfers receiving data. */
  running: number;
  /** Transfers the reader stopped, waiting for a resume. */
  paused: number;
  /** The combined rate of the running transfers, in bytes per second. */
  speed: number;
  /** The line under the title: `2 downloading · 1 paused`. */
  label: string;
}

/** The header's count and combined rate. */
export function miniSummary(
  rows: readonly DownloadInfo[],
  speeds: Readonly<Record<number, number>>,
): MiniSummary {
  const running = rows.filter((item) => item.status === "running");
  const paused = rows.filter((item) => item.status === "paused").length;
  const speed = running.reduce(
    (total, item) => total + (speeds[item.id] ?? 0),
    0,
  );
  const parts: string[] = [];
  if (running.length > 0) {
    parts.push(`${running.length} downloading`);
  }
  if (paused > 0) {
    parts.push(`${paused} paused`);
  }
  if (parts.length === 0 && rows.length > 0) {
    parts.push(`${rows.length} waiting`);
  }
  return {
    running: running.length,
    paused,
    speed,
    label: parts.join(" · ") || "Nothing active",
  };
}

/** The dot and the row action follow the same state word. */
export function miniStatusText(
  status: DownloadStatus,
  speed: number,
): string {
  if (status === "running") {
    return speed > 0 ? "Receiving" : "Starting";
  }
  return status === "paused" ? "Paused" : "Queued";
}
