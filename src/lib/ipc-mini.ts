import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

/**
 * The floating mini downloads panel.
 *
 * The backend owns the window: these calls open, close and report it, and the
 * event keeps the View menu and the Settings switch on what is actually on
 * screen, no matter which of them asked.
 */

interface Visibility {
  open: boolean;
}

/** Open the panel, or bring the open one forward. */
export function showMiniPanel(): Promise<void> {
  return invoke<void>("show_mini_panel");
}

/** Close the panel; the reader can open it again from the menu. */
export function hideMiniPanel(): Promise<void> {
  return invoke<void>("hide_mini_panel");
}

/** Whether the panel is open right now. */
export function miniPanelVisible(): Promise<boolean> {
  return invoke<boolean>("mini_panel_visible");
}

/** Every open and close, from any window. */
export function onMiniPanelVisibility(
  handler: (open: boolean) => void,
): Promise<UnlistenFn> {
  return listen<Visibility>("mini://visibility", (event) =>
    handler(event.payload.open),
  );
}

/**
 * Show this panel once it has painted, so it never opens on an empty frame.
 * The quiet path is the one a restart takes: the panel returns where it was
 * without taking the keyboard from whatever the reader opened first. The
 * height is measured from the list, so the window takes its real size before
 * it is ever visible.
 */
export function showMiniPanelWhenPainted(quiet: boolean, height?: number): void {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
    return;
  }
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      void invoke<void>(
        quiet ? "mini_panel_ready_quiet" : "mini_panel_ready",
        { height },
      ).catch(() => {
        // The window stays hidden until the backend can show it, rather than
        // flashing an unpainted surface.
      });
    });
  });
}

/** The list changed: give the panel the height its content needs. */
export function fitMiniPanel(height: number): Promise<void> {
  return invoke<void>("fit_mini_panel", { height });
}
