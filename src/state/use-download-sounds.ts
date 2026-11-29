import { useEffect, useRef } from "react";

import { playCompletionSound, playFailureSound } from "@/lib/completion-sound";
import type { Download } from "@/lib/downloads";
import { loadSettings } from "@/lib/settings";

/** One sound per burst: ten rows failing together is one failure. */
const QUIET_MS = 1500;

/**
 * Play a sound once for each download that finishes or fails while watching.
 *
 * A row's previous status is what decides. A row that arrives already finished
 * or failed — the list on a restart, or an engine id this window never saw
 * running — is not news and stays quiet. Each kind has its own quiet window, so
 * a burst of failures does not drown out a completion that follows it.
 *
 * The settings are read at the moment a sound plays, so a change in the
 * settings window is heard on the next download instead of the next start.
 */
export function useDownloadSounds(downloads: readonly Download[]): void {
  const statuses = useRef(new Map<number, Download["status"]>());
  const quietUntil = useRef({ completed: 0, error: 0 });

  useEffect(() => {
    const previous = statuses.current;
    const next = new Map<number, Download["status"]>();
    let finished = 0;
    let failed = 0;

    for (const download of downloads) {
      next.set(download.id, download.status);
      const before = previous.get(download.id);
      if (before === undefined || before === download.status) {
        continue;
      }
      if (download.status === "completed") {
        finished += 1;
      }
      if (download.status === "error") {
        failed += 1;
      }
    }

    statuses.current = next;
    if (finished === 0 && failed === 0) {
      return;
    }

    const settings = loadSettings();
    const now = Date.now();
    if (finished > 0 && settings.completionSound && now >= quietUntil.current.completed) {
      quietUntil.current.completed = now + QUIET_MS;
      playCompletionSound(settings.completionSoundName, settings.completionSoundVolume);
    }
    if (failed > 0 && settings.failureSound && now >= quietUntil.current.error) {
      quietUntil.current.error = now + QUIET_MS;
      playFailureSound(settings.failureSoundName, settings.failureSoundVolume);
    }
  }, [downloads]);
}
