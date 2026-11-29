import { useMemo, useState, type RefObject } from "react";

import { SearchGlyph } from "@/components/icons/ui-icons";
import { FIELD } from "@/components/ui/field";
import type { TorrentJob } from "@/lib/ipc-torrent";
import { cn } from "@/lib/utils";

import { TorrentContextMenu } from "./torrent-context-menu";
import { TorrentJobList } from "./torrent-job-list";
import { fraction, isDone, isMoving } from "./torrent-status";

/** What the rail shows: every job, the ones at work, or the ones that are done. */
type TorrentFilter = "all" | "active" | "done";

const FILTERS: readonly { id: TorrentFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "done", label: "Done" },
];

/** The order the rail puts the jobs in. */
type TorrentSort = "recent" | "name" | "size" | "progress";

const SORTS: readonly { id: TorrentSort; label: string }[] = [
  { id: "recent", label: "Recent" },
  { id: "name", label: "Name" },
  { id: "size", label: "Size" },
  { id: "progress", label: "Progress" },
];

function matches(job: TorrentJob, filter: TorrentFilter): boolean {
  if (filter === "active") {
    return isMoving(job.status) || job.status.state === "idle";
  }
  if (filter === "done") {
    return isDone(job);
  }
  return true;
}

/** The jobs in the order the reader asked for. */
function ordered(
  jobs: readonly TorrentJob[],
  sort: TorrentSort,
): TorrentJob[] {
  const list = [...jobs];
  switch (sort) {
    case "recent":
      return list.sort((a, b) => b.addedAt - a.addedAt);
    case "name":
      return list.sort((a, b) => a.name.localeCompare(b.name));
    case "size":
      return list.sort((a, b) => b.totalLength - a.totalLength);
    case "progress":
      return list.sort((a, b) => fraction(b) - fraction(a));
  }
}

interface TorrentRailProps {
  /** Every job of the session. */
  jobs: readonly TorrentJob[];
  /** The job the reader is looking at. */
  chosen: string | null;
  /** Look at another job. */
  onSelect: (id: string) => void;
  /** Hold or let go one job. */
  onToggle: (job: TorrentJob) => void;
  /** Whether a command is on its way. */
  busy: boolean;
  /** The search field, so the window can send the caret there. */
  searchRef: RefObject<HTMLInputElement | null>;
  /** Do something to a job from its menu and read the jobs again. */
  run: (action: () => Promise<unknown>) => Promise<void>;
}

/**
 * The left rail: find a job, narrow the list, order it, pick one.
 *
 * A search field, three filters, a sort picker and the rows — the rail is a
 * way through a long list, not a dashboard. The count at the foot only
 * appears when a filter is on, so an unfiltered list is not told a number it
 * can see. A right click on a row opens its commands without leaving the
 * rail.
 */
export function TorrentRail({
  jobs,
  chosen,
  onSelect,
  onToggle,
  busy,
  searchRef,
  run,
}: TorrentRailProps) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<TorrentFilter>("all");
  const [sort, setSort] = useState<TorrentSort>("recent");
  const [menu, setMenu] = useState<{
    job: TorrentJob;
    at: { x: number; y: number };
  } | null>(null);

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return ordered(
      jobs.filter(
        (job) =>
          matches(job, filter) &&
          (!needle || job.name.toLowerCase().includes(needle)),
      ),
      sort,
    );
  }, [jobs, query, filter, sort]);

  const narrowed = shown.length !== jobs.length;

  return (
    <div className="flex min-h-0 flex-col">
      <div className="shrink-0 px-1.5 pt-1.5">
        <div className="relative">
          <SearchGlyph className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-chrome-muted" />
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && query) {
                event.preventDefault();
                setQuery("");
              }
            }}
            aria-label="Search torrents"
            placeholder="Search"
            spellCheck={false}
            autoComplete="off"
            className={cn(
              FIELD,
              "h-8 pl-7 text-chrome-micro [&::-webkit-search-cancel-button]:appearance-none",
            )}
          />
        </div>

        <div
          role="group"
          aria-label="Filter torrents"
          className="mt-1.5 flex w-fit gap-1 text-chrome-caption"
        >
          {FILTERS.map((entry) => {
            const pressed = entry.id === filter;
            return (
              <button
                key={entry.id}
                type="button"
                aria-pressed={pressed}
                onClick={() => setFilter(entry.id)}
                className={cn(
                  "h-5 rounded-chrome px-2 leading-none font-medium whitespace-nowrap transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none",
                  pressed
                    ? "bg-chrome-menu-active text-chrome-title-text"
                    : "bg-chrome-menu-hover text-chrome-muted hover:text-chrome-menu-text",
                )}
              >
                {entry.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-1 min-h-0 flex-1 overflow-x-hidden overflow-y-auto scrollbar-thin [scrollbar-gutter:stable]">
        {shown.length > 0 ? (
          <TorrentJobList
            jobs={shown}
            chosen={chosen}
            onSelect={onSelect}
            onToggle={onToggle}
            busy={busy}
            onMenu={(job, at) => setMenu({ job, at })}
          />
        ) : (
          <p className="px-4 py-6 text-center text-chrome-caption leading-3 text-chrome-muted">
            {jobs.length === 0 ? "Nothing here yet." : "No torrents match."}
          </p>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2 px-1.5 py-1.5">
        {narrowed ? (
          <p className="min-w-0 truncate text-chrome-micro tabular-nums text-chrome-muted">
            {shown.length} of {jobs.length}
          </p>
        ) : null}
        <label className="ml-auto flex shrink-0 items-center gap-1 text-chrome-caption text-chrome-muted">
          <span className="sr-only">Sort torrents</span>
          <select
            value={sort}
            onChange={(event) => setSort(event.target.value as TorrentSort)}
            className="h-5 rounded-chrome bg-chrome-menu-hover px-1 text-chrome-caption text-chrome-muted transition-colors hover:text-chrome-menu-text focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none"
          >
            {SORTS.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {menu ? (
        <TorrentContextMenu
          job={menu.job}
          at={menu.at}
          busy={busy}
          run={run}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </div>
  );
}
