import { PauseGlyph, PlayGlyph, StopGlyph } from "@/components/icons/action-icons";
import { ChevronDown, ChevronUp, CloseGlyph } from "@/components/icons/ui-icons";
import { DownloadProgress } from "@/components/workspace/download-progress";
import { Tooltip } from "@/components/ui/tooltip";
import {
  displayFileName,
  formatSize,
  progressOf,
  STATUS_LABELS,
  type Download,
} from "@/lib/downloads";

interface QueueRowProps {
  item: Download;
  /** Its place in the waiting order, counted from one. */
  position: number;
  /** Whether the queue is running this row right now. */
  running: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  /** A command is on its way; the controls wait for it. */
  busy: boolean;
  onStartNow: () => void;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
  onPause: () => void;
  onStop: () => void;
  onOpen: () => void;
}

const ICON_BUTTON =
  "grid size-6 shrink-0 place-items-center rounded-chrome text-chrome-muted transition-colors hover:bg-chrome-popup-hover hover:text-chrome-menu-text focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none disabled:pointer-events-none disabled:opacity-30";

/**
 * One row of the queue: its place, its name, how far it has got, and the two
 * or four commands that make sense for it. A running row is held and stopped;
 * a waiting one is started now, moved, or taken out.
 */
export function QueueRow({
  item,
  position,
  running,
  canMoveUp,
  canMoveDown,
  busy,
  onStartNow,
  onMove,
  onRemove,
  onPause,
  onStop,
  onOpen,
}: QueueRowProps) {
  const size = item.size > 0 ? formatSize(item.size) : "Size unknown";

  return (
    <li
      data-queue-id={item.id}
      className="group flex min-w-0 items-start gap-1.5 rounded-chrome px-1.5 py-1.5 transition-colors hover:bg-chrome-menu-hover"
    >
      <span
        aria-hidden="true"
        className="w-4 shrink-0 pt-0.5 text-right text-chrome-micro tabular-nums text-chrome-muted"
      >
        {position}
      </span>

      <div className="min-w-0 flex-1">
        <Tooltip content={item.url} side="bottom" className="block min-w-0">
          <button
            type="button"
            onClick={onOpen}
            className="block w-full truncate rounded-chrome text-left text-xs text-chrome-menu-text focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none"
          >
            {displayFileName(item.fileName)}
          </button>
        </Tooltip>
        {running ? (
          <DownloadProgress
            value={progressOf(item)}
            status={item.status}
            label={`${displayFileName(item.fileName)} progress`}
            className="mt-1"
          />
        ) : (
          <p className="mt-0.5 truncate text-chrome-micro text-chrome-muted">
            {size}
            {item.status === "paused" ? ` · ${STATUS_LABELS.paused}` : null}
          </p>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        {running ? (
          <>
            <Tooltip content="Pause and remove from the queue" side="top">
              <button
                type="button"
                aria-label={`Pause ${displayFileName(item.fileName)}`}
                disabled={busy}
                onClick={onPause}
                className={ICON_BUTTON}
              >
                <PauseGlyph className="size-3.5" />
              </button>
            </Tooltip>
            <Tooltip content="Stop" side="top">
              <button
                type="button"
                aria-label={`Stop ${displayFileName(item.fileName)}`}
                disabled={busy}
                onClick={onStop}
                className={ICON_BUTTON}
              >
                <StopGlyph className="size-3.5" />
              </button>
            </Tooltip>
          </>
        ) : (
          <>
            <Tooltip content="Start this download now" side="top">
              <button
                type="button"
                aria-label={`Start ${displayFileName(item.fileName)} now`}
                disabled={busy}
                onClick={onStartNow}
                className={ICON_BUTTON}
              >
                <PlayGlyph className="size-3.5" />
              </button>
            </Tooltip>
            <Tooltip content="Move up" side="top">
              <button
                type="button"
                aria-label={`Move ${displayFileName(item.fileName)} up`}
                disabled={busy || !canMoveUp}
                onClick={() => onMove(-1)}
                className={ICON_BUTTON}
              >
                <ChevronUp className="size-3.5" />
              </button>
            </Tooltip>
            <Tooltip content="Move down" side="top">
              <button
                type="button"
                aria-label={`Move ${displayFileName(item.fileName)} down`}
                disabled={busy || !canMoveDown}
                onClick={() => onMove(1)}
                className={ICON_BUTTON}
              >
                <ChevronDown className="size-3.5" />
              </button>
            </Tooltip>
            <Tooltip content="Remove from the queue" side="top">
              <button
                type="button"
                aria-label={`Remove ${displayFileName(item.fileName)} from the queue`}
                disabled={busy}
                onClick={onRemove}
                className={ICON_BUTTON}
              >
                <CloseGlyph className="size-3.5" />
              </button>
            </Tooltip>
          </>
        )}
      </div>
    </li>
  );
}
