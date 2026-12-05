import { useEffect, useState } from "react";

import { CheckGlyph } from "@/components/icons/ui-icons";
import { copyText } from "@/lib/clipboard";
import { isDesktop } from "@/lib/errors";
import {
  onVerificationDone,
  onVerificationProgress,
  type VerificationReport,
} from "@/lib/ipc-verify";
import { statusLabel } from "@/lib/verify";

/** What the check of this download is doing, as the small window shows it. */
type CheckState =
  | { kind: "idle" }
  | { kind: "running"; percent: number }
  | { kind: "done"; report: VerificationReport };

/**
 * The checksum of a file that just finished.
 *
 * The engine reads the file in the background when the reader asked for an
 * automatic check, so the completion window shows how far that has got and
 * what it found. A calculated hash is shown as a hash, never as a pass.
 */
export function VerifyBlock({ id }: { id: number }) {
  const [state, setState] = useState<CheckState>({ kind: "idle" });
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isDesktop()) {
      return;
    }
    let active = true;
    const stops: Array<() => void> = [];
    const keep = (listen: () => Promise<() => void>) =>
      listen()
        .then((stop) => {
          if (active) {
            stops.push(stop);
          } else {
            stop();
          }
        })
        .catch(() => {
          // No desktop runtime, no line.
        });

    void keep(() =>
      onVerificationProgress((event) => {
        if (!active || event.downloadId !== id) {
          return;
        }
        setState((current) =>
          current.kind === "done"
            ? current
            : {
                kind: "running",
                percent:
                  event.total > 0
                    ? Math.min(100, Math.floor((event.bytes / event.total) * 100))
                    : 0,
              },
        );
      }),
    );
    void keep(() =>
      onVerificationDone((event) => {
        if (active && event.report.downloadId === id) {
          setState({ kind: "done", report: event.report });
        }
      }),
    );
    return () => {
      active = false;
      for (const stop of stops) {
        stop();
      }
    };
    // The listeners only care about the download they belong to.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (state.kind === "idle") {
    return null;
  }

  if (state.kind === "running") {
    return (
      <p className="pt-1 text-chrome-micro tabular-nums text-chrome-muted" role="status">
        Checking the checksum… {state.percent}%
      </p>
    );
  }

  const { report } = state;
  if (report.status === "verified") {
    return (
      <p className="flex items-start gap-1.5 pt-1 text-chrome-micro text-chrome-muted" role="status">
        <CheckGlyph className="mt-px size-3.5 shrink-0 text-success" />
        <span>Checksum verified ({report.algorithm}).</span>
      </p>
    );
  }
  if (report.status === "mismatch") {
    return (
      <p className="pt-1 text-chrome-micro text-chrome-error" role="alert">
        The checksum does not match the expected one.
      </p>
    );
  }
  if (report.status === "failed") {
    return (
      <p className="pt-1 text-chrome-micro text-chrome-error" role="alert">
        The checksum could not be checked{report.message ? `: ${report.message}` : "."}
      </p>
    );
  }

  // Calculated: a hash, and no more than that.
  return (
    <div className="flex items-baseline gap-2 pt-1 text-chrome-micro text-chrome-muted">
      <span className="shrink-0">
        {statusLabel(report.status)} {report.algorithm}
      </span>
      <span className="min-w-0 flex-1 truncate font-mono">{report.actual}</span>
      <button
        type="button"
        onClick={() => {
          if (!report.actual) {
            return;
          }
          void copyText(report.actual).then((done) => {
            if (done) {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1800);
            }
          });
        }}
        className="shrink-0 rounded-sm text-chrome-micro text-chrome-muted underline transition-colors hover:text-chrome-menu-text focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:outline-none"
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
