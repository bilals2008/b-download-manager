import { useEffect, useState } from "react";

import { isDesktop } from "@/lib/errors";
import { queueSchedule, type ScheduleStatus } from "@/lib/ipc-schedule";

/**
 * The queue's schedule as the engine holds it.
 *
 * The rule is the backend's: it is read on a clock there, whether or not a
 * window is open. The window reads the same answer now and then so the status
 * bar and the queue panel are one sentence about one rule, never a second
 * copy of it. A backend that does not answer leaves the last answer in place.
 */
export function useScheduleStatus(): ScheduleStatus | null {
  const [status, setStatus] = useState<ScheduleStatus | null>(null);

  useEffect(() => {
    if (!isDesktop()) {
      return;
    }
    let active = true;
    const read = () => {
      void queueSchedule()
        .then((next) => {
          if (active) {
            setStatus(next);
          }
        })
        .catch(() => {
          // The current answer stands; the next tick asks again.
        });
    };
    read();
    const timer = window.setInterval(read, 60_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  return status;
}
