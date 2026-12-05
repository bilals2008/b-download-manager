import { useEffect, useRef, useState } from "react";

import { Section, SettingRow } from "@/components/settings/settings-page";
import { ListBox } from "@/components/ui/listbox";
import { Switch } from "@/components/ui/switch";
import { describeError, isDesktop } from "@/lib/errors";
import {
  queueSchedule,
  setQueueSchedule,
  type EndAction,
  type QueueOptions,
  type QueueSchedule,
  type ScheduleStatus,
  type Weekday,
} from "@/lib/ipc-schedule";
import { cn } from "@/lib/utils";

/** The days, in the order the week runs. */
const DAYS: { value: Weekday; label: string }[] = [
  { value: "mon", label: "Mon" },
  { value: "tue", label: "Tue" },
  { value: "wed", label: "Wed" },
  { value: "thu", label: "Thu" },
  { value: "fri", label: "Fri" },
  { value: "sat", label: "Sat" },
  { value: "sun", label: "Sun" },
];

/** What the queue does when the window closes. */
const END_ACTIONS: { value: EndAction; label: string }[] = [
  { value: "keepRunning", label: "Keep running" },
  { value: "pauseQueue", label: "Pause the queue" },
  { value: "exit", label: "Close the app" },
  { value: "shutDown", label: "Turn the computer off" },
];

/** The schedule as it stands before anything is read. */
const EMPTY_SCHEDULE: QueueSchedule = {
  enabled: false,
  days: [],
  onceDate: null,
  startMinute: 60,
  stopMinute: 360,
  endAction: "keepRunning",
};

/** The choices beside the schedule, before anything is read. */
const EMPTY_OPTIONS: QueueOptions = {
  startOnStartup: false,
  retries: 8,
  openWhenDone: "",
};

/** The most retries the field offers; the engine takes the same ceiling. */
const MAX_RETRIES = 20;

/** A minute of the day as the time field shows it. */
function asClock(minute: number): string {
  const hours = Math.floor(minute / 60) % 24;
  const minutes = minute % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/** A time field's value as a minute of the day. */
function asMinute(value: string, fallback: number): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) {
    return fallback;
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) {
    return fallback;
  }
  return hours * 60 + minutes;
}

