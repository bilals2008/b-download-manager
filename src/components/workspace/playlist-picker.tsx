import { useState } from "react";

import { WarningMark } from "@/components/icons/desktop-icons";
import { DownloadGlyph, PlaylistGlyph } from "@/components/icons/ui-icons";
import { SelectionCheckbox } from "@/components/workspace/selection-checkbox";
import { DialogAction } from "@/components/ui/dialog-action";
import { ListBox } from "@/components/ui/listbox";
import { LoaderMark } from "@/components/ui/loader";
import { SelectBar } from "@/components/ui/select-bar";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import {
  playlistClock,
  type PlaylistEntry,
} from "@/components/workspace/use-playlist";

/** One ceiling for every video in the list, as the reference dialog offers. */
const QUALITIES = [
  { value: "best", label: "Best quality" },
  { value: "1080", label: "Up to 1080p" },
  { value: "720", label: "Up to 720p" },
  { value: "480", label: "Up to 480p" },
  { value: "360", label: "Up to 360p" },
];

/** The rows drawn while the first entries are still arriving. */
const SKELETON_ROWS = 6;

interface PlaylistPickerProps {
  title: string;
  entries: PlaylistEntry[];
  chosen: string[];
  working: boolean;
  failure: string | null;
  truncated: boolean;
  busy: boolean;
  onToggle: (url: string) => void;
  onAll: () => void;
  onNone: () => void;
  /** Read the list again after it failed. */
  onRetry: () => void;
  onDownload: (maxHeight: number | null, start: boolean) => void;
}

/**
 * The flat list of a playlist: one checkbox and one duration per video, with
 * one quality for the whole selection.
 *
 * The panel is its own surface: the list scrolls inside it, so the dialog
 * around it does not grow a second scrollbar for every long channel. It is
 * drawn as one block — a header that says what list it is, the rows, and one
 * toolbar line under them — rather than a stack of labelled groups, and its
 * loading state is the application's own mark with the rows it is waiting
 * for, so a slow list does not look like a spinner that went nowhere.
 */
