type WindowAction = "minimize" | "toggleMaximize" | "hide" | "close";

function runningInTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/**
 * The command each window action runs.
 *
 * The chrome is drawn by the app, and every button of it — minimize, maximize,
 * close, hide — plus the drag of its title bar is an application command. Those
 * are not gated by the capability file the way the window plugin's own calls
 * are, so a capability that drifts can never leave the title bar dead. Each
 * command also has a meaning the window alone cannot know: minimizing may mean
 * disappearing into the tray, and closing asks about active downloads.
 */
const ACTIONS: Record<WindowAction, string> = {
  minimize: "minimize_window",
  toggleMaximize: "toggle_maximize_window",
  hide: "hide_window",
  close: "close_window",
};

async function call(command: string, args?: Record<string, unknown>): Promise<void> {
  if (!runningInTauri()) {
    return;
  }
  const { invoke } = await import("@tauri-apps/api/core");
  try {
    await invoke(command, args);
  } catch (failure) {
    // A control that cannot act says so in the log instead of reading as a
    // frozen window nobody can explain.
    console.error(`${command} failed`, failure);
  }
}

/**
 * Window chrome is drawn by the app, so the title-bar buttons drive the Tauri
 * window directly. In a plain browser preview there is no native window to act
 * on, so the call is a no-op.
 */
export function windowAction(action: WindowAction): Promise<void> {
  return call(ACTIONS[action]);
}

/**
 * Start dragging this window from the bar the app draws.
 *
 * The frame is undecorated, so there is no caption for the platform to grab on
 * its own: the press on the title bar has to ask for the drag.
 */
export function startWindowDrag(): Promise<void> {
  return call("start_window_drag");
}

export function toggleMaximize(): Promise<void> {
  return windowAction("toggleMaximize");
}

/**
 * Hide the window without closing it.
 *
 * The progress window uses this for its tray button: the download keeps
 * running, the window keeps following it, and the tray menu can bring it back.
 */
export function hideWindow(): Promise<void> {
  return windowAction("hide");
}

/** Close the window this page is in. The main window uses the menu instead. */
export function closeWindow(): Promise<void> {
  return windowAction("close");
}

/**
 * Show a window the backend built hidden, once its page has painted.
 *
 * The backend keeps the two small windows hidden until this call, because a
 * webview that is visible while it loads shows an empty white frame first.
 * Two animation frames: one for React to commit, one for the paint itself.
 */
export async function showWindowWhenPainted(): Promise<void> {
  if (!runningInTauri()) {
    return;
  }
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve());
  });
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve());
  });
  const { invoke } = await import("@tauri-apps/api/core");
  try {
    await invoke("show_ready");
  } catch {
    // The window stays hidden rather than opening on a white frame. The
    // backend still has its row, so the next open can try again.
  }
}

/**
 * Give the native window the same fill as the page.
 *
 * Whatever the webview has not painted yet shows the window's own background,
 * which is white by default. Keeping it on the theme's `--background` makes
 * the gap during a load, a restore from the tray, or a theme switch invisible
 * instead of a white flash.
 */
export async function syncWindowBackground(): Promise<void> {
  if (!runningInTauri()) {
    return;
  }
  const color = getComputedStyle(document.documentElement)
    .getPropertyValue("--background")
    .trim();
  if (!color) {
    return;
  }
  const { invoke } = await import("@tauri-apps/api/core");
  try {
    await invoke("set_window_background", { color });
  } catch {
    // Cosmetic only: the page still draws the theme it has.
  }
}
