import { useMemo, useState } from "react";

import { ChevronDown, ChevronUp, CloseGlyph } from "@/components/icons/ui-icons";
import { Tooltip } from "@/components/ui/tooltip";
import type { QueueView } from "@/components/workspace/use-queue";
import {
  displayFileName,
  formatEta,
  formatSize,
  progressOf,
  STATUS_LABELS,
  type Download,
} from "@/lib/downloads";

/** The head of the table: small, quiet and stuck to the top while it scrolls. */
const HEAD =
  "sticky top-0 z-10 bg-chrome-row-alt py-1.5 text-chrome-micro font-normal text-chrome-muted";

const ICON_BUTTON =
  "grid size-7 shrink-0 place-items-center rounded-chrome text-chrome-muted transition-colors hover:bg-chrome-menu-active hover:text-chrome-menu-text focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none disabled:pointer-events-none disabled:opacity-30";

/** What the status column says: a running row's share, a waiting row's state. */
function statusText(item: Download, running: boolean): string {
  return running
    ? `${progressOf(item).toFixed(1)}%`
    : STATUS_LABELS[item.status];
}

/**
 * The files in the main download queue, the way the queue will run them.
 *
 * The engine owns the order, so this table reads it rather than sorting a copy
 * of its own. The three buttons under the table act on the row the reader
 * picked: a waiting row moves, and any row can leave the queue without its
 * bytes on disk being touched.
 */
export function QueueFiles({ queue }: { queue: QueueView }) {
  const [selectedId, setSelectedId] = useState<number | null>(null);

  // Running rows first, then the waiting ones in the order the engine holds.
  const rows = useMemo(
    () => [
      ...queue.running.map((item) => ({ item, running: true, index: -1 })),
      ...queue.waiting.map((item, index) => ({
        item,
        running: false,
        index,
      })),
    ],
    [queue.running, queue.waiting],
  );

  const selected = rows.find((row) => row.item.id === selectedId) ?? null;
  const busy = queue.busy;

  function move(delta: -1 | 1) {
    if (!selected || selected.running) {
      return;
    }
    queue.move(selected.item.id, Math.max(0, selected.index + delta));
  }

  function remove() {
    if (!selected) {
      return;
    }
    // A running row is held back instead of dequeued: it has to stop writing
    // before it can leave the queue, and holding keeps its bytes for a resume.
    if (selected.running) {
      queue.pause(selected.item.id);
    } else {
      queue.remove(selected.item.id);
    }
  }

  if (rows.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-6 pb-6 text-center">
        <p className="text-xs font-medium text-chrome-menu-text">
          Nothing is in the queue
        </p>
        <p className="mt-1 text-chrome-micro leading-5 text-chrome-muted">
          Add a link with Download later on, and it waits here.
        </p>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col px-3 pt-2">
      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
        <table className="w-full table-fixed border-collapse text-xs">
          <thead>
            <tr>
              <th className={`${HEAD} pl-2 text-left`}>File name</th>
              <th className={`${HEAD} w-20 text-right`}>Size</th>
              <th className={`${HEAD} w-28 pl-2 text-left`}>Status</th>
              <th className={`${HEAD} w-24 pr-2 text-right`}>Time left</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ item, running }) => {
              const active = item.id === selectedId;
              return (
                <tr
                  key={item.id}
                  aria-selected={active}
                  onClick={() => setSelectedId(item.id)}
                  className={
                    active
                      ? "bg-chrome-menu-active"
                      : "even:bg-chrome-row-alt hover:bg-chrome-popup-hover"
                  }
                >
                  <td className="max-w-0 py-1 pl-2">
                    <button
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      className="block w-full truncate rounded-chrome text-left text-chrome-menu-text focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none"
                    >
                      {displayFileName(item.fileName)}
                    </button>
                  </td>
                  <td className="py-1 text-right tabular-nums text-chrome-muted">
                    {item.size > 0 ? formatSize(item.size) : "—"}
                  </td>
                  <td className="truncate py-1 pl-2 text-chrome-muted">
                    {statusText(item, running)}
                  </td>
                  <td className="py-1 pr-2 text-right tabular-nums text-chrome-muted">
                    {running ? formatEta(item.eta) : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex shrink-0 items-center gap-1 pt-2">
        <Tooltip content="Move up" side="top">
          <button
            type="button"
            aria-label="Move the selected download up"
            disabled={
              busy || !selected || selected.running || selected.index <= 0
            }
            onClick={() => move(-1)}
            className={ICON_BUTTON}
          >
            <ChevronUp className="size-4" />
          </button>
        </Tooltip>
        <Tooltip content="Move down" side="top">
          <button
            type="button"
            aria-label="Move the selected download down"
            disabled={
              busy ||
              !selected ||
              selected.running ||
              selected.index >= queue.waiting.length - 1
            }
            onClick={() => move(1)}
            className={ICON_BUTTON}
          >
            <ChevronDown className="size-4" />
          </button>
        </Tooltip>
        <Tooltip content="Remove from the queue" side="top">
          <button
            type="button"
            aria-label="Remove the selected download from the queue"
            disabled={busy || !selected}
            onClick={remove}
            className={ICON_BUTTON}
          >
            <CloseGlyph className="size-4" />
          </button>
        </Tooltip>
        <p
          aria-live="polite"
          className="ml-2 truncate text-chrome-micro text-chrome-muted"
        >
          {queue.running.length} of {queue.max} running
          {queue.waiting.length > 0 ? ` · ${queue.waiting.length} waiting` : ""}
        </p>
      </div>
    </div>
  );
}
