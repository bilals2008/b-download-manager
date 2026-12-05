import { CopyGlyph, InfoGlyph } from "@/components/icons/action-icons";
import { WarningMark } from "@/components/icons/desktop-icons";
import { CheckGlyph } from "@/components/icons/ui-icons";
import { formatSize } from "@/lib/downloads";
import type { VerificationReport } from "@/lib/ipc-verify";
import { statusExplanation, statusLabel } from "@/lib/verify";

interface VerifyResultProps {
  report: VerificationReport;
  copied: boolean;
  onCopy: () => void;
}

/**
 * What one check found.
 *
 * The four outcomes are drawn differently on purpose: a green line only ever
 * means the hash was compared and matched. A hash that was only calculated
 * says so, in the same words, every time.
 */
export function VerifyResult({ report, copied, onCopy }: VerifyResultProps) {
  const failed = report.status === "failed";
  const mismatch = report.status === "mismatch";
  const verified = report.status === "verified";

  return (
    <section aria-live="polite" className="flex flex-col gap-2.5">
      <div className="flex items-start gap-2">
        {verified ? (
          <CheckGlyph className="mt-0.5 size-4 shrink-0 text-success" />
        ) : failed || mismatch ? (
          <WarningMark tone="red" className="mt-px size-4 shrink-0" />
        ) : (
          <InfoGlyph className="mt-0.5 size-4 shrink-0 text-chrome-muted" />
        )}
        <div className="min-w-0">
          <p className="text-sm font-medium text-chrome-title-text">
            {statusLabel(report.status)}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-chrome-muted">
            {report.message ?? statusExplanation(report.status)}
          </p>
        </div>
      </div>

      {report.actual ? (
        <div>
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-chrome-micro tracking-wide text-chrome-muted uppercase">
              {report.algorithm} of this file
            </span>
            <button
              type="button"
              onClick={onCopy}
              className="flex items-center gap-1 rounded-sm text-chrome-micro text-chrome-muted transition-colors hover:text-chrome-menu-text focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:outline-none"
            >
              <CopyGlyph className="size-3" />
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <p className="mt-1 font-mono text-xs leading-relaxed break-all text-chrome-menu-text select-text">
            {report.actual}
          </p>
        </div>
      ) : null}

      {mismatch && report.expected ? (
        <div>
          <span className="text-chrome-micro tracking-wide text-chrome-muted uppercase">
            Expected
          </span>
          <p className="mt-1 font-mono text-xs leading-relaxed break-all text-chrome-menu-text select-text">
            {report.expected}
          </p>
        </div>
      ) : null}

      <p className="text-chrome-micro tabular-nums text-chrome-muted">
        {formatSize(report.size)}
        {report.elapsedMs > 0 ? ` · read in ${report.elapsedMs} ms` : ""}
      </p>
    </section>
  );
}
