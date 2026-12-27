import type { TorrentJob } from "@/lib/ipc-torrent";
import { torrentSetPriority } from "@/lib/ipc-torrent";
import { cn } from "@/lib/utils";

/** The queue priorities: higher runs first, and zero is normal. */
const LEVELS = [
  { value: -1, label: "Low" },
  { value: 0, label: "Normal" },
  { value: 1, label: "High" },
] as const;

interface TorrentPriorityProps {
  /** The job the reader is looking at. */
  job: TorrentJob;
  /** Whether a command is on its way. */
  busy: boolean;
  /** Do something to the job and read the jobs again. */
  run: (
    action: () => Promise<unknown>,
    patch?: (jobs: TorrentJob[]) => TorrentJob[],
  ) => Promise<void>;
}

/**
 * The priority of a job in the queue, as three small buttons.
 *
 * A job past the active ceiling waits as queued; the priority decides which
 * waiting job takes the next free slot. The choice is drawn the moment it is
 * pressed, so the buttons do not wait for the next poll of the job list.
 */
export function TorrentPriority({ job, busy, run }: TorrentPriorityProps) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-chrome-micro text-chrome-muted">Priority</span>
      <div
        role="group"
        aria-label={`Priority of ${job.name}`}
        className="flex items-center gap-0.5 rounded-chrome bg-chrome-menu-hover/60 p-0.5"
      >
        {LEVELS.map((level) => {
          const active = job.priority === level.value;
          return (
            <button
              key={level.value}
              type="button"
              disabled={busy}
              aria-pressed={active}
              onClick={() => {
                if (active) {
                  return;
                }
                void run(
                  () => torrentSetPriority(job.infoHash, level.value),
                  (jobs) =>
                    jobs.map((entry) =>
                      entry.infoHash === job.infoHash
                        ? { ...entry, priority: level.value }
                        : entry,
                    ),
                );
              }}
              className={cn(
                "rounded-chrome px-1.5 py-0.5 text-chrome-micro transition-colors focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:outline-none disabled:cursor-default disabled:opacity-50",
                active
                  ? "bg-chrome-menu-active text-chrome-title-text"
                  : "text-chrome-muted hover:bg-chrome-menu-hover hover:text-chrome-menu-text",
              )}
            >
              {level.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
