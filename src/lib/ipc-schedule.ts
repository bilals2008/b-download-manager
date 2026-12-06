/**
 * When the queue is allowed to run.
 *
 * The engine owns the schedule: it is stored in the engine's settings file
 * and read on a clock, so a window that opens while nobody is looking still
 * starts the queue, and a browser hand-over obeys it with no window open.
 */

import { invoke } from "@/lib/ipc";

/** The days of the week, as the engine names them. */
export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

/** What the queue does when its run ends. */
export type EndAction = "keepRunning" | "pauseQueue" | "exit" | "shutDown";

/** The rule that says when the queue runs. */
export interface QueueSchedule {
  /** Whether the schedule is in force. */
  enabled: boolean;
  /** The days the window opens on. Ignored when `onceDate` is set. */
  days: Weekday[];
  /** The one day the window opens on as `YYYY-MM-DD`, or null for weekly. */
  onceDate: string | null;
  /** The minute after midnight the window opens. */
  startMinute: number;
  /** The minute after midnight the window closes. */
  stopMinute: number;
  /** What happens when the run ends. */
  endAction: EndAction;
}

/** The choices beside the rule: startup, retries and the file to open. */
export interface QueueOptions {
  /** Whether the queue starts itself when the application opens. */
  startOnStartup: boolean;
  /** How many times a failed part is tried again. */
  retries: number;
  /** The file opened when the queue is done, empty for none. */
  openWhenDone: string;
}

/** What the engine knows about the schedule right now. */
export interface ScheduleStatus {
  /** The rule itself, as the engine has it. */
  schedule: QueueSchedule;
  /** The choices that are not part of the rule. */
  options: QueueOptions;
  /** Whether a schedule is in force at all. */
  enabled: boolean;
  /** Whether now is inside a window. */
  open: boolean;
  /** The rule in one sentence. */
  summary: string;
  /** When the next window opens, as a reader reads it. */
  next: string | null;
  /** What happens when the run ends. */
  endAction: EndAction;
  /** Whether the computer may be powered off when the run ends. */
  powerOff: boolean;
}

/** The schedule in force, as the engine has it. */
export function queueSchedule(): Promise<ScheduleStatus> {
  return invoke<ScheduleStatus>("queue_schedule");
}

/** Keep the schedule the reader chose, and the choices beside it. */
export function setQueueSchedule(
  schedule: QueueSchedule,
  powerOff: boolean,
  options: QueueOptions,
): Promise<ScheduleStatus> {
  return invoke<ScheduleStatus>("set_queue_schedule", {
    schedule,
    powerOff,
    options,
  });
}
