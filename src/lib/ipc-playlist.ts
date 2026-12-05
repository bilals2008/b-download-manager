import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

/** One video a playlist page lists. */
export interface PlaylistEntry {
  index: number;
  /** The video's own page: each one becomes its own download. */
  url: string;
  title: string;
  duration: number | null;
  /** A private or deleted video cannot be chosen. */
  unavailable: boolean;
}

/** The list the helper found. */
export interface PlaylistList {
  title: string;
  entries: PlaylistEntry[];
  total: number | null;
  truncated: boolean;
}

/** How many videos were accepted for queueing. */
export interface PlaylistReport {
  queued: number;
}

/** Read a playlist without downloading any of it. */
export function playlistList(url: string): Promise<PlaylistList> {
  return invoke<PlaylistList>("playlist_list", { url });
}

/** What the dialog is told while a list is still being read. */
export interface PlaylistProgress {
  /** The address the list was asked for, so two lists do not mix. */
  url: string;
  title: string;
  entries: PlaylistEntry[];
  total: number | null;
  truncated: boolean;
  /** The helper has printed its last entry, or stopped answering. */
  done: boolean;
}

/**
 * Follow a list as the helper prints it, entry by entry.
 *
 * A channel of a thousand videos prints its first entries after the first
 * page, so the list is drawn as it grows instead of showing an empty panel
 * until the last video has been read.
 */
export function onPlaylistProgress(
  handler: (progress: PlaylistProgress) => void,
): Promise<UnlistenFn> {
  return listen<PlaylistProgress>("playlist://progress", (event) =>
    handler(event.payload),
  );
}

/** One chosen video: its page, and the title its row shows at once. */
export interface ChosenVideo {
  url: string;
  title: string;
}

/** Queue the chosen videos, each at the quality at or below `maxHeight`. */
export function playlistQueue(
  videos: ChosenVideo[],
  folder: string,
  maxHeight: number | null,
  start: boolean,
): Promise<PlaylistReport> {
  return invoke<PlaylistReport>("playlist_queue", {
    videos,
    folder,
    maxHeight,
    start,
  });
}
