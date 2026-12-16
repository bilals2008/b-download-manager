import { useEffect, useState } from "react";

import { isDesktop } from "@/lib/errors";
import {
  desktopPreferences,
  setTrayDarkMode,
  setTrayHidden,
  setUrlProtocols,
} from "@/lib/ipc";
import {
  DEFAULT_TRAY_PREFERENCES,
  normalizeUrlProtocols,
  type TrayPreferences,
  trayPreferencesFrom,
} from "@/lib/tray";

/**
 * The tray choices the backend owns. The menu opens on what the backend
 * saved, because the icon is built before this window has drawn anything.
 */
export function useTrayPreferences() {
  const [tray, setTray] = useState<TrayPreferences>(DEFAULT_TRAY_PREFERENCES);

  useEffect(() => {
    if (!isDesktop()) {
      return;
    }
    void desktopPreferences()
      .then((saved) => setTray(trayPreferencesFrom(saved)))
      .catch(() => {
        // The defaults are what the icon was built with, so showing them while
        // the backend is not answering is not a lie.
      });
  }, []);

  /**
   * Move one tray choice. The backend owns the icon, so the request goes
   * there; the menu shows the choice the row was given.
   */
  function changeTray(next: TrayPreferences, request: () => Promise<unknown>) {
    setTray(next);
    if (!isDesktop()) {
      return;
    }
    void request().catch(() => {
      // The same fall-back every other backend setting uses: the choice stands
      // for this run and the next open reads what is on disk.
    });
  }

  // With no icon there is no way back from a hidden window, so closing the
  // window quits instead. `lifecycle::close_action` already decides that from
  // whether the icon is there.
  function chooseTrayHidden(hidden: boolean) {
    changeTray({ ...tray, hidden }, () => setTrayHidden(hidden));
  }

  function chooseTrayDarkMode(darkMode: boolean) {
    changeTray({ ...tray, darkMode }, () => setTrayDarkMode(darkMode));
  }

  /** The protocols the clipboard watch offers a copied address for. */
  function saveUrlProtocols(protocols: string[]) {
    changeTray(
      { ...tray, urlProtocols: normalizeUrlProtocols(protocols) },
      () => setUrlProtocols(protocols),
    );
  }

  return { tray, chooseTrayHidden, chooseTrayDarkMode, saveUrlProtocols };
}
