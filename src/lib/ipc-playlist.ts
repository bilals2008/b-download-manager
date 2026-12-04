import { invoke } from "@tauri-apps/api/core";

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
): Promise<PlaylistReport> {
  return invoke<PlaylistReport>("playlist_queue", {
    videos,
    folder,
    maxHeight,
  });
}
