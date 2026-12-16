import {
  STATUS_FILTER_LABELS,
  type DownloadStatus,
  type StatusFilter,
} from "@/lib/downloads";
import { cn } from "@/lib/utils";
import { useDownloads } from "@/state/download-store";
import { filterDownloads } from "@/state/download-store/list";

const STATUSES: DownloadStatus[] = [
  "downloading",
  "queued",
  "paused",
  "stopped",
  "completed",
  "error",
];

/**
 * The status filter of the list, drawn as a row of counts over the rows the
 * categories pane already shows. It narrows whatever the tree holds, so
 * "Video" and "Error" can be asked for together, and the count beside each
 * word says whether it is worth a click.
 */
export function StatusFilterControl() {
  const {
    downloads,
    filter,
    filterPath,
    statusFilter,
    setStatusFilter,
  } = useDownloads();

  const inSection = filterDownloads(downloads, filter, filterPath, "all");
  const counts = new Map<StatusFilter, number>([["all", inSection.length]]);
  for (const status of STATUSES) {
    counts.set(status, 0);
  }
  for (const item of inSection) {
    counts.set(item.status, (counts.get(item.status) ?? 0) + 1);
  }

  const entries: StatusFilter[] = ["all", ...STATUSES];

  return (
    <div
      role="group"
      aria-label="Filter by status"
      className="flex min-w-0 items-center gap-1 overflow-x-auto scrollbar-none"
    >
      {entries.map((status) => {
        const active = statusFilter === status;
        const count = counts.get(status) ?? 0;
        return (
          <button
            key={status}
            type="button"
            aria-pressed={active}
            onClick={() => setStatusFilter(status)}
            className={cn(
              "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-chrome px-2 text-chrome-micro transition-colors focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none",
              active
                ? "bg-chrome-menu-active text-chrome-menu-text"
                : "text-chrome-muted hover:bg-chrome-menu-hover hover:text-chrome-menu-text",
            )}
          >
            {status === "all" ? "All" : STATUS_FILTER_LABELS[status]}
            <span
              className={cn(
                "tabular-nums",
                active ? "text-chrome-menu-text" : "opacity-70",
              )}
            >
              {count}
            </span>
          </button>
        );
      })}
    </div>
  );
}
