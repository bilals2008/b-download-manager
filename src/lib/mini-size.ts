/**
 * How tall the floating panel is.
 *
 * It is not a fixed box: it grows with the rows it carries and stops at three,
 * where the list scrolls instead of the window. The page measures its own
 * content and asks the window to take that height, so a single transfer never
 * leaves a strip of empty panel under it.
 */

/** Rows on show before the list scrolls. */
export const MINI_MAX_ROWS = 3;
/** The title bar and one row: the window never collapses to nothing. */
export const MINI_MIN_HEIGHT = 96;
/** Three tall rows under the title bar. */
export const MINI_MAX_HEIGHT = 560;

/** The measured content height, kept within what the panel may be. */
export function miniPanelHeight(measured: number): number {
  if (!Number.isFinite(measured)) {
    return MINI_MIN_HEIGHT;
  }
  return Math.round(Math.min(MINI_MAX_HEIGHT, Math.max(MINI_MIN_HEIGHT, measured)));
}
