import { useEffect, useRef, useState } from "react";

import type { TorrentJob } from "@/lib/ipc-torrent";

/** One second of transfer speed. */
export interface SpeedSample {
  down: number;
  up: number;
}

/** How many seconds the chart remembers. */
const WINDOW = 40;

/**
 * The last few seconds of a job's speed.
 *
 * The window already asks the engine for the jobs once a second, so this
 * keeps the answer it got rather than polling anything of its own. The
 * history belongs to one job: a different torrent starts from nothing.
 */
export function useTorrentHistory(job: TorrentJob | null): SpeedSample[] {
  const [samples, setSamples] = useState<SpeedSample[]>([]);
  const latest = useRef<TorrentJob | null>(job);
  latest.current = job;
  const id = job?.infoHash ?? null;

  useEffect(() => {
    setSamples([]);
    if (!id) {
      return;
    }
    const take = () => {
      const current = latest.current;
      if (!current || current.infoHash !== id) {
        return;
      }
      setSamples((before) =>
        [...before, { down: current.downSpeed, up: current.upSpeed }].slice(
          -WINDOW,
        ),
      );
    };
    take();
    const timer = window.setInterval(take, 1000);
    return () => window.clearInterval(timer);
  }, [id]);

  return samples;
}
