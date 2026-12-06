import { useCallback, useEffect, useRef, useState } from "react";

import { getCurrentWebview } from "@tauri-apps/api/webview";

import { copyText } from "@/lib/clipboard";
import { describeError, isDesktop } from "@/lib/errors";
import {
  chooseVerificationFile,
  onVerificationDone,
  onVerificationPrefill,
  onVerificationProgress,
  onVerificationStopped,
  verifyCancel,
  verifyClearHistory,
  verifyFile,
  verifyHistory,
  verifyInspect,
  verifyLatest,
  verifyTakePrefill,
  type VerificationFile,
  type VerificationPrefill,
  type VerificationProgress,
  type VerificationReport,
} from "@/lib/ipc-verify";
import { hashProblem } from "@/lib/verify";

/** Everything the verification window draws, and the calls it can make. */
export interface VerificationView {
  file: VerificationFile | null;
  expected: string;
  algorithm: string;
  /** The job that is running, or null when nothing is being read. */
  job: number | null;
  progress: VerificationProgress | null;
  report: VerificationReport | null;
  /** A failure of the command or of the file, as a sentence. */
  error: string | null;
  /** Something that happened but is not a failure, such as a stop. */
  notice: string | null;
  /** What is wrong with the expected hash as it is typed. */
  problem: string | null;
  history: VerificationReport[];
  dragging: boolean;
  copied: boolean;
  setExpected: (value: string) => void;
  setAlgorithm: (value: string) => void;
  chooseFile: () => void;
  openFile: (path: string) => void;
  verify: () => void;
  cancel: () => void;
  copyHash: () => void;
  clearHistory: () => void;
  loadReport: (report: VerificationReport) => void;
}

/**
 * The state of the verification window.
 *
 * The result, the progress and the history are kept here rather than in the
 * page, so the same hook can put a result behind a row of the history and the
 * bar behind the run without either knowing the other exists.
 */
