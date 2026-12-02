import { useEffect, useState } from "react";

import { CloseGlyph, DownloadGlyph } from "@/components/icons/ui-icons";
import { MiniDownloadRow } from "@/components/mini/mini-download-row";
import { useMiniDownloads } from "@/components/mini/use-mini-downloads";
import { Tooltip } from "@/components/ui/tooltip";
import { formatSpeed } from "@/lib/downloads";
import { describeError } from "@/lib/errors";
import { hideMiniPanel, showMiniPanelWhenPainted } from "@/lib/ipc-mini";
import { pauseDownload, resumeDownload } from "@/lib/ipc";
import { cn } from "@/lib/utils";
import type { DownloadInfo } from "@/types";

interface MiniPanelProps {
  /** The panel was restored at startup, so it appears without focus. */
  quiet?: boolean;
}

/**
 * The floating downloads panel: a compact, always-on-top window for the
 * transfers in flight. It carries the file name, the meter, the rate and the
 * one control worth having at this size. Positioning and resizing belong to
 * the native window, so the panel simply fills whatever the reader gives it.
 */
export function MiniPanel({ quiet = false }: MiniPanelProps) {
  const { rows, speeds, summary } = useMiniDownloads();
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    showMiniPanelWhenPainted(quiet);
  }, [quiet]);

  // Escape puts the panel away, the way it closes the other small windows.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        void hideMiniPanel().catch(() => {});
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  async function toggle(info: DownloadInfo) {
    if (busy !== null) {
      return;
    }
    setBusy(info.id);
    setError(null);
    try {
      if (info.status === "running") {
        await pauseDownload(info.id);
      } else {
        await resumeDownload(info.id);
      }
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setBusy(null);
    }
  }

  const rate = summary.speed > 0 ? formatSpeed(summary.speed) : "";
  const live = summary.running > 0;

  return (
    <div className="flex h-dvh flex-col overflow-hidden rounded-lg border border-chrome-line bg-chrome-popup text-chrome-menu-text">
      <header
        data-tauri-drag-region
        className="flex shrink-0 items-center gap-2.5 border-b border-chrome-line py-2 pr-1.5 pl-3"
      >
        <span
          aria-hidden="true"
          className={cn(
            "size-1.5 shrink-0 rounded-full",
            live ? "bg-progress motion-safe:animate-pulse" : "bg-chrome-muted",
          )}
        />
        <div
          data-tauri-drag-region
          className="min-w-0 flex-1 select-none py-0.5"
        >
          <p className="truncate text-xs font-medium text-chrome-title-text">
            Active downloads
          </p>
          <p className="truncate text-[11px] tabular-nums text-chrome-muted">
            {summary.label}
            {rate ? ` · ${rate}` : ""}
          </p>
        </div>
        <Tooltip content="Hide panel" side="bottom">
          <button
            type="button"
            aria-label="Hide the floating panel"
            onClick={() => void hideMiniPanel().catch(() => {})}
            className={cn(
              "flex size-7 shrink-0 items-center justify-center rounded-chrome",
              "text-chrome-muted transition-colors",
              "hover:bg-chrome-danger hover:text-chrome-danger-text",
              "focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:outline-none focus-visible:ring-inset",
            )}
          >
            <CloseGlyph className="size-3" />
          </button>
        </Tooltip>
      </header>

      {rows.length === 0 ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-6 pb-6 text-center">
          <DownloadGlyph className="size-5 text-chrome-muted/60" />
          <p className="text-xs text-chrome-menu-text">No active downloads</p>
          <p className="text-[11px] leading-relaxed text-chrome-muted">
            Transfers you start appear here, with their speed and controls.
          </p>
        </div>
      ) : (
        <ul
          aria-label="Active downloads"
          className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto scrollbar-thin p-1.5"
        >
          {rows.map((info) => (
            <MiniDownloadRow
              key={info.id}
              info={info}
              speed={speeds[info.id] ?? 0}
              busy={busy === info.id}
              disabled={busy !== null}
              onPause={() => void toggle(info)}
              onResume={() => void toggle(info)}
            />
          ))}
        </ul>
      )}

      {error ? (
        <p
          role="alert"
          className="shrink-0 border-t border-chrome-line px-3 py-1.5 text-[11px] text-destructive"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
