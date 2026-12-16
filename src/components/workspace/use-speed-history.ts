import { useEffect, useRef, useState } from "react";

import { SPEED_HISTORY_POINTS, pushSpeedSample } from "@/lib/speed-history";

/**
 * One speed sample a second, the newest `max` kept. The samples drive the live
 * graph in the status bar, so the rate is read as a shape instead of a flicker.
 */
export function useSpeedHistory(
  bytesPerSecond: number,
  max = SPEED_HISTORY_POINTS,
): number[] {
  const latest = useRef(bytesPerSecond);
  latest.current = bytesPerSecond;
  const [samples, setSamples] = useState<number[]>([]);

  useEffect(() => {
    setSamples((current) => pushSpeedSample(current, latest.current, max));
    const timer = window.setInterval(() => {
      setSamples((current) => pushSpeedSample(current, latest.current, max));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [max]);

  return samples;
}