export function PlaylistPicker({
  title,
  entries,
  chosen,
  working,
  failure,
  truncated,
  busy,
  onToggle,
  onAll,
  onNone,
  onRetry,
  onDownload,
}: PlaylistPickerProps) {
  const [quality, setQuality] = useState("1080");
  // The queue is started with the selection unless the reader wants the rows
  // to wait for Start Queue.
  const [autoStart, setAutoStart] = useState(true);
  const playable = entries.filter((entry) => !entry.unavailable).length;
  const ceiling = quality === "best" ? null : Number(quality);
  // No entry has arrived yet: the rows are drawn in their place instead of
  // an empty panel with a wheel in the middle of it.
  const reading = working && entries.length === 0;
  const name = title.trim() || "Playlist";

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-chrome border border-chrome-line bg-chrome-canvas">
      {working ? (
        <span
          aria-hidden="true"
          className="pointer-events-none relative block h-0.5 shrink-0 overflow-hidden bg-chrome-row-alt"
        >
          <span className="absolute inset-y-0 left-0 w-1/3 bg-primary motion-safe:animate-indeterminate motion-reduce:left-0 motion-reduce:w-full motion-reduce:opacity-45" />
        </span>
      ) : null}

      <header className="flex min-w-0 shrink-0 items-center gap-2.5 px-3 py-2.5">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-chrome bg-chrome-row-alt text-chrome-menu-text">
          <PlaylistGlyph className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <Tooltip content={name} side="top" className="block min-w-0">
            <p className="truncate text-xs font-medium text-chrome-title-text">
              {name}
            </p>
          </Tooltip>
          <p
            role="status"
            className="truncate text-chrome-micro text-chrome-muted"
          >
            {reading
              ? "Reading the list…"
              : playable === 1
                ? "1 video"
                : `${playable} videos`}
          </p>
        </div>
        {working ? (
          <LoaderMark className="size-5" label="Reading the playlist" />
        ) : null}
      </header>

      {failure ? (
        <div
          role="alert"
          className="mx-3 mb-2 flex shrink-0 items-start gap-2 rounded-chrome bg-chrome-row-alt px-2.5 py-2"
        >
          <WarningMark tone="red" className="mt-px size-3.5 shrink-0" />
          <p className="min-w-0 flex-1 text-chrome-micro break-words text-chrome-menu-text">
            {failure}
          </p>
          <DialogAction
            tone="quiet"
            className="shrink-0"
            disabled={busy}
            onClick={onRetry}
          >
            Try again
          </DialogAction>
        </div>
      ) : null}

      {truncated ? (
        <p className="mx-3 mb-1.5 shrink-0 text-chrome-micro text-chrome-muted">
          Only the first videos are shown.
        </p>
      ) : null}

      {reading ? (
        <div
          aria-hidden="true"
          className="flex min-h-0 flex-1 flex-col gap-1 overflow-hidden px-2 pb-2 motion-safe:animate-pulse motion-reduce:animate-none"
        >
          {Array.from({ length: SKELETON_ROWS }, (_, row) => (
            <span
              key={row}
              className="flex shrink-0 items-center gap-2.5 px-1 py-1.5"
              style={{ opacity: 1 - row * 0.14 }}
            >
              <span className="size-3.5 shrink-0 rounded-[4px] bg-chrome-line" />
              <span
                className="h-2 min-w-0 flex-1 rounded-full bg-chrome-line"
                style={{ maxWidth: `${92 - row * 11}%` }}
              />
              <span className="h-2 w-6 shrink-0 rounded-full bg-chrome-line" />
            </span>
          ))}
        </div>
      ) : (
        <fieldset
          disabled={busy || working}
          className="flex min-h-0 flex-1 flex-col gap-px overflow-x-hidden overflow-y-auto px-2 pb-2 scrollbar-thin"
        >
          <legend className="sr-only">Videos</legend>
          {entries.map((entry) => (
            <PlaylistRow
              key={entry.url}
              entry={entry}
              checked={chosen.includes(entry.url)}
              onToggle={() => onToggle(entry.url)}
            />
          ))}
        </fieldset>
      )}

      <div className="flex min-w-0 shrink-0 items-center gap-2 border-t border-chrome-line px-3 py-2">
        <span className="shrink-0 text-chrome-micro text-chrome-muted">
          Quality
        </span>
        <div className="min-w-0 flex-1">
          <ListBox
            label="Quality for all videos"
            options={QUALITIES}
            value={quality}
            onChange={setQuality}
            disabled={busy}
          />
        </div>
        <span className="flex shrink-0 items-center gap-2 text-chrome-micro text-chrome-muted">
          Auto-start
          <Switch
            label="Start the queue automatically"
            checked={autoStart}
            onChange={setAutoStart}
            disabled={busy}
          />
        </span>
      </div>

      <div className="flex min-w-0 shrink-0 flex-wrap items-center gap-2 px-3 pb-3">
        <div className="min-w-0 flex-1">
          <SelectBar
            chosen={chosen.length}
            total={playable}
            onAll={onAll}
            onNone={onNone}
            disabled={busy || working}
          />
        </div>
        <DialogAction
          tone="primary"
          className="shrink-0"
          disabled={busy || working || chosen.length === 0}
          icon={<DownloadGlyph className="size-3.5" />}
          onClick={() => onDownload(ceiling, autoStart)}
        >
          Queue {chosen.length || ""} video{chosen.length === 1 ? "" : "s"}
        </DialogAction>
      </div>
    </div>
  );
}

function PlaylistRow({
  entry,
  checked,
  onToggle,
}: {
  entry: PlaylistEntry;
  checked: boolean;
  onToggle: () => void;
}) {
  const clock = playlistClock(entry.duration);
  const name = `${entry.title}${clock ? `, ${clock}` : ""}`;
  return (
    <label
      className={`flex min-w-0 shrink-0 items-center gap-2.5 rounded-chrome px-2 py-1.5 ${
        entry.unavailable
          ? "cursor-default text-chrome-muted"
          : "cursor-pointer text-chrome-menu-text hover:bg-chrome-popup-hover"
      } ${checked ? "bg-chrome-menu-active" : ""}`}
    >
      {entry.unavailable ? (
        <span className="size-4 shrink-0" aria-hidden="true" />
      ) : (
        <SelectionCheckbox checked={checked} label={name} onToggle={onToggle} />
      )}
      <Tooltip content={entry.title} side="top" className="min-w-0 flex-1">
        <span className="block truncate text-xs">{entry.title}</span>
      </Tooltip>
      {clock ? (
        <span className="shrink-0 text-chrome-micro tabular-nums text-chrome-muted">
          {clock}
        </span>
      ) : null}
    </label>
  );
}
