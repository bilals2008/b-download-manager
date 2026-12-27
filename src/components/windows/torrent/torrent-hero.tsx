import { formatEta, formatSize, formatSpeed } from "@/lib/downloads";
import type { TorrentJob } from "@/lib/ipc-torrent";
import { Tooltip } from "@/components/ui/tooltip";
import { PROGRESS_FILL, type ProgressFillState } from "@/components/ui/progress-fill";
import { cn } from "@/lib/utils";

import { TorrentActivityChart } from "./torrent-activity-chart";
import { useTorrentHistory } from "./torrent-activity";
import { fraction, statusSentence, statusTone } from "./torrent-status";

interface TorrentHeroProps {
  /** The job the reader is looking at. */
  job: TorrentJob;
}

/** The meter's colour for the tone a job is in. */
function fillOf(job: TorrentJob): ProgressFillState {
  switch (statusTone(job.status)) {
    case "done":
      return "complete";
    case "paused":
      return "paused";
    case "failed":
      return "failed";
    default:
      return "active";
  }
}

/** One number of the strip: a quiet label and a value that lines up. */
function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "error";
}) {
  return (
    <span className="flex items-baseline gap-1.5">
      <span className="text-chrome-muted">{label}</span>
      <span
        className={cn(
          "font-medium tabular-nums",
          tone === "error" ? "text-chrome-error" : "text-chrome-menu-text",
        )}
      >
        {value}
      </span>
    </span>
  );
}

/**
 * The job at a glance: what it is, how far it is, and how fast it is going.
 *
 * The percentage is the one large number in the window; the meter under it
 * carries the state in its colour, and the strip beneath answers the four
 * questions a torrent raises — speed, sharing, peers, time left — in one
 * line. The chart is the same seconds drawn as a shape, so a reader sees a
 * stall before reading a number that says zero.
 */
export function TorrentHero({ job }: TorrentHeroProps) {
  const history = useTorrentHistory(job);
  const percent = Math.round(fraction(job) * 100);
  const checking = job.recheck;
  // A check of the files is what the job is doing right now, so the meter and
  // the line under the name follow the check instead of a stalled download.
  const meter = checking
    ? Math.min(1, Math.max(0, checking.done / Math.max(1, checking.total)))
    : fraction(job);
  const meterPercent = Math.round(meter * 100);
  const connected = job.peers.filter((peer) => peer.connected).length;
  const done = job.status.state === "completed" || job.status.state === "seeding";

  return (
    <section className="shrink-0 px-4 pt-1 pb-2">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <Tooltip content={job.name} className="block w-full min-w-0">
            <h2 className="truncate text-[13px] font-medium text-chrome-title-text">
              {job.name}
            </h2>
          </Tooltip>
          <p
            className={cn(
              "mt-0.5 truncate text-chrome-micro",
              job.status.state === "failed"
                ? "text-chrome-error"
                : "text-chrome-muted",
            )}
          >
            {checking
              ? `Checking files ${checking.done} of ${checking.total}`
              : statusSentence(job.status)}{" "}
            · {formatSize(job.downloaded)} of {formatSize(job.totalLength)}
          </p>
        </div>
        <p className="shrink-0 text-2xl leading-7 font-medium tabular-nums text-chrome-title-text">
          {percent}
          <span className="ml-0.5 text-chrome-micro text-chrome-muted">%</span>
        </p>
      </div>

      <div
        role="progressbar"
        aria-label={`Progress of ${job.name}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={meterPercent}
        className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-progress-track"
      >
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-300 ease-out motion-reduce:transition-none",
            PROGRESS_FILL[checking ? "paused" : fillOf(job)],
          )}
          style={{ width: `${meterPercent}%` }}
        />
      </div>

      <div className="mt-2 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-chrome-micro tabular-nums">
        <Stat
          label="Down"
          value={formatSpeed(job.downSpeed) || (done ? "Done" : "—")}
        />
        <Stat label="Up" value={formatSpeed(job.upSpeed) || "—"} />
        <Stat label="Peers" value={`${connected}/${job.peers.length}`} />
        <Stat label="Left" value={job.eta === null ? "—" : formatEta(job.eta)} />
        <TorrentActivityChart
          samples={history}
          className="ml-auto hidden h-7 w-28 shrink-0 sm:block"
        />
      </div>
    </section>
  );
}
