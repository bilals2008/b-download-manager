import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { Download } from "@/lib/downloads";
import { describeError, isDesktop } from "@/lib/errors";
import { mediaCancel, mediaResume } from "@/lib/media";
import {
  cancelDownload,
  dequeueDownload,
  getQueue,
  onQueueUpdate,
  pauseDownload,
  resumeDownload,
  setMaxSimultaneous,
  setQueuePosition,
  startQueue,
  stopQueue,
  type QueueState,
} from "@/lib/ipc";

/** The queue panel's view of the scheduler and the calls that move it. */
export interface QueueView {
  /** The engine's snapshot, or null before the first answer. */
  state: QueueState | null;
  /** Rows the queue is running right now, in the order the engine lists them. */
  running: Download[];
  /** Rows waiting their turn, in the order the reader chose. */
  waiting: Download[];
  /** How many downloads the queue may run at once. */
  max: number;
  /** Whether Start Queue has been activated. */
  active: boolean;
  /** A command is on its way to the engine. */
  busy: boolean;
  start: () => void;
  stop: () => void;
  setMax: (max: number) => void;
  /** Move a waiting row to a position: 0 is the front of the queue. */
  move: (id: number, position: number) => void;
  /** Take a waiting row out of the queue and leave it paused. */
  remove: (id: number) => void;
  /** Stop waiting: start this row now, outside the queue. */
  startNow: (id: number) => void;
  /** Hold a running row back; it leaves the queue. */
  pause: (id: number) => void;
  /** Stop a running row; its bytes stay for a resume. */
  stopItem: (id: number) => void;
}

/**
 * The download queue, read from the engine and driven through its commands.
 *
 * The order lives in the backend, because Start Queue has to work with no
 * window open and a browser hand-over has to land in it. This hook only asks
 * what it holds and sends the command; it keeps no order of its own, so the
 * panel cannot disagree with what will actually start.
 */
export function useQueue(
  downloads: Download[],
  onError: (message: string) => void,
): QueueView {
  const [state, setState] = useState<QueueState | null>(null);
  const [busy, setBusy] = useState(false);
  // The store's error reporter is a fresh function on every render; keeping it
  // in a ref stops the listeners below from being torn down and rebuilt.
  const report = useRef(onError);
  report.current = onError;

  const read = useCallback(async () => {
    if (!isDesktop()) {
      return;
    }
    try {
      setState(await getQueue());
    } catch (failure) {
      report.current(describeError(failure));
    }
  }, []);

  // The first answer, and every change the scheduler announces.
  useEffect(() => {
    if (!isDesktop()) {
      return;
    }
    let active = true;
    void getQueue()
      .then((next) => {
        if (active) {
          setState(next);
        }
      })
      .catch((failure: unknown) => {
        if (active) {
          report.current(describeError(failure));
        }
      });
    let off: (() => void) | undefined;
    void onQueueUpdate((next) => {
      if (active) {
        setState(next);
      }
    })
      .then((unlisten) => {
        if (active) {
          off = unlisten;
        } else {
          unlisten();
        }
      })
      .catch(() => {
        // The next status change asks the engine again.
      });
    return () => {
      active = false;
      off?.();
    };
  }, []);

  // A row changing state (starting, finishing, failing) is a queue change that
  // the order alone does not show. The signature keeps this to the rows that
  // matter, not every progress report.
  const signature = downloads
    .filter((item) => item.status === "queued" || item.status === "downloading")
    .map((item) => `${item.id}:${item.status}`)
    .join("|");
  useEffect(() => {
    if (!isDesktop()) {
      return;
    }
    void read();
  }, [signature, read]);

  const run = useCallback(async (task: () => Promise<unknown>) => {
    // The browser-only build has no engine; the panel still draws, but a
    // command would only report a refusal that is not the reader's fault.
    if (!isDesktop()) {
      return;
    }
    setBusy(true);
    try {
      await task();
      setState(await getQueue());
    } catch (failure) {
      report.current(describeError(failure));
    } finally {
      setBusy(false);
    }
  }, []);

  const byId = useMemo(
    () => new Map(downloads.map((item) => [item.id, item])),
    [downloads],
  );
  const runningIds = useMemo(
    () => new Set(state?.running ?? []),
    [state?.running],
  );
  const running = useMemo(
    () =>
      (state?.running ?? [])
        .map((id) => byId.get(id))
        .filter((item): item is Download => item !== undefined),
    [state?.running, byId],
  );
  const waiting = useMemo(
    () =>
      (state?.order ?? [])
        .filter((id) => !runningIds.has(id))
        .map((id) => byId.get(id))
        .filter((item): item is Download => item !== undefined),
    [state?.order, runningIds, byId],
  );

  // A video row has its own commands: the engine knows nothing about a media
  // job, and resuming or stopping it through the engine would name a download
  // that does not exist.
  const mediaJobOf = (id: number) => byId.get(id)?.mediaJob;

  return {
    state,
    running,
    waiting,
    max: state?.maxSimultaneous ?? 3,
    active: state?.active === true,
    busy,
    start: () => void run(startQueue),
    stop: () => void run(stopQueue),
    setMax: (max) => void run(() => setMaxSimultaneous(max)),
    move: (id, position) => void run(() => setQueuePosition(id, position)),
    remove: (id) => void run(() => dequeueDownload(id)),
    // A row that starts now is not waiting for its turn any more, so it leaves
    // the order before it is started. A video row starts through its own job,
    // which also takes it out of the order.
    startNow: (id) => {
      const job = mediaJobOf(id);
      if (job !== undefined) {
        void run(() => mediaResume(job));
        return;
      }
      void run(async () => {
        await dequeueDownload(id);
        await resumeDownload(id);
      });
    },
    pause: (id) => {
      const job = mediaJobOf(id);
      void run(() =>
        job !== undefined ? mediaCancel(job) : pauseDownload(id),
      );
    },
    stopItem: (id) => {
      const job = mediaJobOf(id);
      void run(() =>
        job !== undefined ? mediaCancel(job) : cancelDownload(id),
      );
    },
  };
}
