import { useId } from "react";

import { formatSpeed } from "@/lib/downloads";
import { cn } from "@/lib/utils";

import type { SpeedSample } from "./torrent-activity";

interface TorrentActivityChartProps {
  /** The last seconds of the job's speed, oldest first. */
  samples: readonly SpeedSample[];
  /** The size the chart is drawn at. */
  className?: string;
}

/** The drawing box. The picture is stretched into whatever frame it is given. */
const W = 120;
const H = 32;
const PAD = 1.5;

/**
 * A short history of the transfer, as one line and its area.
 *
 * The download is the accent, the upload a quiet second line: the shape of
 * the transfer answers "is it moving" faster than any number can. A flat line
 * at zero is still drawn, so a stalled job looks stalled instead of empty.
 */
export function TorrentActivityChart({
  samples,
  className,
}: TorrentActivityChartProps) {
  const fillId = useId();

  if (samples.length < 2) {
    return (
      <div
        className={cn("rounded-sm bg-chrome-menu-active/40", className)}
        aria-hidden="true"
      />
    );
  }

  const peak = Math.max(
    1,
    ...samples.map((sample) => Math.max(sample.down, sample.up)),
  );
  const x = (index: number) => (index / (samples.length - 1)) * W;
  const y = (value: number) => H - (value / peak) * (H - PAD * 2) - PAD;

  const line = (key: keyof SpeedSample) =>
    samples
      .map(
        (sample, index) =>
          `${index === 0 ? "M" : "L"}${x(index).toFixed(1)} ${y(sample[key]).toFixed(1)}`,
      )
      .join(" ");

  const down = line("down");

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={`Speed over the last ${samples.length} seconds, peak ${formatSpeed(peak)}`}
      className={cn("overflow-visible", className)}
    >
      <defs>
        <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--chrome-focus)" stopOpacity="0.3" />
          <stop offset="1" stopColor="var(--chrome-focus)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${down} L${W} ${H} L0 ${H} Z`} fill={`url(#${fillId})`} />
      <path
        d={line("up")}
        fill="none"
        stroke="var(--chrome-muted)"
        strokeWidth="1"
        strokeOpacity="0.6"
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={down}
        fill="none"
        stroke="var(--chrome-focus)"
        strokeWidth="1.5"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
