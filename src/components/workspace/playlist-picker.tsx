import { useState } from "react";

import { DownloadGlyph, SpinnerGlyph } from "@/components/icons/ui-icons";
import { SelectionCheckbox } from "@/components/workspace/selection-checkbox";
import { DialogAction } from "@/components/ui/dialog-action";
import { ListBox } from "@/components/ui/listbox";
import { SelectBar } from "@/components/ui/select-bar";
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
  onDownload: (maxHeight: number | null) => void;
}

/**
 * The flat list of a playlist: one checkbox and one duration per video, with
 * one quality for the whole selection. The panel is deliberately its own
 * surface — the list scrolls inside it, so the dialog around it does not grow
 * a second scrollbar for every long channel.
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
  onDownload,
}: PlaylistPickerProps) {
  const [quality, setQuality] = useState("1080");
  const playable = entries.filter((entry) => !entry.unavailable).length;
  const ceiling = quality === "best" ? null : Number(quality);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2.5 rounded-chrome border border-chrome-line bg-chrome-canvas p-3">
      <div role="status" className="flex min-w-0 shrink-0 items-center gap-2">
        <p className="min-w-0 flex-1 truncate text-xs text-chrome-title-text">
          {title || "Playlist"}
        </p>
        {working ? (
          entries.length > 0 ? (
            <SpinnerGlyph className="size-4 shrink-0 text-chrome-muted motion-safe:animate-spin motion-reduce:animate-none" />
          ) : null
        ) : (
          <span className="shrink-0 text-chrome-micro tabular-nums text-chrome-muted">
            {playable} videos
          </span>
        )}
      </div>
      {failure ? (
        <p role="alert" className="text-chrome-micro shrink-0 break-words text-chrome-error">
          {failure}
        </p>
      ) : null}
      {truncated ? (
        <p className="text-chrome-micro shrink-0 text-chrome-muted">
          Only the first videos are shown.
        </p>
      ) : null}

      {working && entries.length === 0 ? (
        <div
          role="status"
          className="flex min-h-0 flex-1 items-center justify-center"
        >
          <SpinnerGlyph className="size-7 text-chrome-muted motion-safe:animate-spin motion-reduce:animate-none" />
          <span className="sr-only">Reading the playlist…</span>
        </div>
      ) : (
        <fieldset
          disabled={busy || working}
          className="flex min-h-0 flex-1 flex-col gap-px overflow-y-auto overflow-x-hidden"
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

      <div className="flex min-w-0 shrink-0 items-center gap-2.5">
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
      </div>

      <div className="flex min-w-0 shrink-0 items-center gap-2">
        <SelectBar
          chosen={chosen.length}
          total={playable}
          onAll={onAll}
          onNone={onNone}
          disabled={busy || working}
        />
        <DialogAction
          tone="primary"
          className="ml-auto shrink-0"
          disabled={busy || working || chosen.length === 0}
          icon={<DownloadGlyph className="size-3.5" />}
          onClick={() => onDownload(ceiling)}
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
      className={`flex min-w-0 shrink-0 items-center gap-2 rounded-chrome px-2 py-1.5 ${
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
