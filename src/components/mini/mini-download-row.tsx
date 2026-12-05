import { PauseGlyph, PlayGlyph } from "@/components/icons/action-icons";
import { ProgressMeter } from "@/components/windows/progress/progress-meter";
import { Tooltip } from "@/components/ui/tooltip";
import { formatSize, formatSpeed } from "@/lib/downloads";
import { miniName, miniPercent, miniPercentText, miniStatusText } from "@/lib/mini";
import { cn } from "@/lib/utils";
import type { DownloadInfo } from "@/types";

interface MiniDownloadRowProps {
  info: DownloadInfo;
  /** Smoothed bytes per second, from the panel's own samples. */
  speed: number;
  /** A pause or resume is in flight for this row. */
  busy: boolean;
  /** Every control waits while one of them is working. */
  disabled: boolean;
  onPause: () => void;
  onResume: () => void;
}

/**
 * One transfer in the panel: the file, its meter, and the one control worth
 * carrying at this size. The whole row reads top to bottom, so a narrow window
 * turns the figures into a second line instead of cutting them off.
 */
export function MiniDownloadRow({
  info,
  speed,
  busy,
  disabled,
  onPause,
  onResume,
}: MiniDownloadRowProps) {
  const name = miniName(info);
  const percent = miniPercent(info);
  const running = info.status === "running";
  const paused = info.status === "paused";
  const size = info.total > 0 ? formatSize(info.total) : "unknown size";
  const rate = formatSpeed(speed);
  const detail = running
    ? `${miniStatusText(info.status, speed)}${rate ? ` · ${rate}` : ""}`
    : `${miniStatusText(info.status, speed)} · ${formatSize(info.downloaded)} of ${size}`;

  return (
    <li
      className={cn(
        "group flex flex-col gap-1.5 rounded-chrome px-2 py-2 transition-colors",
        "hover:bg-chrome-menu-hover",
      )}
    >
      <div className="flex items-start gap-1.5">
        <Tooltip content={name} side="bottom">
          <p className="min-w-0 flex-1 truncate pt-0.5 text-xs text-chrome-title-text">
            {name}
          </p>
        </Tooltip>
        {!paused && !running ? null : (
          <Tooltip content={running ? "Pause" : "Resume"} side="bottom">
            <button
              type="button"
              aria-label={running ? `Pause ${name}` : `Resume ${name}`}
              disabled={disabled}
              onClick={running ? onPause : onResume}
              className={cn(
                "flex size-6 shrink-0 items-center justify-center rounded-chrome",
                "text-chrome-muted transition-colors",
                "hover:bg-chrome-menu-active hover:text-chrome-title-text",
                "focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:outline-none focus-visible:ring-inset",
                "disabled:pointer-events-none disabled:opacity-40",
                busy && "motion-safe:animate-pulse",
              )}
            >
              {running ? (
                <PauseGlyph className="size-3" />
              ) : (
                <PlayGlyph className="size-3" />
              )}
            </button>
          </Tooltip>
        )}
      </div>

      <ProgressMeter
        value={percent ?? 0}
        unknown={percent === null}
        status={info.status}
        segments={info.segments}
        total={info.total}
      />

      <div className="flex items-baseline justify-between gap-2 text-[11px] tabular-nums text-chrome-muted">
        <span className="min-w-0 truncate">{detail}</span>
        <span className="shrink-0">
          {percent === null ? "" : miniPercentText(info)}
        </span>
      </div>
    </li>
  );
}
