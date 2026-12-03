/**
 * The calls and events of the File verification window.
 *
 * A check runs in the backend on a thread of its own. The command that starts
 * it answers with a job number at once; what the check finds arrives later as
 * `verify://done`, which every window of the application hears.
 */

import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";

import { invoke } from "@/lib/ipc";

/** The four outcomes, as the backend names them. */
export type VerificationStatus = "verified" | "mismatch" | "calculated" | "failed";

/** What one check found. */
export interface VerificationReport {
  /** The algorithm that was used, printed for the reader. */
  algorithm: string;
  status: VerificationStatus;
  /** The expected hash, normalised, when one was given. */
  expected: string | null;
  /** The hash the file has. Null when the check failed. */
  actual: string | null;
  path: string;
  fileName: string;
  size: number;
  checkedAt: number;
  elapsedMs: number;
  downloadId: number | null;
  /** Why the check failed, when it did. */
  message: string | null;
}

/** How far a running check has got. */
export interface VerificationProgress {
  job: number;
  bytes: number;
  total: number;
  /** The download the file belongs to, when it is one from the list. */
  downloadId: number | null;
}

/** A finished check, with the number of the job that found it. */
export interface VerificationFinished {
  job: number;
  report: VerificationReport;
}

/** A check that was stopped before it reached the end of the file. */
export interface VerificationStopped {
  job: number;
}

/** What the window was opened on, when a download sent it here. */
export interface VerificationPrefill {
  path: string | null;
  expected: string | null;
  algorithm: string | null;
  downloadId: number | null;
}

/** The name and the size of a chosen file. */
export interface VerificationFile {
  path: string;
  name: string;
  size: number;
}

/**
 * Open the verification window, pointed at a file when one is given.
 *
 * A download's row or properties window hands in its path and its id, so the
 * window opens on the file the reader meant instead of an empty drop zone.
 */
export function verifyOpenWindow(
  input: Partial<VerificationPrefill> = {},
): Promise<void> {
  return invoke<void>("verify_open_window", {
    path: input.path ?? null,
    expected: input.expected ?? null,
    algorithm: input.algorithm ?? null,
    downloadId: input.downloadId ?? null,
  });
}

/** What the window was opened on, taken once. */
export function verifyTakePrefill(): Promise<VerificationPrefill | null> {
  return invoke<VerificationPrefill | null>("verify_take_prefill");
}

/** The name and the size of a file, before anything is read. */
export function verifyInspect(path: string): Promise<VerificationFile> {
  return invoke<VerificationFile>("verify_inspect", { path });
}

/**
 * Start a check. Resolves with the job number, which Stop is sent with.
 *
 * An empty expected hash is a calculation; a saved one on the download is
 * used when the field is empty.
 */
export function verifyFile(input: {
  path: string;
  algorithm?: string;
  expected?: string | null;
  downloadId?: number | null;
}): Promise<number> {
  return invoke<number>("verify_file", {
    path: input.path,
    algorithm: input.algorithm ?? null,
    expected: input.expected?.trim() || null,
    downloadId: input.downloadId ?? null,
  });
}

/** Stop a running check. */
export function verifyCancel(job: number): Promise<boolean> {
  return invoke<boolean>("verify_cancel", { job });
}

/** The results of earlier checks, newest first. */
export function verifyHistory(): Promise<VerificationReport[]> {
  return invoke<VerificationReport[]>("verify_history");
}

/** Forget every earlier result. */
export function verifyClearHistory(): Promise<void> {
  return invoke<void>("verify_clear_history");
}

/** The newest result for one file, when it was checked before. */
export function verifyLatest(path: string): Promise<VerificationReport | null> {
  return invoke<VerificationReport | null>("verify_latest", { path });
}

/** Record the hash a download is expected to have. Empty forgets it. */
export function setExpectedChecksum(
  id: number,
  checksum: string | null,
): Promise<string | null> {
  return invoke<string | null>("set_expected_checksum", {
    id,
    checksum: checksum?.trim() || null,
  });
}

/** Ask the operating system for a file to check. */
export function chooseVerificationFile(): Promise<string | null> {
  return open({
    title: "Choose a file to verify",
    multiple: false,
    directory: false,
  }).then((picked) => (typeof picked === "string" ? picked : null));
}

/** A file another window sent to the one that is already open. */
export function onVerificationPrefill(
  handler: (event: VerificationPrefill) => void,
): Promise<UnlistenFn> {
  return listen<VerificationPrefill>("verify://prefill", (event) =>
    handler(event.payload),
  );
}

/** How far a running check has got. */
export function onVerificationProgress(
  handler: (event: VerificationProgress) => void,
): Promise<UnlistenFn> {
  return listen<VerificationProgress>("verify://progress", (event) =>
    handler(event.payload),
  );
}

/** What a finished check found. */
export function onVerificationDone(
  handler: (event: VerificationFinished) => void,
): Promise<UnlistenFn> {
  return listen<VerificationFinished>("verify://done", (event) =>
    handler(event.payload),
  );
}

/** A check that was stopped. */
export function onVerificationStopped(
  handler: (event: VerificationStopped) => void,
): Promise<UnlistenFn> {
  return listen<VerificationStopped>("verify://stopped", (event) =>
    handler(event.payload),
  );
}
