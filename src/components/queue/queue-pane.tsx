import { PauseGlyph, PlayGlyph } from "@/components/icons/action-icons";
import { PlusGlyph } from "@/components/icons/ui-icons";
import { QUEUE_LIMIT_OPTIONS } from "@/components/queue/limits";
import { QueueEmptyArt } from "@/components/queue/queue-empty-art";
import { QueueRow } from "@/components/queue/queue-row";
import { ListBox } from "@/components/ui/listbox";
import { Tooltip } from "@/components/ui/tooltip";
import { useQueue } from "@/components/workspace/use-queue";
import { useScheduleStatus } from "@/components/workspace/use-schedule";
import { describeError } from "@/lib/errors";
import { openProgressWindow } from "@/lib/ipc";
import { cn } from "@/lib/utils";
import { useDownloads } from "@/state/download-store";

interface QueuePaneProps {
  /** Open Add URL, so an empty queue offers the way to fill it. */
  onAddDownload: () => void;
  /** Open Settings on the schedule that starts and stops the queue. */
  onOpenSchedule: () => void;
  className?: string;
}

/**
 * The download queue: what is running, what waits, and the few controls that
 * move it.
 *
 * The order and the running set are the engine's, so this panel shows what
 * Start Queue will really do rather than a second list that could drift. The
 * schedule is the same rule the status bar names; the panel only links to the
 * page that edits it.
 */
export function QueuePane({
  onAddDownload,
  onOpenSchedule,
  className,
}: QueuePaneProps) {
  const { downloads, reportError } = useDownloads();
  const queue = useQueue(downloads, reportError);
  const schedule = useScheduleStatus();
  const empty = queue.running.length === 0 && queue.waiting.length === 0;

  const summary = queue.active
    ? `${queue.running.length} of ${queue.max} running${
        queue.waiting.length > 0 ? ` · ${queue.waiting.length} waiting` : ""
      }`
    : queue.waiting.length > 0
      ? `${queue.waiting.length} waiting`
      : "Nothing waiting";

  const scheduleText = !schedule?.enabled
    ? "No schedule set"
    : schedule.open
      ? "On schedule now"
      : schedule.next
        ? `Runs ${schedule.next}`
        : "Scheduled";

  /** Show a waiting row in its progress window, the way a double click does. */
  function openRow(id: number) {
    void openProgressWindow(id).catch((failure: unknown) => {
      reportError(describeError(failure));
    });
  }

  return (
    <aside
      aria-label="Download queue"
      className={cn(
        "flex w-72 shrink-0 flex-col overflow-hidden rounded-lg bg-chrome-panel",
        className,
      )}
    >
      <div className="flex shrink-0 items-start justify-between gap-2 px-3 pt-2.5 pb-1.5">
        <div className="min-w-0">
          <h2 className="text-xs font-medium text-chrome-title-text">Queue</h2>
          <p aria-live="polite" className="mt-0.5 truncate text-chrome-micro text-chrome-muted">
            {summary}
          </p>
        </div>
        <Tooltip
          content={queue.active ? "Pause the queue" : "Start the queue"}
          side="left"
        >
          <button
            type="button"
            aria-pressed={queue.active}
            disabled={
              queue.busy || (!queue.active && queue.waiting.length === 0)
            }
            onClick={queue.active ? queue.stop : queue.start}
            className={cn(
              "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-chrome px-2.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40",
              queue.active
                ? "bg-chrome-row-alt text-chrome-menu-text hover:bg-chrome-menu-hover"
                : "bg-primary text-primary-foreground hover:opacity-90",
            )}
          >
            {queue.active ? (
              <PauseGlyph className="size-3.5" />
            ) : (
              <PlayGlyph className="size-3.5" />
            )}
            {queue.active ? "Stop" : "Start"}
          </button>
        </Tooltip>
      </div>

      <div className="flex shrink-0 items-center gap-2 px-3 pb-1.5">
        <span className="shrink-0 text-chrome-micro text-chrome-muted">
          At a time
        </span>
        <div className="w-14">
          <ListBox
            label="Downloads started at a time"
            options={QUEUE_LIMIT_OPTIONS}
            value={String(queue.max)}
            onChange={(value) => queue.setMax(Number(value))}
            disabled={queue.busy}
          />
        </div>
        <button
          type="button"
          onClick={onOpenSchedule}
          className="ml-auto min-w-0 truncate rounded-chrome px-1 py-0.5 text-right text-chrome-micro text-chrome-muted transition-colors hover:text-chrome-menu-text focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none"
        >
          {scheduleText}
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin px-1.5 pb-2">
        {empty ? (
          <div className="flex h-full flex-col items-center justify-center px-3 pb-4 text-center">
            <QueueEmptyArt className="size-16 text-chrome-muted" />
            <p className="mt-3 text-xs font-medium text-chrome-menu-text">
              The queue is empty
            </p>
            <p className="mt-1 text-chrome-micro text-chrome-muted">
              Turn on Download later when you add a link, or choose Add to
              queue on a download.
            </p>
            <button
              type="button"
              onClick={onAddDownload}
              className="mt-3 inline-flex items-center gap-1.5 rounded-chrome bg-chrome-canvas px-2.5 py-1.5 text-xs text-chrome-menu-text transition-colors hover:bg-chrome-menu-hover focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none"
            >
              <PlusGlyph className="size-3.5" />
              Add download
            </button>
          </div>
        ) : (
          <>
            {queue.running.length > 0 ? (
              <section aria-label="Running from the queue" className="mt-1">
                <h3 className="px-1.5 py-1 text-chrome-micro font-medium text-chrome-muted">
                  Running
                </h3>
                <ul className="flex flex-col">
                  {queue.running.map((item) => (
                    <QueueRow
                      key={item.id}
                      item={item}
                      position={Math.max(
                        1,
                        (queue.state?.order.indexOf(item.id) ?? 0) + 1,
                      )}
                      running
                      canMoveUp={false}
                      canMoveDown={false}
                      busy={queue.busy}
                      onStartNow={() => queue.startNow(item.id)}
                      onMove={() => undefined}
                      onRemove={() => queue.remove(item.id)}
                      onPause={() => queue.pause(item.id)}
                      onStop={() => queue.stopItem(item.id)}
                      onOpen={() => openRow(item.id)}
                    />
                  ))}
                </ul>
              </section>
            ) : null}

            {queue.waiting.length > 0 ? (
              <section aria-label="Waiting in the queue" className="mt-1">
                <h3 className="px-1.5 py-1 text-chrome-micro font-medium text-chrome-muted">
                  Waiting
                </h3>
                <ul className="flex flex-col">
                  {queue.waiting.map((item, index) => (
                    <QueueRow
                      key={item.id}
                      item={item}
                      position={index + 1}
                      running={false}
                      canMoveUp={index > 0}
                      canMoveDown={index < queue.waiting.length - 1}
                      busy={queue.busy}
                      onStartNow={() => queue.startNow(item.id)}
                      onMove={(delta) =>
                        queue.move(
                          item.id,
                          Math.max(
                            0,
                            (queue.state?.order.indexOf(item.id) ?? index) +
                              delta,
                          ),
                        )
                      }
                      onRemove={() => queue.remove(item.id)}
                      onPause={() => queue.pause(item.id)}
                      onStop={() => queue.stopItem(item.id)}
                      onOpen={() => openRow(item.id)}
                    />
                  ))}
                </ul>
              </section>
            ) : null}
          </>
        )}
      </div>
    </aside>
  );
}
