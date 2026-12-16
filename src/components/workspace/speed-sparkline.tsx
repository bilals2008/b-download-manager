import { sparklinePaths, speedStats } from "@/lib/speed-history";
import { cn } from "@/lib/utils";

interface SpeedSparklineProps {
  samples: readonly number[];
  className?: string;
}

/** The recent transfer rate as a thin line with a soft area under it. */
export function SpeedSparkline({ samples, className }: SpeedSparklineProps) {
  const stats = speedStats(samples);
  const { line, area } = sparklinePaths(samples, 120, 28);
  const active = stats.peak > 0;

  return (
    <svg
      viewBox="0 0 120 28"
      preserveAspectRatio="none"
      role="img"
      aria-label={
        active
          ? `Speed over the last minute, peaking at ${stats.peak} bytes per second`
          : "Speed graph, idle"
      }
      className={cn(
        "h-5 w-16 overflow-visible",
        active ? "text-progress-active-via" : "text-chrome-muted",
        className,
      )}
    >
      {line && area ? (
        <>
          <path d={area} fill="currentColor" fillOpacity={0.16} />
          <path
            d={line}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </>
      ) : null}
    </svg>
  );
}
