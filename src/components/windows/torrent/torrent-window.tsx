import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { emit } from "@tauri-apps/api/event";

import {
  CloseGlyph,
  PauseGlyph,
  PlayGlyph,
  SidebarGlyph,
} from "@/components/icons/ui-icons";
import { Tooltip } from "@/components/ui/tooltip";
import { formatSpeed } from "@/lib/downloads";
import {
  torrentPause,
  torrentPauseAll,
  torrentResume,
  torrentResumeAll,
  type TorrentJob,
} from "@/lib/ipc-torrent";
import { cn } from "@/lib/utils";
import { hideWindow, showWindowWhenPainted } from "@/lib/window";

import { TorrentDetails } from "./torrent-details";
import { TORRENT_CLOSED } from "./torrent-closed-hint";
import { TorrentRail } from "./torrent-rail";
import { canPause, canResume, isMoving } from "./torrent-status";
import { useTorrentJobs } from "./use-torrent-jobs";

const LIST_ID = "torrent-rail";

/** The icon buttons of the header, at one size and one weight. */
const HEADER_BUTTON =
  "flex size-7 shrink-0 items-center justify-center rounded-chrome text-chrome-muted transition-colors hover:bg-chrome-menu-hover hover:text-chrome-menu-text focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-chrome-muted";

/**
 * The torrent window.
 *
 * One window holds every job: the rail on the left finds one, and the pane on
 * the right is that job — its progress, its files, its swarm. The two sides
 * are told apart by their surface, not by a rule, so the window reads as one
 * sheet with a quieter rail.
 *
 * The rail folds away so a reader watching one job can give it the whole
 * window; the header keeps the way back, and Escape puts the window away
 * without stopping anything.
 */
export function TorrentWindow() {
  const { jobs, job, chosen, select, run, busy, problem } = useTorrentJobs();
  const [railOpen, setRailOpen] = useState(true);
  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void showWindowWhenPainted();
  }, []);

  /** Put the window away instead of destroying it: the jobs keep running. */
  const putAway = useCallback(() => {
    void emit(TORRENT_CLOSED).catch(() => undefined);
    void hideWindow();
  }, []);

  /** Hold or let go one job, from its row or from the keyboard. */
  const toggle = useCallback(
    (target: TorrentJob | null) => {
      if (!target || busy) {
        return;
      }
      if (canResume(target)) {
        void run(() => torrentResume(target.infoHash));
      } else if (canPause(target)) {
        void run(() => torrentPause(target.infoHash));
      }
    },
    [busy, run],
  );

  // The keyboard handlers read the newest commands through a ref, so the
  // listener is attached once instead of on every tick of the job list.
  const latest = useRef({ putAway, toggle, job });
  latest.current = { putAway, toggle, job };

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented) {
        latest.current.putAway();
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) {
        return;
      }
      if (event.key === "/") {
        event.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (event.key === " ") {
        event.preventDefault();
        latest.current.toggle(latest.current.job);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // What the whole session is doing, in one line under the title.
  const totals = useMemo(() => {
    let down = 0;
    let up = 0;
    let moving = 0;
    for (const entry of jobs) {
      down += entry.downSpeed;
      up += entry.upSpeed;
      if (isMoving(entry.status)) {
        moving += 1;
      }
    }
    return { down, up, moving };
  }, [jobs]);

  const summary =
    jobs.length === 0
      ? "Nothing added yet"
      : [
          `${totals.moving} active`,
          `${jobs.length} ${jobs.length === 1 ? "torrent" : "torrents"}`,
          formatSpeed(totals.down) || null,
          formatSpeed(totals.up) ? `${formatSpeed(totals.up)} up` : null,
        ]
          .filter(Boolean)
          .join(" · ");

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-chrome-popup text-chrome-menu-text">
      <header className="flex shrink-0 items-center gap-1.5 px-3 pt-3 pb-2">
        <Tooltip content={railOpen ? "Hide the list" : "Show the list"}>
          <button
            type="button"
            onClick={() => setRailOpen((open) => !open)}
            aria-expanded={railOpen}
            aria-controls={LIST_ID}
            aria-label={railOpen ? "Hide the torrent list" : "Show the torrent list"}
            className={cn(HEADER_BUTTON, railOpen && "bg-chrome-menu-hover text-chrome-menu-text")}
          >
            <SidebarGlyph className="size-4" />
          </button>
        </Tooltip>

        <div data-tauri-drag-region className="min-w-0 flex-1 px-1">
          <p className="truncate text-sm font-medium text-chrome-title-text">
            Torrents
          </p>
          <p className="truncate text-chrome-micro tabular-nums text-chrome-muted">
            {summary}
          </p>
        </div>

        <Tooltip content="Pause all">
          <button
            type="button"
            aria-label="Pause all torrents"
            disabled={busy || jobs.length === 0}
            onClick={() => void run(() => torrentPauseAll())}
            className={HEADER_BUTTON}
          >
            <PauseGlyph className="size-3.5" />
          </button>
        </Tooltip>
        <Tooltip content="Resume all">
          <button
            type="button"
            aria-label="Resume all torrents"
            disabled={busy || jobs.length === 0}
            onClick={() => void run(() => torrentResumeAll())}
            className={HEADER_BUTTON}
          >
            <PlayGlyph className="size-3.5" />
          </button>
        </Tooltip>
        <Tooltip content="Close">
          <button
            type="button"
            onClick={putAway}
            aria-label="Close"
            className={HEADER_BUTTON}
          >
            <CloseGlyph className="size-3.5" />
          </button>
        </Tooltip>
      </header>

      {problem ? (
        <p
          role="alert"
          className="shrink-0 px-4 pb-2 text-chrome-micro break-words text-chrome-error"
        >
          {problem}
        </p>
      ) : null}

      <div className="flex min-h-0 flex-1 gap-1 px-1 pb-1">
        <aside
          id={LIST_ID}
          aria-hidden={!railOpen}
          className={cn(
            "flex shrink-0 flex-col overflow-hidden rounded-chrome bg-chrome-menu transition-[width,opacity] duration-200 ease-out motion-reduce:transition-none",
            railOpen
              ? "w-60 opacity-100"
              : "pointer-events-none w-0 opacity-0",
          )}
        >
          <TorrentRail
            jobs={jobs}
            chosen={chosen}
            onSelect={select}
            onToggle={toggle}
            busy={busy}
            searchRef={searchRef}
            run={run}
          />
        </aside>

        <TorrentDetails
          key={job?.infoHash ?? "none"}
          job={job}
          busy={busy}
          run={run}
        />
      </div>
    </div>
  );
}
