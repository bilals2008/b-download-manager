import { useMemo } from "react";

import { Tooltip } from "@/components/ui/tooltip";
import { Dialog } from "@/components/ui/dialog";
import {
  displayFileName,
  formatSize,
  formatSpeed,
  type Download,
} from "@/lib/downloads";
import { buildInsights } from "@/lib/insights";

interface InsightsDialogProps {
  downloads: readonly Download[];
  /** Select the rows of a duplicate group in the list. */
  onSelectIds: (ids: number[]) => void;
  onClose: () => void;
}

const SURFACE = "rounded-lg bg-chrome-canvas p-3";

/**
 * A compact report of the download list: totals, the last seven days, the
 * categories and sites that take the most space, and duplicate entries worth
 * cleaning up.
 */
export function InsightsDialog({
  downloads,
  onSelectIds,
  onClose,
}: InsightsDialogProps) {
  const insights = useMemo(() => buildInsights(downloads), [downloads]);
  const busiestDay = Math.max(1, ...insights.activity.map((day) => day.count));
  const empty = insights.total === 0;

  return (
    <Dialog
      open
      title="Download insights"
      description="A look at what you downloaded, from the list on this computer."
      onClose={onClose}
      className="w-[min(46rem,calc(100vw-2rem))]"
      bodyClassName="min-h-0 overflow-y-auto scrollbar-thin px-4 pb-4"
    >
      <div data-autofocus tabIndex={-1} className="sr-only">
        Download insights
      </div>
      {empty ? (
        <p className="rounded-lg bg-chrome-canvas px-4 py-10 text-center text-xs text-chrome-muted">
          Download something and its numbers show up here.
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat
              label="Saved to disk"
              value={formatSize(insights.completedBytes)}
              note={`${insights.completed} of ${insights.total} finished`}
            />
            <Stat
              label="Live speed"
              value={
                insights.activeSpeed > 0
                  ? formatSpeed(insights.activeSpeed)
                  : "Idle"
              }
              note={`${insights.active} downloading`}
            />
            <Stat
              label="Average file"
              value={
                insights.averageSize > 0
                  ? formatSize(insights.averageSize)
                  : "—"
              }
              note="Finished downloads"
            />
            <Stat
              label="Largest file"
              value={
                insights.largest ? formatSize(insights.largest.size || insights.largest.downloaded) : "—"
              }
              note={
                insights.largest
                  ? displayFileName(insights.largest.fileName)
                  : "Nothing yet"
              }
              truncate
            />
          </div>

          <section aria-label="Last seven days" className={SURFACE}>
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-xs font-medium text-chrome-menu-text">
                Last 7 days
              </h3>
              <span className="text-chrome-micro tabular-nums text-chrome-muted">
                {insights.activity.reduce((sum, day) => sum + day.count, 0)}{" "}
                added
              </span>
            </div>
            <div className="mt-3 flex h-20 items-end gap-2">
              {insights.activity.map((day) => (
                <Tooltip
                  key={day.start}
                  content={`${day.label}: ${day.count} ${day.count === 1 ? "download" : "downloads"} · ${formatSize(day.bytes)}`}
                  side="top"
                  className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
                >
                  <span className="flex w-full flex-1 items-end justify-center">
                    <span
                      className={
                        "block w-full max-w-8 rounded-t-sm " +
                        (day.count > 0 ? "bg-progress" : "bg-chrome-line")
                      }
                      style={{
                        height:
                          day.count > 0
                            ? `${Math.max(8, Math.round((day.count / busiestDay) * 100))}%`
                            : "2px",
                      }}
                    />
                  </span>
                  <span className="text-chrome-caption text-chrome-muted">
                    {day.label}
                  </span>
                </Tooltip>
              ))}
            </div>
          </section>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <section aria-label="Categories" className={SURFACE}>
              <h3 className="text-xs font-medium text-chrome-menu-text">
                By category
              </h3>
              {insights.categories.length === 0 ? (
                <p className="mt-2 text-chrome-micro text-chrome-muted">
                  No downloads yet.
                </p>
              ) : (
                <ul className="mt-2 flex flex-col gap-2">
                  {insights.categories.slice(0, 6).map((slice) => (
                    <li key={slice.name}>
                      <div className="flex items-baseline justify-between gap-2 text-chrome-micro">
                        <span className="truncate text-chrome-menu-text">
                          {slice.name}
                        </span>
                        <span className="shrink-0 tabular-nums text-chrome-muted">
                          {formatSize(slice.bytes)} · {slice.count}
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-progress-track">
                        <div
                          className="h-full rounded-full bg-progress"
                          style={{
                            width: `${Math.max(2, Math.round(slice.share * 100))}%`,
                          }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section aria-label="Sites" className={SURFACE}>
              <h3 className="text-xs font-medium text-chrome-menu-text">
                Top sites
              </h3>
              {insights.hosts.length === 0 ? (
                <p className="mt-2 text-chrome-micro text-chrome-muted">
                  No sites yet.
                </p>
              ) : (
                <ul className="mt-2 flex flex-col gap-2">
                  {insights.hosts.slice(0, 6).map((site) => (
                    <li
                      key={site.host}
                      className="flex items-baseline justify-between gap-3 text-chrome-micro"
                    >
                      <Tooltip
                        content={site.host}
                        side="top"
                        className="block min-w-0"
                      >
                        <span className="block truncate text-chrome-menu-text">
                          {site.host}
                        </span>
                      </Tooltip>
                      <span className="shrink-0 tabular-nums text-chrome-muted">
                        {formatSize(site.bytes)} · {site.count}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section aria-label="Duplicates" className={SURFACE}>
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-xs font-medium text-chrome-menu-text">
                Duplicates
              </h3>
              <span className="text-chrome-micro tabular-nums text-chrome-muted">
                {insights.duplicates.length}{" "}
                {insights.duplicates.length === 1 ? "group" : "groups"}
              </span>
            </div>
            {insights.duplicates.length === 0 ? (
              <p className="mt-2 text-chrome-micro text-chrome-muted">
                No duplicate links or files found.
              </p>
            ) : (
              <ul className="mt-2 flex flex-col gap-1.5">
                {insights.duplicates.slice(0, 6).map((group) => (
                  <li
                    key={group.key}
                    className="flex items-center gap-3 rounded-chrome bg-chrome-panel px-2.5 py-1.5"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-chrome-micro text-chrome-menu-text">
                        {group.label}
                      </span>
                      <span className="mt-0.5 block text-chrome-caption text-chrome-muted">
                        {group.kind === "link"
                          ? "Same link"
                          : "Same file name and size"}{" "}
                        · {group.ids.length} downloads · {formatSize(group.bytes)}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectIds(group.ids)}
                      className="shrink-0 rounded-chrome bg-chrome-canvas px-2.5 py-1 text-chrome-micro text-chrome-menu-text transition-colors hover:bg-chrome-menu-hover focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none"
                    >
                      Show in list
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </Dialog>
  );
}

function Stat({
  label,
  value,
  note,
  truncate = false,
}: {
  label: string;
  value: string;
  note: string;
  truncate?: boolean;
}) {
  return (
    <div className={SURFACE}>
      <p className="text-chrome-caption font-medium tracking-wide text-chrome-muted uppercase">
        {label}
      </p>
      <p
        className={
          "mt-1 text-lg leading-6 font-semibold tabular-nums text-chrome-menu-text " +
          (truncate ? "truncate" : "")
        }
      >
        {value}
      </p>
      <p className="mt-0.5 truncate text-chrome-micro text-chrome-muted">
        {note}
      </p>
    </div>
  );
}
