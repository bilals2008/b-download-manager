import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { CloseGlyph, DownloadGlyph } from "@/components/icons/ui-icons";
import { MiniDownloadRow } from "@/components/mini/mini-download-row";
import { useMiniDownloads } from "@/components/mini/use-mini-downloads";
import { Tooltip } from "@/components/ui/tooltip";
import { formatSpeed } from "@/lib/downloads";
import { describeError } from "@/lib/errors";
import {
  fitMiniPanel,
  hideMiniPanel,
  showMiniPanelWhenPainted,
} from "@/lib/ipc-mini";
import { pauseDownload, resumeDownload } from "@/lib/ipc";
import { miniPanelHeight, MINI_MAX_ROWS } from "@/lib/mini-size";
import { cn } from "@/lib/utils";
import type { DownloadInfo } from "@/types";

interface MiniPanelProps {
  /** The panel was restored at startup, so it appears without focus. */
  quiet?: boolean;
}

/** The root's border, which the window's inner size has to include. */
const FRAME = 2;

/**
 * The height the panel's content needs, or `null` before it can be read.
 *
 * The list is measured by its rows rather than by its own box, because the box
 * stretches to the window: three rows are counted and the rest scroll. The
 * empty state keeps its own height, so the panel shrinks to it instead of
 * leaving the space of a list that is not there.
 */
function contentHeight(
  header: HTMLElement | null,
  list: HTMLUListElement | null,
  empty: HTMLElement | null,
): number | null {
  if (!header) {
    return null;
  }
  const extra = header.getBoundingClientRect().height;
  if (list && list.children.length > 0) {
    const style = getComputedStyle(list);
    const padding =
      (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
    const gap = parseFloat(style.rowGap) || 0;
    const rows = Array.from(list.children).slice(0, MINI_MAX_ROWS);
    const height = rows.reduce(
      (total, row) => total + row.getBoundingClientRect().height,
      0,
    );
    return extra + padding + height + gap * Math.max(0, rows.length - 1);
  }
  return empty ? extra + empty.getBoundingClientRect().height : null;
}

/**
 * The floating downloads panel: a compact, always-on-top window for the
 * transfers in flight. It carries the file name, the meter, the rate and the
 * one control worth having at this size.
 *
 * The panel is as tall as its list and no taller: three rows show at once and
 * anything past them scrolls, so one transfer does not sit in a window built
 * for five. Positioning and width belong to the native window, and the height
 * follows the content rather than a saved preference.
 */
export function MiniPanel({ quiet = false }: MiniPanelProps) {
  const { rows, speeds, summary } = useMiniDownloads();
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const headerRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const emptyRef = useRef<HTMLDivElement>(null);
  const measured = useRef<number | undefined>(undefined);
  const painted = useRef(false);

  // The window is sized before it is first shown, and again whenever the list
  // changes height. A drag that lands within a pixel of the content is left
  // alone, so the window never fights the reader over the same value.
  useLayoutEffect(() => {
    const content = contentHeight(
      headerRef.current,
      listRef.current,
      emptyRef.current,
    );
    if (content === null) {
      return;
    }
    const height = miniPanelHeight(Math.ceil(content + FRAME));
    measured.current = height;
    if (!painted.current) {
      return;
    }
    if (Math.abs(window.innerHeight - height) < 1) {
      return;
    }
    void fitMiniPanel(height).catch(() => {
      // A panel that cannot be resized still shows its rows; the window keeps
      // the size it has until the next change.
    });
  }, [rows.length, error]);

  useEffect(() => {
    if (painted.current) {
      return;
    }
    painted.current = true;
    showMiniPanelWhenPainted(quiet, measured.current);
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
        ref={headerRef}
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
        <div
          ref={emptyRef}
          className="flex shrink-0 flex-col items-center gap-1.5 px-6 py-4 text-center"
        >
          <DownloadGlyph className="size-4 text-chrome-muted/60" />
          <p className="text-xs text-chrome-menu-text">No active downloads</p>
          <p className="text-[11px] leading-snug text-chrome-muted">
            Transfers you start appear here, with their speed and controls.
          </p>
        </div>
      ) : (
        <ul
          ref={listRef}
          aria-label="Active downloads"
          className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto scrollbar-thin p-1.5 [scrollbar-gutter:stable]"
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
