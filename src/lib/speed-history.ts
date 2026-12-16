/** How many one-second samples the live speed graph keeps. */
export const SPEED_HISTORY_POINTS = 60;

export interface SpeedStats {
  current: number;
  peak: number;
  average: number;
}

/** Add one sample, keep only the newest `max`, and never store a negative rate. */
export function pushSpeedSample(
  samples: readonly number[],
  bytesPerSecond: number,
  max = SPEED_HISTORY_POINTS,
): number[] {
  const value =
    Number.isFinite(bytesPerSecond) && bytesPerSecond > 0
      ? bytesPerSecond
      : 0;
  const limit = Math.max(1, max);
  return [...samples, value].slice(-limit);
}

/** The current, highest and average rate of the samples. */
export function speedStats(samples: readonly number[]): SpeedStats {
  if (samples.length === 0) {
    return { current: 0, peak: 0, average: 0 };
  }
  let peak = 0;
  let sum = 0;
  for (const sample of samples) {
    const value = Math.max(0, sample);
    sum += value;
    if (value > peak) {
      peak = value;
    }
  }
  return {
    current: Math.max(0, samples[samples.length - 1]),
    peak,
    average: sum / samples.length,
  };
}

export interface SparklinePaths {
  /** The line across the graph, or empty when there is nothing to draw. */
  line: string;
  /** The filled area under the line, closed along the bottom. */
  area: string;
}

/** The SVG paths of a sparkline drawn in a `width` by `height` box. */
export function sparklinePaths(
  samples: readonly number[],
  width = 120,
  height = 28,
): SparklinePaths {
  if (samples.length === 0) {
    return { line: "", area: "" };
  }
  const values = samples.map((sample) =>
    Number.isFinite(sample) ? Math.max(0, sample) : 0,
  );
  const scale = Math.max(...values, 1);
  const pad = 2;
  const usable = Math.max(1, height - pad * 2);
  const step =
    values.length > 1 ? width / (values.length - 1) : width;
  const points = values.map((value, index) => {
    const x = values.length > 1 ? index * step : width;
    const y = height - pad - (value / scale) * usable;
    return `${x.toFixed(2)} ${y.toFixed(2)}`;
  });
  const line = `M${points.join(" L")}`;
  const lastX = points.length > 1 ? (points.length - 1) * step : width;
  const area = `${line} L${lastX.toFixed(2)} ${height} L0 ${height} Z`;
  return { line, area };
}