/** Today as a date field shows it, in the reader's own time zone. */
function today(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const CHIP =
  "h-7 w-9 rounded-chrome text-xs transition-colors focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none disabled:cursor-default disabled:opacity-45";

const TIME_FIELD =
  "h-8 rounded-chrome border border-chrome-line bg-chrome-panel px-2 text-xs tabular-nums text-chrome-title-text disabled:cursor-default disabled:opacity-45";

const TEXT_FIELD =
  "h-8 w-full rounded-chrome border border-chrome-line bg-chrome-panel px-2 text-xs text-chrome-title-text transition-colors placeholder:text-chrome-muted focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none disabled:cursor-default disabled:opacity-45";

interface ScheduleFieldsProps {
  /** The rule as the engine last answered, for a window that shows its state. */
  onStatus?: (status: ScheduleStatus) => void;
}

/**
 * When the queue runs, as one set of fields.
 *
 * The engine owns the rule: it is kept in the engine's settings file and read
 * on a clock, so a window that opens at one in the morning starts the queue
 * whether or not anybody is sitting in front of the machine. This form reads
 * that file and writes to it. Settings and the Scheduler window draw the same
 * fields, so the rule cannot be described two ways.
 *
 * The computer is never turned off because a schedule said so and nothing
 * else: powering off is a separate switch, and a download still running when
 * the window closes is refused rather than forced.
 */
export function ScheduleFields({ onStatus }: ScheduleFieldsProps) {
  const [schedule, setSchedule] = useState<QueueSchedule>(EMPTY_SCHEDULE);
  const [options, setOptions] = useState<QueueOptions>(EMPTY_OPTIONS);
  const [powerOff, setPowerOff] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // The window's answer handler is a fresh function on every render; the ref
  // keeps it from re-reading the rule on each one.
  const report = useRef(onStatus);
  report.current = onStatus;

  useEffect(() => {
    if (!isDesktop()) {
      return;
    }
    let active = true;
    void queueSchedule()
      .then((status) => {
        if (!active) {
          return;
        }
        setSchedule(status.schedule);
        setOptions(status.options);
        setPowerOff(status.powerOff);
        report.current?.(status);
      })
      .catch((failure: unknown) => {
        if (active) {
          setProblem(describeError(failure));
        }
      });
    return () => {
      active = false;
    };
  }, []);

  function keep(
    next: QueueSchedule,
    extra: { options?: QueueOptions; powerOff?: boolean } = {},
  ) {
    const nextOptions = extra.options ?? options;
    const nextPowerOff = extra.powerOff ?? powerOff;
    setSchedule(next);
    setOptions(nextOptions);
    setPowerOff(nextPowerOff);
    setProblem(null);
    void setQueueSchedule(next, nextPowerOff, nextOptions)
      .then((status) => {
        setSchedule(status.schedule);
        setOptions(status.options);
        setPowerOff(status.powerOff);
        report.current?.(status);
      })
      .catch((failure: unknown) => {
        setProblem(describeError(failure));
      });
  }

  function toggleDay(day: Weekday) {
    const days = schedule.days.includes(day)
      ? schedule.days.filter((one) => one !== day)
      : [...schedule.days, day];
    keep({ ...schedule, days });
  }

  /** Run every week on the chosen days, or once on one date. */
  function chooseRepeat(once: boolean) {
    if (once === (schedule.onceDate !== null)) {
      return;
    }
    if (once) {
      keep({ ...schedule, onceDate: today() });
      return;
    }
    // Coming back to a weekly rule with no days would never open, so the
    // working week is the days it starts on.
    keep({
      ...schedule,
      onceDate: null,
      days:
        schedule.days.length === 0
          ? ["mon", "tue", "wed", "thu", "fri"]
          : schedule.days,
    });
  }

  // A schedule that is off changes nothing, so its fields stay readable but
  // cannot be edited: switching it on is the one decision to make first.
  const fields = !schedule.enabled;
  const once = schedule.onceDate !== null;

  return (
    <>
      <SettingRow
        settingId="setting-queue-schedule"
        label="Run the queue on a schedule"
      >
        <Switch
          checked={schedule.enabled}
          label="Run the queue on a schedule"
          onChange={(on) =>
            // A schedule with no days can never open, so switching it on
            // starts on the working week instead of doing nothing.
            keep({
              ...schedule,
              enabled: on,
              days:
                on && schedule.days.length === 0 && schedule.onceDate === null
                  ? ["mon", "tue", "wed", "thu", "fri"]
                  : schedule.days,
            })
          }
        />
      </SettingRow>

      <SettingRow label="Repeat">
        <div className="flex gap-1" role="group" aria-label="How often the queue runs">
          <button
            type="button"
            aria-pressed={!once}
            disabled={fields}
            onClick={() => chooseRepeat(false)}
            className={cn(
              "h-7 rounded-chrome px-2.5 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none disabled:cursor-default disabled:opacity-45",
              !once
                ? "bg-chrome-menu-active text-chrome-title-text"
                : "bg-chrome-menu-hover text-chrome-menu-text enabled:hover:bg-chrome-menu-active",
            )}
          >
            Every week
          </button>
          <button
            type="button"
            aria-pressed={once}
            disabled={fields}
            onClick={() => chooseRepeat(true)}
            className={cn(
              "h-7 rounded-chrome px-2.5 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none disabled:cursor-default disabled:opacity-45",
              once
                ? "bg-chrome-menu-active text-chrome-title-text"
                : "bg-chrome-menu-hover text-chrome-menu-text enabled:hover:bg-chrome-menu-active",
            )}
          >
            Once
          </button>
        </div>
      </SettingRow>

      {once ? (
        <SettingRow label="On this day">
          <input
            type="date"
            aria-label="Day the queue runs"
            disabled={fields}
            value={schedule.onceDate ?? today()}
            onChange={(event) =>
              keep({
                ...schedule,
                onceDate: event.target.value || today(),
              })
            }
            className={TIME_FIELD}
          />
        </SettingRow>
      ) : (
        <SettingRow label="Days">
          <div className="flex gap-1" role="group" aria-label="Days the queue runs">
            {DAYS.map((day) => {
              const on = schedule.days.includes(day.value);
              return (
                <button
                  key={day.value}
                  type="button"
                  aria-pressed={on}
                  disabled={fields}
                  onClick={() => toggleDay(day.value)}
                  className={cn(
                    CHIP,
                    on
                      ? "bg-primary text-primary-foreground"
                      : "bg-chrome-menu-hover text-chrome-menu-text enabled:hover:bg-chrome-menu-active",
                  )}
                >
                  {day.label}
                </button>
              );
            })}
          </div>
        </SettingRow>
      )}

      <SettingRow
        settingId="setting-queue-start"
        htmlFor="setting-queue-start"
        label="Start"
      >
        <input
          id="setting-queue-start"
          type="time"
          aria-label="Start time"
          disabled={fields}
          value={asClock(schedule.startMinute)}
          onChange={(event) =>
            keep({
              ...schedule,
              startMinute: asMinute(event.target.value, schedule.startMinute),
            })
          }
          className={TIME_FIELD}
        />
      </SettingRow>

      <SettingRow
        settingId="setting-queue-stop"
        htmlFor="setting-queue-stop"
        label="Stop"
      >
        <input
          id="setting-queue-stop"
          type="time"
          aria-label="Stop time"
          disabled={fields}
          value={asClock(schedule.stopMinute)}
          onChange={(event) =>
            keep({
              ...schedule,
              stopMinute: asMinute(event.target.value, schedule.stopMinute),
            })
          }
          className={TIME_FIELD}
        />
      </SettingRow>

      <SettingRow settingId="setting-queue-end" label="When the window closes">
        <div className="w-44">
          <ListBox
            label="When the window closes"
            options={END_ACTIONS}
            value={schedule.endAction}
            disabled={fields}
            onChange={(value) =>
              keep({ ...schedule, endAction: value as EndAction })
            }
          />
        </div>
      </SettingRow>

      <SettingRow label="Turn the computer off">
        <Switch
          checked={powerOff}
          label="Turn the computer off"
          disabled={fields || schedule.endAction !== "shutDown"}
          onChange={(on) => keep(schedule, { powerOff: on })}
        />
      </SettingRow>

      <SettingRow label="Start the queue when the app opens">
        <Switch
          checked={options.startOnStartup}
          label="Start the queue when the app opens"
          onChange={(on) =>
            keep(schedule, { options: { ...options, startOnStartup: on } })
          }
        />
      </SettingRow>

      <SettingRow
        htmlFor="setting-queue-retries"
        label="Retries for a file that fails"
      >
        <input
          id="setting-queue-retries"
          type="number"
          min={0}
          max={MAX_RETRIES}
          aria-label="Retries for a file that fails"
          value={options.retries}
          onChange={(event) => {
            const value = Number(event.target.value);
            if (!Number.isFinite(value)) {
              return;
            }
            const retries = Math.min(
              MAX_RETRIES,
              Math.max(0, Math.round(value)),
            );
            keep(schedule, { options: { ...options, retries } });
          }}
          className={cn(TIME_FIELD, "w-16 text-right")}
        />
      </SettingRow>

      <SettingRow stacked label="Open this file when the queue is done">
        <input
          type="text"
          aria-label="File to open when the queue is done"
          placeholder="Nothing opens when the queue finishes"
          value={options.openWhenDone}
          onChange={(event) =>
            keep(schedule, {
              options: { ...options, openWhenDone: event.target.value },
            })
          }
          className={TEXT_FIELD}
        />
      </SettingRow>

      {problem ? (
        <p role="alert" className="pt-2 text-xs text-chrome-danger">
          {problem}
        </p>
      ) : null}
    </>
  );
}

/**
 * When the queue runs, on the Downloads page.
 *
 * The fields are the Scheduler window's fields; both draw `ScheduleFields`, so
 * the rule reads the same wherever it is opened.
 */
export function ScheduleSettings() {
  return (
    <Section title="Schedule">
      <ScheduleFields />
    </Section>
  );
}
