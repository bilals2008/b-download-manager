import {
  useCallback,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";

import { canStartVideo } from "@/lib/downloads";
import { cancelDownload, pauseDownload, resumeDownload } from "@/lib/ipc";
import { torrentPause, torrentResume } from "@/lib/ipc-torrent";
import {
  mediaCancel as cancelMedia,
  mediaResume as resumeMedia,
} from "@/lib/media";

import type { WorkspaceState } from "./types";

interface BulkDeps {
  /** The newest state, for the rows the command is about to act on. */
  latest: RefObject<WorkspaceState>;
  setState: Dispatch<SetStateAction<WorkspaceState>>;
  /** Show what a command that failed had to say. */
  run: (task: Promise<unknown>) => void;
}

/**
 * The three commands that act on everything at once.
 *
 * Each one draws its answer first and then tells the clients: the engine for
 * the downloads and the media jobs, the torrent client for the torrents, so a
 * window with all three kinds in it pauses all three.
 */
export function useBulkActions({ latest, setState, run }: BulkDeps) {
  const pauseAll = useCallback(() => {
    // A video row is held by its media job, which has no pause of its own:
    // its Stop keeps the bytes and Resume continues them. Leaving those rows
    // out here is what let a video keep fetching bytes after Pause All said
    // the list was held.
    const items = latest.current.downloads.filter(
      (item) => item.status === "downloading",
    );
    if (items.length === 0) {
      return;
    }
    setState((current) => ({
      ...current,
      downloads: current.downloads.map((item) =>
        item.status === "downloading"
          ? item.mediaJob !== undefined
            ? { ...item, status: "stopped", speed: 0, eta: 0 }
            : { ...item, status: "paused", speed: 0, eta: 0 }
          : item,
      ),
    }));
    run(
      Promise.all(
        items.map((item) =>
          item.torrent
            ? torrentPause(item.torrent)
            : item.mediaJob !== undefined
              ? cancelMedia(item.mediaJob)
              : pauseDownload(item.id),
        ),
      ),
    );
  }, [latest, run, setState]);

  const resumeAll = useCallback(() => {
    // The mirror of Pause All: everything that is holding. A video row has
    // no pause, and a queued one has no bytes to continue — but it is still
    // a row Resume starts, so a whole list queued into the queue was left
    // out of Resume All.
    const items = latest.current.downloads.filter((item) =>
      item.mediaJob !== undefined
        ? canStartVideo(item)
        : item.status === "paused" ||
          item.status === "stopped" ||
          item.status === "error",
    );
    if (items.length === 0) {
      return;
    }
    const starting = new Set(items.map((item) => item.id));
    setState((current) => ({
      ...current,
      downloads: current.downloads.map((item) =>
        starting.has(item.id)
          ? { ...item, status: "downloading", speed: 0, eta: 0, error: null }
          : item,
      ),
    }));
    run(
      Promise.all(
        items.map((item) =>
          item.torrent
            ? torrentResume(item.torrent)
            : item.mediaJob
              ? resumeMedia(item.mediaJob)
              : resumeDownload(item.id),
        ),
      ),
    );
  }, [latest, run, setState]);

  const stopAll = useCallback(() => {
    const items = latest.current.downloads.filter(
      (item) => item.status === "downloading",
    );
    if (items.length === 0) {
      return;
    }
    setState((current) => ({
      ...current,
      downloads: current.downloads.map((item) =>
        item.status === "downloading"
          ? { ...item, status: "stopped", speed: 0, eta: 0 }
          : item,
      ),
    }));
    run(
      Promise.all(
        items.map((item) =>
          item.torrent
            ? torrentPause(item.torrent)
            : item.mediaJob
              ? cancelMedia(item.mediaJob)
              : cancelDownload(item.id),
        ),
      ),
    );
  }, [latest, run, setState]);

  return { pauseAll, resumeAll, stopAll };
}
