import { formatDate, formatSize } from "@/lib/downloads";
import type { VerificationReport } from "@/lib/ipc-verify";
import { statusLabel } from "@/lib/verify";

interface VerifyHistoryProps {
  history: VerificationReport[];
  onPick: (report: VerificationReport) => void;
  onClear: () => void;
}

/** The colour of a status, one place so the list and the result agree. */
export function statusTone(status: string): string {
  if (status === "verified") {
    return "text-success";
  }
  if (status === "failed" || status === "mismatch") {
    return "text-chrome-error";
  }
  return "text-chrome-muted";
}

/**
 * The checks that were run before.
 *
 * Each row is the result itself: picking one shows its hashes above, so the
 * list is a way back to a result rather than a log to read.
 */
export function VerifyHistory({ history, onPick, onClear }: VerifyHistoryProps) {
  return (
    <section className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-chrome-micro tracking-wide text-chrome-muted uppercase">
          Earlier checks
        </h2>
        {history.length > 0 ? (
          <button
            type="button"
            onClick={onClear}
            className="rounded-sm text-chrome-micro text-chrome-muted underline transition-colors hover:text-chrome-menu-text focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:outline-none"
          >
            Clear
          </button>
        ) : null}
      </div>

      {history.length === 0 ? (
        <p className="py-1 text-xs text-chrome-muted">
          Nothing has been checked yet.
        </p>
      ) : (
        <ul className="flex flex-col">
          {history.map((entry) => (
            <li key={`${entry.path}|${entry.algorithm}`}>
              <button
                type="button"
                onClick={() => onPick(entry)}
                className="flex w-full items-baseline gap-2 rounded-chrome px-1.5 py-1.5 text-left transition-colors hover:bg-chrome-menu-hover focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none"
              >
                <span
                  className={`w-16 shrink-0 text-chrome-micro ${statusTone(entry.status)}`}
                >
                  {statusLabel(entry.status)}
                </span>
                <span className="min-w-0 flex-1 truncate text-xs text-chrome-menu-text">
                  {entry.fileName}
                </span>
                <span className="shrink-0 text-chrome-micro text-chrome-muted">
                  {entry.algorithm}
                </span>
                <span className="w-24 shrink-0 text-right text-chrome-micro tabular-nums text-chrome-muted">
                  {formatDate(entry.checkedAt)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {history.length > 0 ? (
        <p className="text-chrome-micro text-chrome-muted">
          {formatSize(history.reduce((sum, entry) => sum + entry.size, 0))} read in
          all.
        </p>
      ) : null}
    </section>
  );
}
