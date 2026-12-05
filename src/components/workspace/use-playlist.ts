import { useEffect, useState } from "react";

import { describeError, isDesktop } from "@/lib/errors";
import { joinOnce, safeFileName } from "@/lib/downloads";
import { loadSettings } from "@/lib/settings";
import {
  onPlaylistProgress,
  playlistList,
  playlistQueue,
  type PlaylistEntry,
  type PlaylistList,
} from "@/lib/ipc-playlist";

interface PlaylistOptions {
  open: boolean;
  /** The address as the reader typed it. */
  address: string;
  /** Whether the address names a list rather than one video. */
  isList: boolean;
  running: { current: boolean };
  setBusy: (busy: boolean) => void;
  setError: (message: string | null) => void;
  onStarted: () => void;
}

/** Where the chosen videos of a list go: a folder named from the list itself. */
export function playlistTarget(
  folder: string,
  title: string,
  intoOwnFolder: boolean,
): string {
  const base = folder.trim();
  const name = safeFileName(title.trim() || "Playlist");
  return intoOwnFolder && name ? joinOnce(base, name) : base;
}

/** Is this address a video list rather than a single video? */
export function isPlaylistUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    const host = parsed.hostname.toLowerCase();
    if (!host.endsWith("youtube.com") && host !== "youtu.be") {
      return false;
    }
    if (parsed.pathname.toLowerCase() === "/playlist") {
      return parsed.searchParams.has("list");
    }
    return (
      (parsed.pathname.includes("/channel/") ||
        parsed.pathname.includes("/c/") ||
        parsed.pathname.includes("/@")) &&
      parsed.searchParams.has("list")
    );
  } catch {
    return false;
  }
}

/** The flat list a pasted playlist URL names, and its chosen entries. */
export function usePlaylist({
  open,
  address,
  isList,
  running,
  setBusy,
  setError,
  onStarted,
}: PlaylistOptions) {
  const [list, setList] = useState<PlaylistList | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [failure, setFailure] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  // How many times the reader asked for the list again after it failed.
  const [attempt, setAttempt] = useState(0);

  // A new address is a new list: the last one's ticks are not it. Closing
  // and reopening the dialog on the same address keeps the list, so it is not
  // read again from its first video.
  useEffect(() => {
    setList(null);
    setChosen([]);
    setFailure(null);
    setWorking(false);
    setAttempt(0);
  }, [address]);

  useEffect(() => {
    if (!open || !isList || !isDesktop() || !address) {
      return;
    }
    const asked = address.trim();
    let active = true;
    let stop: (() => void) | undefined;
    // The address is still being typed: wait for it to settle before starting
    // the helper, the same pause the page inspection uses.
    const timer = setTimeout(() => {
      setWorking(true);
      setFailure(null);
      // Entries arrive one at a time, so the first videos of a channel are
      // readable long before the last one: the list fills as it is printed.
      void onPlaylistProgress((progress) => {
        if (!active || progress.url !== asked) {
          return;
        }
        setList({
          title: progress.title,
          entries: progress.entries,
          total: progress.total,
          truncated: progress.truncated,
        });
      })
        .then((unlisten) => {
          if (active) {
            stop = unlisten;
          } else {
            unlisten();
          }
        })
        .catch(() => {
          // A list without its live updates is still read to the end.
        });
      playlistList(asked)
        .then((answer) => {
          if (active) {
            setList(answer);
            setFailure(null);
          }
        })
        .catch((error: unknown) => {
          if (active) {
            setFailure(describeError(error));
          }
        })
        .finally(() => {
          if (active) {
            setWorking(false);
          }
        });
    }, 450);
    return () => {
      active = false;
      clearTimeout(timer);
      stop?.();
    };
  }, [open, isList, address, attempt]);

  function toggle(url: string) {
    setChosen((current) =>
      current.includes(url)
        ? current.filter((entry) => entry !== url)
        : [...current, url],
    );
  }

  function selectAll() {
    setChosen(
      (list?.entries ?? [])
        .filter((entry) => !entry.unavailable)
        .map((entry) => entry.url),
    );
  }

  function selectNone() {
    setChosen([]);
  }

  /** Read the list again after it failed, rather than reopening the dialog. */
  function retry() {
    if (working) {
      return;
    }
    setList(null);
    setChosen([]);
    setFailure(null);
    setAttempt((current) => current + 1);
  }

  async function download(
    folder: string,
    maxHeight: number | null,
    start: boolean,
  ) {
    if (!list || running.current || chosen.length === 0) {
      return;
    }
    if (!folder.trim()) {
      setError("Choose a folder to save the videos in.");
      return;
    }
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      const settings = loadSettings();
      const target = playlistTarget(folder, list.title, settings.multiItemFolder);
      // The title goes with the page: the row has a name before the video's
      // own page is read, so the whole selection is visible at once.
      const videos = chosen.map((url) => ({
        url,
        title: list.entries.find((entry) => entry.url === url)?.title ?? "",
      }));
      const answer = await playlistQueue(videos, target, maxHeight, start);
      if (answer.queued === 0) {
        setError("No video was chosen.");
        return;
      }
      onStarted();
    } catch (error) {
      setError(describeError(error));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  const playable = (list?.entries ?? []).filter((entry) => !entry.unavailable);
  return {
    list,
    entries: list?.entries ?? [],
    playableCount: playable.length,
    chosen,
    failure,
    working,
    toggle,
    selectAll,
    selectNone,
    retry,
    download,
  };
}

/** The clock of one entry, as the reference list draws it. */
export function playlistClock(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) {
    return "";
  }
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
    : `${m}:${String(s).padStart(2, "0")}`;
}

export type { PlaylistEntry };
