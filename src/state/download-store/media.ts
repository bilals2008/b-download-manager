import {
  useCallback,
  useEffect,
  useRef,
  type Dispatch,
  type SetStateAction,
} from "react";

import {
  categoryOfFile,
  splitPath,
  type CategoryDefinition,
  type Download,
} from "@/lib/downloads";
import { isDesktop } from "@/lib/errors";
import { listMediaJobs, type MediaJobView } from "@/lib/media";
import { etaSeconds } from "@/lib/speed";
import type { DownloadInfo } from "@/types";

import { MEDIA_ROW_BASE } from "./list";
import type { WorkspaceState } from "./types";

/** Speed and estimate of one row, sampled from the engine counters. */
type SampleFor = (
  info: Pick<DownloadInfo, "id" | "downloaded" | "total" | "status">,
) => { speed: number; eta: number; at: number };

type SetWorkspace = Dispatch<SetStateAction<WorkspaceState>>;

/**
 * Whether the rows a poll built say exactly what the list already says.
 *
 * A media row is the only account of what its video job is doing, so every
 * poll has to be allowed to correct it: a Resume the backend refused, or one
 * still waiting, left the row claiming to download when nothing was moving.
 * The comparison is what keeps that from costing a render every second — an
 * unchanged job leaves the state object alone.
 */
function sameRows(current: Download[], next: Download[]): boolean {
  if (current.length !== next.length) {
    return false;
  }
  return next.every((row, index) => {
    const was = current[index];
    return (
      was.id === row.id &&
      was.status === row.status &&
      was.downloaded === row.downloaded &&
      was.size === row.size &&
      was.speed === row.speed &&
      was.eta === row.eta &&
      was.error === row.error &&
      was.description === row.description &&
      was.fileName === row.fileName &&
      was.dest === row.dest
    );
  });
}

/**
 * The media jobs of the video path, shown as rows above the engine ids.
 *
 * They are a coordinator on top of the engine, so they are read as their own
 * small list and shown in the same table.
 */
export function useMediaRows(
  setState: SetWorkspace,
  sampleFor: SampleFor,
  dismissed: { current: Set<string> },
  categories: { current: readonly CategoryDefinition[] },
) {
  /** When each media row first appeared, so it does not jump in the order. */
  const added = useRef(new Map<number, number>());

  const toMediaDownload = useCallback(
    (job: MediaJobView, previous?: Download): Download => {
      const id = MEDIA_ROW_BASE + job.job;
      const now = Date.now();
      const addedAt = added.current.get(job.job) ?? now;
      added.current.set(job.job, addedAt);
      const sample = sampleFor({
        id,
        downloaded: job.downloaded,
        total: job.total,
        status: job.downloading ? "running" : "paused",
      });
      const { dir, base } = splitPath(job.dest ?? "");
      // A queued entry of a list has no destination yet: the name it was
      // registered under is what the row shows until its page is read.
      const fileName =
        base || job.title || job.plannedName || `Media ${job.job}`;
      const status: Download["status"] = job.done
        ? "completed"
        : job.error
          ? "error"
          : job.downloading
            ? "downloading"
            : job.queued
              ? "queued"
              : job.stage === "Stopped"
                ? "stopped"
                : "paused";
      return {
        id,
        mediaJob: job.job,
        fileName,
        url: job.pageUrl || job.plannedName || job.title,
        // The finished name decides, so a sound saved as MP3 is Music, not
        // Video, and a custom rule claiming the type is respected.
        category: categoryOfFile(fileName, categories.current),
        size: job.total,
        downloaded: job.downloaded,
        status,
        speed: sample.speed,
        eta: etaSeconds(job.total, job.downloaded, sample.speed),
        addedAt,
        lastTryAt: job.downloading ? now : (previous?.lastTryAt ?? now),
        savePath: dir,
        dest: job.dest ?? "",
        referer: null,
        connections: 1,
        error: job.error,
        resumable: false,
        description: job.stage,
        mediaStage: job.stage,
        mediaSegmentsDone: job.segmentsDone,
        mediaSegmentsTotal: job.segmentsTotal,
        mediaProgress: job.fraction,
        mediaCanResume: job.canResume,
      };
    },
    [sampleFor, categories],
  );

  // Media jobs are a coordinator on top of the engine, so they are read as
  // their own small list and shown as rows in the same table.
  useEffect(() => {
    if (!isDesktop()) {
      return;
    }
    let cancelled = false;
    let timer = 0;
    const tick = async () => {
      if (cancelled) {
        return;
      }
      try {
        const jobs = await listMediaJobs();
        if (cancelled) {
          return;
        }
        const shown = jobs.filter((job) => {
          if (dismissed.current.has(job.pageUrl || job.title)) {
            return false;
          }
          // The failure sentence of a row is not a media title. A page whose
          // title is that sentence can otherwise hand the app a job that saves
          // the sentence as a file name.
          const names = `${job.title} ${job.pageUrl} ${job.dest ?? ""}`;
          if (names.includes("open the failure details")) {
            return false;
          }
          return (
            job.downloading ||
            job.done ||
            // A chosen video is a row the moment the list is queued, even
            // though its page has not been read and it has no destination.
            job.queued ||
            job.stage === "Stopped" ||
            // A job that never started has no destination. A page that could
            // not be read is a failure of the quality list, not a download:
            // showing it as a row made the Add URL dialog answer "Already in
            // your list" for a link that was never downloaded.
            Boolean(job.dest)
          );
        });
        setState((current) => {
          const waiting = new Map(shown.map((job) => [job.job, job]));
          const downloads: Download[] = [];
          // The rows already on screen keep their places, so the engine rows
          // and the order the list settled on are untouched by a poll.
          for (const item of current.downloads) {
            if (item.mediaJob === undefined) {
              downloads.push(item);
              continue;
            }
            const job = waiting.get(item.mediaJob);
            if (!job) {
              // The job is gone: so is its row.
              continue;
            }
            waiting.delete(item.mediaJob);
            downloads.push(toMediaDownload(job, item));
          }
          // A job that appeared since the last poll adds its row here.
          for (const job of waiting.values()) {
            downloads.push(toMediaDownload(job));
          }
          if (sameRows(current.downloads, downloads)) {
            return current;
          }
          return {
            ...current,
            downloads,
            selected: current.selected.filter((id) =>
              downloads.some((item) => item.id === id),
            ),
          };
        });
      } catch {
        // The media job list is a convenience; a failed poll tries again.
      }
      if (!cancelled) {
        timer = window.setTimeout(tick, 900);
      }
    };
    void tick();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [setState, toMediaDownload, dismissed]);

  return { mediaAdded: added };
}
