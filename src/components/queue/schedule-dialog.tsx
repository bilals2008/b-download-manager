import { useState } from "react";

import { PlayGlyph, StopGlyph } from "@/components/icons/action-icons";
import { QUEUE_LIMIT_OPTIONS } from "@/components/queue/limits";
import { QueueFiles } from "@/components/queue/queue-files";
import { ScheduleFields } from "@/components/settings/schedule-settings";
import { SettingRow } from "@/components/settings/settings-page";
import { Dialog } from "@/components/ui/dialog";
import { DialogAction } from "@/components/ui/dialog-action";
import { ListBox } from "@/components/ui/listbox";
import { useQueue, type QueueView } from "@/components/workspace/use-queue";
import type { ScheduleStatus } from "@/lib/ipc-schedule";
import { cn } from "@/lib/utils";
import { useDownloads } from "@/state/download-store";

/** The two queues the window offers. */
type Page = "queue" | "limits";

/** The two views of the main download queue. */
type Tab = "schedule" | "files";

const PAGES: { id: Page; label: string }[] = [
  { id: "queue", label: "Main download queue" },
  { id: "limits", label: "Download limits" },
];

const TABS: { id: Tab; label: string }[] = [
  { id: "schedule", label: "Schedule" },
  { id: "files", label: "Files in the queue" },
];

const TAB_ITEM =
  "h-7 rounded-chrome px-2.5 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none";

const SUB_TAB_ITEM =
  "h-6 rounded-chrome px-2 text-chrome-micro transition-colors focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none";

interface ScheduleDialogProps {
  onClose: () => void;
}

/**
 * The Scheduler: one window for when the queue runs and what it will run.
 *
 * The tabs along the top pick what is being set up, the row under them splits
 * the main queue into its schedule and its files, and the bar at the bottom
 * starts or stops the queue from here. The rule itself is the engine's, read on
 * a clock there, so the window draws the state it reports and sends each change
 * as it is made: there is no Apply to press, which is what keeps the line at
 * the top honest about what will really happen at one in the morning.
 */
export function ScheduleDialog({ onClose }: ScheduleDialogProps) {
  const { downloads, reportError } = useDownloads();
  const queue = useQueue(downloads, reportError);
  const [page, setPage] = useState<Page>("queue");
  const [tab, setTab] = useState<Tab>("schedule");
  const [status, setStatus] = useState<ScheduleStatus | null>(null);

  return (
    <Dialog
      open
      title="Scheduler"
      onClose={onClose}
      className="w-[46rem] max-w-[calc(100vw-2rem)]"
      bodyClassName="p-0"
      footerClassName="px-3 pt-3"
      footer={
        <>
          <DialogAction
            icon={<PlayGlyph className="size-3.5" />}
            disabled={queue.busy || queue.active || queue.waiting.length === 0}
            onClick={queue.start}
          >
            Start now
          </DialogAction>
          <DialogAction
            icon={<StopGlyph className="size-3.5" />}
            disabled={queue.busy || !queue.active}
            onClick={queue.stop}
          >
            Stop
          </DialogAction>
          <span className="mr-auto" />
          <DialogAction data-autofocus onClick={onClose}>
            Close
          </DialogAction>
        </>
      }
    >
      <div className="flex h-[29rem] flex-col">
        <div
          role="tablist"
          aria-label="Queues"
          className="flex shrink-0 items-center justify-end gap-1 px-3 pt-2.5"
        >
          {PAGES.map((entry) => {
            const active = entry.id === page;
            return (
              <button
                key={entry.id}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls="scheduler-panel"
                onClick={() => setPage(entry.id)}
                className={cn(
                  TAB_ITEM,
                  active
                    ? "bg-primary font-medium text-primary-foreground"
                    : "text-chrome-muted hover:bg-chrome-menu-hover hover:text-chrome-menu-text",
                )}
              >
                {entry.label}
              </button>
            );
          })}
        </div>

        {page === "queue" ? (
          <div
            role="tablist"
            aria-label="Main download queue"
            className="flex shrink-0 items-center gap-1 px-3 pt-1.5"
          >
            {TABS.map((entry) => {
              const active = entry.id === tab;
              return (
                <button
                  key={entry.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls="scheduler-panel"
                  onClick={() => setTab(entry.id)}
                  className={cn(
                    SUB_TAB_ITEM,
                    active
                      ? "bg-chrome-row-alt text-chrome-menu-text"
                      : "text-chrome-muted hover:bg-chrome-menu-hover hover:text-chrome-menu-text",
                  )}
                >
                  {entry.label}
                </button>
              );
            })}
          </div>
        ) : null}

        <div
          id="scheduler-panel"
          role="tabpanel"
          aria-label={
            page === "limits"
              ? "Download limits"
              : tab === "schedule"
                ? "Schedule"
                : "Files in the queue"
          }
          className="flex min-h-0 flex-1 flex-col"
        >
          {page === "limits" ? (
            <LimitsPage queue={queue} />
          ) : tab === "schedule" ? (
            <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin px-4 pb-2">
              <ScheduleState status={status} />
              <ScheduleFields onStatus={setStatus} />
            </div>
          ) : (
            <QueueFiles queue={queue} />
          )}
        </div>
      </div>
    </Dialog>
  );
}

/**
 * What the schedule is doing right now, in one line and one dot.
 *
 * The dot is painted from the engine's own answer, so a rule that is on but
 * outside its window looks different from one that is running the queue.
 */
function ScheduleState({ status }: { status: ScheduleStatus | null }) {
  const live = status?.enabled === true && status.open;
  const headline = !status
    ? "Reading the schedule…"
    : !status.enabled
      ? "Off. The queue runs only when you start it."
      : status.open
        ? "On schedule now."
        : status.next
          ? `Waiting for the next window: ${status.next}.`
          : "Scheduled.";

  return (
    <div className="mt-3 flex items-start gap-2 rounded-chrome bg-chrome-canvas px-2.5 py-2">
      <span
        aria-hidden="true"
        className={cn(
          "mt-1.5 size-1.5 shrink-0 rounded-full",
          live ? "bg-primary" : "bg-chrome-muted",
        )}
      />
      <div className="min-w-0">
        <p aria-live="polite" className="text-xs text-chrome-menu-text">
          {headline}
        </p>
        {status?.enabled && status.summary ? (
          <p className="mt-0.5 text-chrome-micro text-chrome-muted">
            {status.summary}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** How many downloads the queue runs at once, and what it is running now. */
function LimitsPage({ queue }: { queue: QueueView }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin px-4 pb-2">
      <p className="max-w-prose pt-3 text-xs leading-5 text-chrome-muted">
        How many downloads run at once. The rest wait their turn.
      </p>
      <SettingRow label="Downloads at the same time">
        <div className="w-16">
          <ListBox
            label="Downloads started at the same time"
            options={QUEUE_LIMIT_OPTIONS}
            value={String(queue.max)}
            onChange={(value) => queue.setMax(Number(value))}
            disabled={queue.busy}
          />
        </div>
      </SettingRow>
      <SettingRow label="Running now">
        <span className="text-xs tabular-nums text-chrome-menu-text">
          {queue.running.length}
        </span>
      </SettingRow>
      <SettingRow label="Waiting">
        <span className="text-xs tabular-nums text-chrome-menu-text">
          {queue.waiting.length}
        </span>
      </SettingRow>
      <SettingRow label="Queue">
        <span className="text-xs text-chrome-menu-text">
          {queue.active ? "Running" : "Stopped"}
        </span>
      </SettingRow>
    </div>
  );
}
