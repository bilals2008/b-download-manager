import { useEffect } from "react";

import { FolderGlyph } from "@/components/icons/action-icons";
import { WarningMark } from "@/components/icons/desktop-icons";
import { CloseGlyph, SpinnerGlyph } from "@/components/icons/ui-icons";
import { DialogAction } from "@/components/ui/dialog-action";
import { FIELD } from "@/components/ui/field";
import { ListBox } from "@/components/ui/listbox";
import { Progress } from "@/components/ui/progress";
import { Tooltip } from "@/components/ui/tooltip";
import { formatSize } from "@/lib/downloads";
import { closeWindow, showWindowWhenPainted } from "@/lib/window";
import {
  algorithmFromHash,
  progressFraction,
  VERIFY_ALGORITHMS,
  WEAK_ALGORITHMS,
} from "@/lib/verify";

import { useVerification } from "./use-verification";
import { VerifyHistory } from "./verify-history";
import { VerifyResult } from "./verify-result";

/**
 * The File verification window.
 *
 * One file, one algorithm, one expected hash and one result. The file can be
 * dropped anywhere on the window or picked from the disk; a large file shows
 * how far the read has got and can be stopped. Earlier results sit under the
 * current one and can be opened again.
 *
 * The window is square, and the frame rounds it: see `window_style.rs`. A
 * radius here would draw a second curve inside the first.
 */
export function VerifyWindow() {
  const v = useVerification();

  useEffect(() => {
    void showWindowWhenPainted();
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        void closeWindow();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const bytes = v.progress?.bytes ?? 0;
  const total = v.progress?.total ?? v.file?.size ?? 0;
  const fraction = progressFraction(bytes, total);
  const percent = Math.min(100, Math.floor(fraction * 100));
  const weak =
    WEAK_ALGORITHMS.includes(v.algorithm.toUpperCase()) ||
    (v.algorithm === "auto" &&
      WEAK_ALGORITHMS.includes(algorithmFromHash(v.expected) ?? ""));

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-chrome-popup text-chrome-menu-text">
      <div
        data-tauri-drag-region
        className="flex shrink-0 items-center justify-between gap-4 py-2 pr-2 pl-4"
      >
        <span
          data-tauri-drag-region
          className="truncate text-chrome-micro font-medium tracking-wide text-chrome-muted uppercase"
        >
          File verification
        </span>
        <button
          type="button"
          onClick={() => void closeWindow()}
          aria-label="Close"
          className="flex size-7 shrink-0 items-center justify-center rounded-chrome text-chrome-muted transition-colors hover:bg-chrome-menu-hover hover:text-chrome-menu-text focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none"
        >
          <CloseGlyph className="size-3.5" />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto scrollbar-thin px-4 pt-1 pb-4">
        {/* The file, which is also the drop zone. */}
        <div
          className={`flex items-center gap-3 rounded-chrome border px-3 py-2.5 transition-colors ${
            v.dragging
              ? "border-chrome-focus bg-chrome-canvas"
              : "border-chrome-line"
          }`}
        >
          <FolderGlyph className="size-4 shrink-0 text-chrome-muted" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm text-chrome-title-text">
              {v.file ? v.file.name : "Drop a file here"}
            </p>
            <Tooltip
              content={v.file ? v.file.path : "or choose one from this computer"}
              side="bottom"
              className="block min-w-0"
            >
              <p className="truncate font-mono text-chrome-micro text-chrome-muted">
                {v.file
                  ? `${v.file.path} · ${formatSize(v.file.size)}`
                  : "A downloaded file, an installer, an image — anything on this computer."}
              </p>
            </Tooltip>
          </div>
          <DialogAction onClick={v.chooseFile} disabled={v.job !== null}>
            Choose file…
          </DialogAction>
        </div>

        <div className="grid grid-cols-[9.5rem_minmax(0,1fr)] items-start gap-3">
          <div>
            <label className="mb-1.5 block text-xs text-chrome-muted">
              Algorithm
            </label>
            <ListBox
              label="Algorithm"
              value={v.algorithm}
              options={VERIFY_ALGORITHMS}
              onChange={v.setAlgorithm}
              disabled={v.job !== null}
            />
          </div>
          <div>
            <label
              htmlFor="verify-expected"
              className="mb-1.5 block text-xs text-chrome-muted"
            >
              Expected checksum{" "}
              <span className="text-chrome-muted">(optional)</span>
            </label>
            <input
              id="verify-expected"
              autoFocus
              className={`${FIELD} h-9 font-mono`}
              value={v.expected}
              disabled={v.job !== null}
              spellCheck={false}
              autoComplete="off"
              placeholder="Paste the hash the publisher gave"
              aria-invalid={v.problem ? true : undefined}
              aria-describedby="verify-expected-hint"
              onChange={(event) => v.setExpected(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  v.verify();
                }
              }}
            />
            <p
              id="verify-expected-hint"
              className={`mt-1.5 text-chrome-micro ${
                v.problem ? "text-chrome-error" : "text-chrome-muted"
              }`}
            >
              {v.problem ??
                "Spaces, colons and a sha256: prefix are read as they should be. Leave it empty to only calculate the hash."}
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <DialogAction
              tone="primary"
              onClick={v.verify}
              disabled={v.job !== null || !v.file || v.problem !== null}
              icon={
                v.job !== null ? (
                  <SpinnerGlyph className="size-3.5 motion-safe:animate-spin" />
                ) : undefined
              }
            >
              {v.job !== null
                ? "Checking…"
                : v.report
                  ? "Check again"
                  : "Verify"}
            </DialogAction>
            {v.job !== null ? (
              <DialogAction onClick={v.cancel}>Stop</DialogAction>
            ) : null}
            {weak ? (
              <span className="ml-auto text-chrome-micro text-chrome-muted">
                MD5 and SHA-1 catch a broken transfer, not a changed file.
              </span>
            ) : null}
          </div>

          {v.job !== null ? (
            <div className="flex flex-col gap-1">
              <Progress value={percent} className="h-1.5" />
              <p className="text-chrome-micro tabular-nums text-chrome-muted">
                {formatSize(bytes)} of {formatSize(total)} ({percent}%)
              </p>
            </div>
          ) : null}
        </div>

        {v.error ? (
          <p
            role="alert"
            className="flex items-start gap-1.5 text-xs text-chrome-error"
          >
            <WarningMark tone="red" className="mt-px size-3.5 shrink-0" />
            <span className="min-w-0 break-words">{v.error}</span>
          </p>
        ) : null}

        {v.notice ? (
          <p className="text-xs text-chrome-muted" role="status">
            {v.notice}
          </p>
        ) : null}

        {v.report ? (
          <VerifyResult
            report={v.report}
            copied={v.copied}
            onCopy={v.copyHash}
          />
        ) : v.job === null ? (
          <p className="text-xs leading-relaxed text-chrome-muted">
            A hash that is only calculated is never called verified: nothing was
            compared.
          </p>
        ) : null}

        <VerifyHistory
          history={v.history}
          onPick={v.loadReport}
          onClear={v.clearHistory}
        />
      </div>
    </div>
  );
}
