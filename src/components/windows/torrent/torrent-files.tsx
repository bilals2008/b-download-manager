import { useMemo, useState } from "react";

import { Progress } from "@/components/ui/progress";
import { Checkbox } from "@/components/ui/checkbox";
import { Tooltip } from "@/components/ui/tooltip";
import { formatSize } from "@/lib/downloads";
import type { TorrentFile, TorrentJob } from "@/lib/ipc-torrent";
import { cn } from "@/lib/utils";

import { isKept, toggleWanted, wantedOf } from "./torrent-actions";

interface TorrentFilesProps {
  /** The job the reader is looking at. */
  job: TorrentJob;
  /** Whether a command is on its way, so the boxes wait. */
  busy?: boolean;
  /** Take a new set of files. Left out when the page cannot change them. */
  onWanted?: (wanted: number[]) => void;
}

/** The head of a table of the window: small, quiet and sticky. */
const HEAD =
  "sticky top-0 z-10 bg-chrome-row-alt py-1.5 text-chrome-micro font-normal text-chrome-muted";

/** The column the files are in, and which way they run. */
type FileSort = { key: "name" | "size" | "progress"; desc: boolean } | null;

const COLUMNS: readonly { key: "name" | "size" | "progress"; label: string; className: string }[] =
  [
    { key: "name", label: "File", className: "" },
    { key: "progress", label: "Progress", className: "w-24 pr-3" },
    { key: "size", label: "Size", className: "w-20 pr-2 text-right" },
  ];

/** The files in the order the reader asked for. */
function ordered(
  files: readonly TorrentFile[],
  sort: FileSort,
): { file: TorrentFile; index: number }[] {
  const rows = files.map((file, index) => ({ file, index }));
  if (!sort) {
    return rows;
  }
  const direction = sort.desc ? -1 : 1;
  return rows.sort((a, b) => {
    switch (sort.key) {
      case "name":
        return a.file.path.localeCompare(b.file.path) * direction;
      case "size":
        return (a.file.length - b.file.length) * direction;
      case "progress":
        return (a.file.progress - b.file.progress) * direction;
    }
  });
}

/**
 * The files of a job, each one with how much of it is on disk.
 *
 * The box on the left is the file's priority: it says whether the engine
 * writes it at all, and a file that is left out says so in words instead of
 * looking like one that has not started. Sorting by name, size or progress is
 * the only order a reader can change here; the engine's own order is kept
 * until one is picked.
 */
export function TorrentFiles({ job, busy = false, onWanted }: TorrentFilesProps) {
  const [sort, setSort] = useState<FileSort>(null);

  const rows = useMemo(() => ordered(job.files, sort), [job.files, sort]);

  if (job.files.length === 0) {
    return (
      <p className="py-8 text-center text-xs text-chrome-muted">
        File list not known yet. It appears when a peer answers.
      </p>
    );
  }

  function pick(key: "name" | "size" | "progress") {
    setSort((current) =>
      current?.key === key
        ? current.desc
          ? null
          : { key, desc: true }
        : { key, desc: false },
    );
  }

  return (
    <table className="w-full table-fixed border-collapse text-xs">
      <thead>
        <tr className="text-left">
          <th scope="col" className={`${HEAD} w-6 pl-1`}>
            <span className="sr-only">Keep</span>
          </th>
          {COLUMNS.map((column) => {
            const active = sort?.key === column.key;
            return (
              <th
                key={column.key}
                scope="col"
                aria-sort={
                  active ? (sort?.desc ? "descending" : "ascending") : "none"
                }
                className={`${HEAD} ${column.className}`}
              >
                <button
                  type="button"
                  onClick={() => pick(column.key)}
                  className={cn(
                    "flex w-full items-center gap-1 text-chrome-micro font-normal transition-colors hover:text-chrome-menu-text focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none",
                    column.className.includes("text-right") && "justify-end",
                    active ? "text-chrome-menu-text" : "text-chrome-muted",
                  )}
                >
                  {column.label}
                  {active ? (
                    <span aria-hidden="true" className="text-chrome-caption">
                      {sort?.desc ? "↓" : "↑"}
                    </span>
                  ) : null}
                </button>
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {rows.map(({ file, index }) => {
          const kept = isKept(job, index);
          return (
            <tr
              key={`${index}-${file.path}`}
              className="odd:hover:bg-chrome-popup-hover even:bg-chrome-row-alt even:hover:bg-chrome-popup-hover"
            >
              <td className="py-1 pl-1">
                {onWanted ? (
                  <Checkbox
                    label=""
                    aria-label={`Keep ${file.path}`}
                    checked={kept}
                    disabled={busy || (kept && wantedOf(job).length === 1)}
                    onChange={() =>
                      onWanted(toggleWanted(job, index))
                    }
                    className="py-0"
                  />
                ) : null}
              </td>
              <td className="py-1.5 pr-3">
                <span className="flex min-w-0 items-center gap-2">
                  <Tooltip content={file.path} className="min-w-0 flex-1">
                    <span
                      className={cn(
                        "block truncate",
                        kept ? "text-chrome-menu-text" : "text-chrome-muted",
                      )}
                    >
                      {file.path}
                    </span>
                  </Tooltip>
                  {!kept ? (
                    <span className="shrink-0 text-chrome-micro text-chrome-muted">
                      left out
                    </span>
                  ) : file.done ? (
                    <span className="shrink-0 text-chrome-micro text-chrome-muted">
                      done
                    </span>
                  ) : null}
                </span>
              </td>
              <td className="py-1.5 pr-3">
                <span className="flex items-center gap-2">
                  <Progress
                    value={file.progress * 100}
                    aria-label={`Progress of ${file.path}`}
                    className="h-1 flex-1"
                  />
                  <span className="w-8 shrink-0 text-right text-chrome-micro tabular-nums text-chrome-muted">
                    {Math.round(file.progress * 100)}%
                  </span>
                </span>
              </td>
              <td className="py-1.5 pr-2 text-right text-chrome-micro tabular-nums text-chrome-muted">
                {formatSize(file.length)}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
