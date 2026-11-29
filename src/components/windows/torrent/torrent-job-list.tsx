import { useRef } from "react";

import { PauseGlyph, PlayGlyph } from "@/components/icons/ui-icons";
import { PROGRESS_FILL } from "@/components/ui/progress-fill";
import { Tooltip } from "@/components/ui/tooltip";
import { formatSpeed } from "@/lib/downloads";
import type { TorrentJob } from "@/lib/ipc-torrent";
import { cn } from "@/lib/utils";

import {
  canPause,
  canResume,
  fraction,
  statusSentence,
  statusTone,
} from "./torrent-status";

interface TorrentJobListProps {
  /** The jobs to draw, already filtered. */
  jobs: readonly TorrentJob[];
  /** The job the reader is looking at. */
  chosen: string | null;
  /** Look at another job. */
  onSelect: (id: string) => void;
  /** Hold or let go one job from its row. */
  onToggle: (job: TorrentJob) => void;
  /** Whether a command is on its way. */
  busy: boolean;
  /** Open the row's commands where the pointer asked for them. */
  onMenu: (job: TorrentJob, at: { x: number; y: number }) => void;
}

/** The meter's colour for the row's tone. */
function rowFill(job: TorrentJob) {
  switch (statusTone(job.status)) {
    case "done":
      return PROGRESS_FILL.complete;
    case "paused":
      return PROGRESS_FILL.paused;
    case "failed":
      return PROGRESS_FILL.failed;
    default:
      return PROGRESS_FILL.active;
  }
}

/**
 * The jobs of the session, one compact row each.
 *
 * A row says the three things that decide which torrent to open: its name,
 * what it is doing and how far it is. The meter is a hairline under the words
 * so a reader can scan the column without reading a number. The pause command
 * sits in the row itself, because holding one torrent should not cost a trip
 * to the page on the right.
 *
 * Arrow keys walk the list from the focused row, which is what a list of
 * choices is expected to do.
 */
export function TorrentJobList({
  jobs,
  chosen,
  onSelect,
  onToggle,
  busy,
  onMenu,
}: TorrentJobListProps) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  function focusAt(index: number) {
    const next = Math.max(0, Math.min(jobs.length - 1, index));
    refs.current[next]?.focus();
    onSelect(jobs[next].infoHash);
  }

  return (
    <ul className="flex flex-col gap-0.5 p-1.5">
      {jobs.map((job, index) => {
        const selected = job.infoHash === chosen;
        const tone = statusTone(job.status);
        const percent = Math.round(fraction(job) * 100);
        const speed = formatSpeed(job.downSpeed);
        const meta = speed || statusSentence(job.status);
        const action = canResume(job)
          ? { label: "Resume", Glyph: PlayGlyph }
          : canPause(job)
            ? { label: "Pause", Glyph: PauseGlyph }
            : null;
        const ActionGlyph = action?.Glyph;

        return (
          <li key={job.infoHash}>
            <div
              className={cn(
                "group relative rounded-chrome transition-colors duration-150",
                selected
                  ? "bg-chrome-menu-active"
                  : "hover:bg-chrome-menu-hover",
              )}
              onContextMenu={(event) => {
                event.preventDefault();
                onSelect(job.infoHash);
                onMenu(job, { x: event.clientX, y: event.clientY });
              }}
            >
              <button
                ref={(node) => {
                  refs.current[index] = node;
                }}
                type="button"
                onClick={() => onSelect(job.infoHash)}
                aria-current={selected}
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    focusAt(index + 1);
                  } else if (event.key === "ArrowUp") {
                    event.preventDefault();
                    focusAt(index - 1);
                  } else if (event.key === "Home") {
                    event.preventDefault();
                    focusAt(0);
                  } else if (event.key === "End") {
                    event.preventDefault();
                    focusAt(jobs.length - 1);
                  } else if (
                    event.key === "ContextMenu" ||
                    (event.shiftKey && event.key === "F10")
                  ) {
                    // The keyboard's right click: the row is the pointer.
                    event.preventDefault();
                    const box = event.currentTarget.getBoundingClientRect();
                    onSelect(job.infoHash);
                    onMenu(job, { x: box.left + 16, y: box.bottom });
                  }
                }}
                className="flex w-full flex-col rounded-chrome pt-1 pr-7 pb-1 pl-2 text-left focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none"
              >
                <span className="flex min-w-0 items-baseline gap-1.5">
                  <Tooltip content={job.name} className="min-w-0 flex-1">
                    <span className="block truncate text-xs text-chrome-title-text">
                      {job.name}
                    </span>
                  </Tooltip>
                  <span
                    className={
                      tone === "failed"
                        ? "shrink-0 text-chrome-caption tabular-nums text-chrome-error"
                        : "shrink-0 text-chrome-caption tabular-nums text-chrome-muted"
                    }
                  >
                    {meta}
                  </span>
                  <span className="shrink-0 text-chrome-caption tabular-nums text-chrome-muted">
                    {job.totalLength > 0 ? `${percent}%` : ""}
                  </span>
                </span>
                <span className="mt-1 block h-0.5 overflow-hidden rounded-full bg-progress-track/70">
                  <span
                    className={cn(
                      "block h-full rounded-full transition-[width] duration-300 ease-out motion-reduce:transition-none",
                      rowFill(job),
                    )}
                    style={{ width: `${percent}%` }}
                  />
                </span>
              </button>

              {action && ActionGlyph ? (
                <Tooltip
                  content={action.label}
                  className="absolute top-1/2 right-0.5 -translate-y-1/2"
                >
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`${action.label} ${job.name}`}
                    onClick={() => onToggle(job)}
                    className="flex size-5 items-center justify-center rounded-chrome text-chrome-muted opacity-0 transition-colors group-hover:opacity-100 hover:bg-chrome-menu-hover hover:text-chrome-menu-text focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:outline-none disabled:opacity-0"
                  >
                    <ActionGlyph className="size-3.5" />
                  </button>
                </Tooltip>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
