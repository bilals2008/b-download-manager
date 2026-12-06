import { useRef } from "react";

import { FileTypeIcon, StatusMark } from "@/components/icons/desktop-icons";
import { TorrentGlyph } from "@/components/icons/ui-icons";
import { Tooltip } from "@/components/ui/tooltip";
import { SelectionCheckbox } from "@/components/workspace/selection-checkbox";
import { DownloadProgress } from "@/components/workspace/download-progress";
import {
  displayFileName,
  formatEta,
  formatSize,
  formatSpeed,
  progressOf,
  STATUS_LABELS,
  type Download,
} from "@/lib/downloads";
import { cn } from "@/lib/utils";
import type { SelectMode } from "@/state/download-store";

interface DownloadRowProps {
  item: Download;
  selected: boolean;
  /** The checkbox picks this row alone. */
  onToggle: () => void;
  /** A click on the row: replace the selection, or extend it with Shift/Ctrl. */
  onSelect: (mode: SelectMode) => void;
  /** Open the menu of the row, the way a right click does. */
  onOpenMenu: (at: { x: number; y: number }, trigger: HTMLElement | null) => void;
  /** Open the progress window of the row, the way a double click does. */
  onOpen: () => void;
  /** Open the window that explains a failed row and offers to recover it. */
  onOpenFailure: () => void;
}

/**
 * One download as a row: the name, the size, the progress as a percentage,
 * the speed, the time left and the status. The folder is not repeated under
 * the name; it is there when the row is opened, in its menu and in the
 * categories pane. Nothing opens under the row, so the list stays
 * a list.
 */
export function DownloadRow({
  item,
  selected,
  onToggle,
  onSelect,
  onOpenMenu,
  onOpen,
  onOpenFailure,
}: DownloadRowProps) {
  const nameRef = useRef<HTMLDivElement>(null);
  const status = STATUS_LABELS[item.status];
  const stage = downloadStage(item);
  const percent = progressOf(item);
  const knownSize = item.size > 0;

  /** The menu of a row opens at the pointer, or at the row for the keyboard. */
  function openMenu(at?: { x: number; y: number }) {
    const box = nameRef.current?.getBoundingClientRect();
    onOpenMenu(
      at ?? { x: box?.left ?? 0, y: box?.bottom ?? 0 },
      nameRef.current,
    );
  }

  return (
    <tr
      data-download-id={item.id}
      aria-selected={selected}
      onClick={(event) => {
        if (event.shiftKey) {
          onSelect("range");
        } else if (event.ctrlKey || event.metaKey) {
          onSelect("toggle");
        } else {
          onSelect("replace");
        }
      }}
      onDoubleClick={(event) => {
        // The checkbox already answered the double click with two toggles.
        if ((event.target as HTMLElement).closest("input")) {
          return;
        }
        onOpen();
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        openMenu({ x: event.clientX, y: event.clientY });
      }}
      onKeyDown={(event) => {
        if (
          event.key === "ContextMenu" ||
          (event.shiftKey && event.key === "F10")
        ) {
          event.preventDefault();
          openMenu();
        }
      }}
      className={cn(
        // The scroll margin keeps a row clear of the sticky header when the
        // list brings it into view for the keyboard or for Find.
        "scroll-mt-9 select-none transition-colors",
        selected
          ? "bg-chrome-menu-active"
          : "hover:bg-chrome-menu-hover",
      )}
    >
      <td className="px-3 py-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <SelectionCheckbox
            checked={selected}
            label={`Select ${displayFileName(item.fileName)}`}
            onToggle={onToggle}
          />

          {/* A torrent says so with its own mark instead of a file type: the
              row is a folder of files coming from a swarm, and no single
              extension can stand for it. */}
          {item.torrent ? (
            <TorrentGlyph className="size-5.5 shrink-0 text-icon-amber" />
          ) : (
            <FileTypeIcon
              category={item.category}
              name={item.fileName}
              className="size-5.5 shrink-0"
            />
          )}

          <div ref={nameRef} className="min-w-0 flex-1">
            <span className="flex min-w-0 items-center gap-2">
              <Tooltip
                content={item.torrent ? item.savePath : item.url}
                side="bottom"
                className="block min-w-0"
              >
                <span className="block truncate text-chrome-menu-text">
                  {displayFileName(item.fileName)}
                </span>
              </Tooltip>
              {item.torrent ? (
                <span className="shrink-0 rounded-chrome bg-chrome-row-alt px-1.5 py-px text-chrome-micro text-chrome-muted">
                  Torrent
                </span>
              ) : null}
            </span>
            {item.torrent ? (
              <span className="mt-0.5 block truncate text-chrome-micro text-chrome-muted">
                {item.torrentFiles ?? 0}{" "}
                {item.torrentFiles === 1 ? "file" : "files"} · {item.savePath}
              </span>
            ) : null}
            {stage ? (
              <span className="mt-0.5 block truncate text-chrome-micro text-chrome-muted">
                {stage}
              </span>
            ) : null}
            {item.error ? (
              <Tooltip
                content={`${item.error} — open the failure details`}
                side="bottom"
                className="block min-w-0"
              >
                <button
                  type="button"
                  onClick={(event) => {
                    // The row's own click would only move the selection; this
                    // opens the window that offers the recovery actions.
                    event.stopPropagation();
                    onOpenFailure();
                  }}
                  onDoubleClick={(event) => event.stopPropagation()}
                  className="mt-0.5 block w-full truncate rounded-chrome text-left text-chrome-micro text-icon-red-bright transition-colors hover:underline focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none"
                >
                  {item.error}
                </button>
              </Tooltip>
            ) : null}
          </div>
        </div>
      </td>

      <td className="px-3 py-2 text-right tabular-nums text-chrome-menu-text">
        {knownSize ? formatSize(item.size) : "-"}
      </td>

      <td className="px-3 py-2 text-right tabular-nums text-chrome-menu-text">
        {knownSize ? (
          <DownloadProgress
            value={percent}
            status={item.status}
            label={`${item.fileName} progress`}
          />
        ) : (
          "-"
        )}
      </td>

      <td className="px-3 py-2 text-right tabular-nums text-chrome-menu-text">
        {formatSpeed(item.speed) || "-"}
      </td>

      <td className="px-3 py-2 text-right tabular-nums text-chrome-menu-text">
        {item.status === "downloading" ? formatEta(item.eta) : "-"}
      </td>

      <td className="px-3 py-2">
        <span className="inline-flex items-center gap-1.5 text-chrome-menu-text">
          <StatusMark status={item.status} className="size-4 shrink-0" />
          {status}
        </span>
      </td>
    </tr>
  );
}

/** The phases a running video passes through under its name. */
const MEDIA_PHASES = new Set([
  "starting",
  "video",
  "audio",
  "joining",
  "saving",
  "merging",
]);

/**
 * The stage a media row shows under its name, when it adds to the status.
 *
 * A stopped row keeps the word "Stopped" until the next run has read its
 * page, so a row that is downloading went on saying "Downloading" beside
 * "Stopped". Only a phase of a run in progress is drawn here; a state is
 * the status column's job, and saying it twice is saying it wrong.
 */
function downloadStage(item: Download): string | null {
  const stage = item.mediaStage?.trim();
  if (!stage || item.error || item.status !== "downloading") {
    return null;
  }
  return MEDIA_PHASES.has(stage.toLowerCase()) ? stage : null;
}