export function useVerification(): VerificationView {
  const [file, setFile] = useState<VerificationFile | null>(null);
  const [expected, setExpected] = useState("");
  const [algorithm, setAlgorithm] = useState("auto");
  const [job, setJob] = useState<number | null>(null);
  const [progress, setProgress] = useState<VerificationProgress | null>(null);
  const [report, setReport] = useState<VerificationReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [history, setHistory] = useState<VerificationReport[]>([]);
  const [dragging, setDragging] = useState(false);
  const [copied, setCopied] = useState(false);

  // A running job and the file it belongs to live in refs as well as in state:
  // the event listeners are subscribed once and must read the current ones.
  const jobRef = useRef<number | null>(null);
  const pathRef = useRef<string | null>(null);
  const downloadRef = useRef<number | null>(null);
  const openFileRef = useRef<(path: string) => void>(() => undefined);

  const remember = useCallback((found: VerificationReport) => {
    setHistory((current) => [
      found,
      ...current.filter(
        (entry) => !(entry.path === found.path && entry.algorithm === found.algorithm),
      ),
    ]);
  }, []);

  const openFile = useCallback(async (path: string) => {
    setError(null);
    setNotice(null);
    try {
      const chosen = await verifyInspect(path);
      pathRef.current = chosen.path;
      setFile(chosen);
      setReport(null);
      setCopied(false);
      // A file that was checked before shows what it was, so a reader who
      // drags the same file in again does not start a second read to learn it.
      setReport(await verifyLatest(chosen.path).catch(() => null));
    } catch (failure) {
      setError(describeError(failure));
    }
  }, []);
  openFileRef.current = (path: string) => void openFile(path);

  /** Point the window at the file another window sent it to. */
  const applyPrefill = useCallback(
    (prefill: VerificationPrefill | null) => {
      if (!prefill) {
        return;
      }
      downloadRef.current = prefill.downloadId;
      if (prefill.expected) {
        setExpected(prefill.expected);
      }
      if (prefill.algorithm) {
        setAlgorithm(prefill.algorithm);
      }
      if (prefill.path) {
        void openFile(prefill.path);
      }
    },
    [openFile],
  );

  // The results of earlier runs, and the events of this one, for as long as
  // the window is open.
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
          // No desktop runtime, no events.
        });

    void verifyHistory()
      .then((list) => {
        if (active) {
          setHistory(list);
        }
      })
      .catch(() => undefined);

    void keep(() =>
      onVerificationProgress((event) => {
        if (event.job === jobRef.current) {
          setProgress(event);
        }
      }),
    );
    void keep(() =>
      onVerificationDone((event) => {
        if (!active) {
          return;
        }
        remember(event.report);
        // A check another window started for another file still belongs in
        // the history; it does not replace the result this window is showing.
        if (event.report.path !== pathRef.current) {
          return;
        }
        jobRef.current = null;
        setJob(null);
        setProgress(null);
        setReport(event.report);
        setError(null);
        setNotice(null);
      }),
    );
    void keep(() =>
      onVerificationPrefill((prefill) => {
        if (active) {
          applyPrefill(prefill);
        }
      }),
    );
    void keep(() =>
      onVerificationStopped((event) => {
        if (event.job !== jobRef.current) {
          return;
        }
        jobRef.current = null;
        setJob(null);
        setProgress(null);
        setNotice("The check was stopped before the file was read through.");
      }),
    );

    // The window opens on a file when a download sent it here. The hand-off is
    // taken once, so it is applied even when this effect ran a moment ago and
    // was torn down again: React's development double-mount would otherwise
    // spend it and open on nothing.
    void verifyTakePrefill()
      .then((prefill) => applyPrefill(prefill))
      .catch(() => undefined);

    return () => {
      active = false;
      for (const stop of stops) {
        stop();
      }
    };
  }, [applyPrefill, openFile, remember]);

  // A file dropped anywhere on the window is the file to check. The event
  // carries full paths, which the page's own drag events cannot.
  useEffect(() => {
    if (!isDesktop()) {
      return;
    }
    let disposed = false;
    let stop: (() => void) | undefined;
    void getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type === "enter" || event.payload.type === "over") {
          setDragging(true);
        } else if (event.payload.type === "leave") {
          setDragging(false);
        } else if (event.payload.type === "drop") {
          setDragging(false);
          const path = event.payload.paths[0];
          if (path) {
            openFileRef.current(path);
          }
        }
      })
      .then((unlisten) => {
        if (disposed) {
          unlisten();
        } else {
          stop = unlisten;
        }
      })
      .catch(() => {
        // The drop zone is a convenience; the picker still works.
      });
    return () => {
      disposed = true;
      stop?.();
    };
  }, []);

  const chooseFile = useCallback(() => {
    void chooseVerificationFile()
      .then((picked) => {
        if (picked) {
          void openFile(picked);
        }
      })
      .catch((failure) => setError(describeError(failure)));
  }, [openFile]);

  const verify = useCallback(() => {
    const chosen = file;
    if (jobRef.current !== null) {
      return;
    }
    if (!chosen) {
      setError("Choose a file to check.");
      return;
    }
    if (hashProblem(expected, algorithm)) {
      return;
    }
    setError(null);
    setNotice(null);
    setReport(null);
    setCopied(false);
    void verifyFile({
      path: chosen.path,
      algorithm,
      expected,
      downloadId: downloadRef.current,
    })
      .then((number) => {
        jobRef.current = number;
        pathRef.current = chosen.path;
        setJob(number);
        setProgress({
          job: number,
          bytes: 0,
          total: chosen.size,
          downloadId: downloadRef.current,
        });
      })
      .catch((failure) => {
        jobRef.current = null;
        setJob(null);
        setProgress(null);
        setError(describeError(failure));
      });
  }, [algorithm, expected, file]);

  const cancel = useCallback(() => {
    const running = jobRef.current;
    if (running === null) {
      return;
    }
    // The stop is theirs either way: a job that had just finished has already
    // reported its result, and the boolean says which happened.
    void verifyCancel(running).catch(() => undefined);
  }, []);

  const copyHash = useCallback(() => {
    if (!report?.actual) {
      return;
    }
    void copyText(report.actual).then((done) => {
      if (!done) {
        setError("The hash could not be copied to the clipboard.");
        return;
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    });
  }, [report]);

  const clearHistory = useCallback(() => {
    void verifyClearHistory()
      .then(() => setHistory([]))
      .catch((failure) => setError(describeError(failure)));
  }, []);

  const loadReport = useCallback((found: VerificationReport) => {
    setReport(found);
    setError(null);
    setNotice(null);
    setCopied(false);
  }, []);

  return {
    file,
    expected,
    algorithm,
    job,
    progress,
    report,
    error,
    notice,
    problem: hashProblem(expected, algorithm),
    history,
    dragging,
    copied,
    setExpected,
    setAlgorithm,
    chooseFile,
    openFile,
    verify,
    cancel,
    copyHash,
    clearHistory,
    loadReport,
  };
}
