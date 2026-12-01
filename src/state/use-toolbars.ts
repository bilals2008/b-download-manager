import { useEffect, useMemo, useState } from "react";

import { describeError, isDesktop } from "@/lib/errors";
import {
  loadToolbarSize,
  saveToolbarSize,
  type ToolbarSize,
} from "@/lib/settings";
import {
  BUILTIN_TOOLBAR_PACKS,
  DEFAULT_TOOLBAR_PACK,
  type ToolbarPack,
} from "@/lib/toolbar-packs";
import {
  listToolbarPacks,
  removeToolbarPack,
  type ToolbarPacksSnapshot,
} from "@/lib/toolbar-packs-api";
import {
  DEFAULT_TOOLBAR_ID,
  loadToolbarPreference,
  resolveToolbarLayout,
  saveToolbarPreference,
  withActiveToolbar,
  withToolbarLabels,
  withToolbarLayout,
  type ToolbarPreference,
  type ToolbarToken,
} from "@/lib/toolbars";

/**
 * The toolbar: the pack that paints it, the layout this reader chose, and the
 * two dialogs that edit them.
 *
 * The toolbar is a preference file plus a folder of packs, so it is one piece
 * of state with one set of writers. Keeping it here leaves the shell to route
 * commands rather than remember how a pack is switched.
 */
export function useToolbars() {
  const [size, setSize] = useState<ToolbarSize>(loadToolbarSize);
  // The bar is a pack plus a layout. The pack paints it and may suggest a
  // button order; the layout is what this reader chose on this machine.
  const [preference, setPreference] =
    useState<ToolbarPreference>(loadToolbarPreference);
  const [snapshot, setSnapshot] = useState<ToolbarPacksSnapshot>({
    folder: "",
    packs: [],
    problems: [],
  });
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [managerOpen, setManagerOpen] = useState(false);

  // Toolbar packs live in a folder beside the application's data. They are
  // read once at start; opening the manager reads the folder again, so a file
  // dropped there by hand shows up at once.
  useEffect(() => {
    if (!isDesktop()) {
      return;
    }
    let cancelled = false;
    void listToolbarPacks()
      .then((packs) => {
        if (!cancelled) {
          setSnapshot(packs);
        }
      })
      .catch((failure: unknown) => {
        if (!cancelled) {
          setSnapshot((current) => ({
            ...current,
            problems: [{ file: "toolbars", message: describeError(failure) }],
          }));
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const all = useMemo<ToolbarPack[]>(
    () => [...BUILTIN_TOOLBAR_PACKS, ...snapshot.packs],
    [snapshot.packs],
  );
  // A remembered pack can disappear between runs; the default bar is always
  // there to fall back to.
  const active =
    all.find((pack) => pack.id === preference.active) ?? DEFAULT_TOOLBAR_PACK;
  const layout = resolveToolbarLayout(preference, active.id, active.buttons);
  const menu = useMemo(
    () => all.map((pack) => ({ id: pack.id, label: pack.name })),
    [all],
  );
  const showLabels = preference.labels;

  function chooseSize(next: ToolbarSize) {
    setSize(next);
    saveToolbarSize(next);
  }

  // Switching the pack repaints the bar. The reader's button order for that
  // pack is kept, so going back and forth does not undo customization.
  function selectPack(id: string) {
    const next = withActiveToolbar(preference, id);
    setPreference(next);
    saveToolbarPreference(next);
  }

  function saveLayout(nextLayout: ToolbarToken[]) {
    const next = withToolbarLayout(preference, active.id, nextLayout);
    setPreference(next);
    saveToolbarPreference(next);
  }

  function setLabels(show: boolean) {
    const next = withToolbarLabels(preference, show);
    setPreference(next);
    saveToolbarPreference(next);
  }

  async function refresh(): Promise<ToolbarPacksSnapshot> {
    const packs = await listToolbarPacks();
    setSnapshot(packs);
    return packs;
  }

  // Both the View menu and the Toolbar page open the same two dialogs, and
  // both pick up a pack dropped into the folder since the window opened.
  function openManager() {
    setManagerOpen(true);
    void refresh().catch((failure: unknown) => {
      setSnapshot((current) => ({
        ...current,
        problems: [{ file: "toolbars", message: describeError(failure) }],
      }));
    });
  }

  // Removing the pack in use must not leave the View menu pointing at a bar
  // that is gone. The default bar takes over, along with its own layout.
  function forget(id: string) {
    if (preference.active !== id) {
      return;
    }
    const next = withActiveToolbar(preference, DEFAULT_TOOLBAR_ID);
    setPreference(next);
    saveToolbarPreference(next);
  }

  async function remove(id: string) {
    await removeToolbarPack(id);
    forget(id);
    await refresh();
  }

  return {
    size,
    setSize: chooseSize,
    all,
    active,
    layout,
    menu,
    showLabels,
    packs: snapshot,
    customizeOpen,
    openCustomize: () => setCustomizeOpen(true),
    closeCustomize: () => setCustomizeOpen(false),
    managerOpen,
    openManager,
    closeManager: () => setManagerOpen(false),
    selectPack,
    saveLayout,
    setLabels,
    refresh,
    remove,
    /** The dialog removed the file itself; this just moves off the pack. */
    forgetPack: forget,
  };
}