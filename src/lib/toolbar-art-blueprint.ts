/**
 * The Blueprint toolbar artwork.
 *
 * Drawn as a technical plan in one blue: pale tinted bodies with a thin ink
 * contour, solid blue marks where the action is, and dashed guide lines across
 * the drawing. Nothing here is extruded and nothing is filled with a second
 * colour, so this set is not the Isometric slabs in a blue hue — it is its own
 * construction. Original drawings for this application.
 */

import { toolbarIconDataUrl } from "./toolbar-art.ts";
import type { ToolbarCommand } from "./toolbars.ts";

/** The contour of every body. */
const INK = "#1d4ed8";
/** The body's fill: the paper a plan is printed on. */
const TINT = "#e3ecff";
/** The dashed construction lines. */
const GUIDE = "#7c9bf5";

const round = (value: number): string => String(Math.round(value * 100) / 100);

function circle(cx: number, cy: number, r: number): string {
  return `M${cx - r} ${cy}A${r} ${r} 0 1 0 ${cx + r} ${cy}A${r} ${r} 0 1 0 ${cx - r} ${cy}Z`;
}

function octagon(cx: number, cy: number, r: number): string {
  const points = Array.from({ length: 8 }, (_, index) => {
    const angle = (Math.PI / 4) * index + Math.PI / 8;
    return `${round(cx + Math.cos(angle) * r)} ${round(cy + Math.sin(angle) * r)}`;
  });
  return `M${points.join("L")}Z`;
}

function paint(): Record<ToolbarCommand, string> {
  /** A body: tinted, with the ink contour. */
  const body = (d: string): string =>
    `<path d="${d}" fill="${TINT}" stroke="${INK}" stroke-width="1.9" stroke-linejoin="round"/>`;

  /** A line of the drawing. */
  const line = (d: string, width = 1.9): string =>
    `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;

  /** A mark that carries the action, solid so it reads at button size. */
  const mark = (d: string): string => `<path d="${d}" fill="${INK}"/>`;

  /** A construction line: dashed, lighter, drawn under everything else. */
  const guide = (d: string): string =>
    `<path d="${d}" fill="none" stroke="${GUIDE}" stroke-width="1.5" stroke-dasharray="3 2.6" stroke-linecap="round"/>`;

  const data = (drawing: string): string => toolbarIconDataUrl(drawing);

  const ticks = (cx: number, cy: number, inner: number, outer: number): string =>
    Array.from({ length: 8 }, (_, index) => {
      const angle = (Math.PI / 4) * index;
      const from = `${round(cx + Math.cos(angle) * inner)} ${round(cy + Math.sin(angle) * inner)}`;
      const to = `${round(cx + Math.cos(angle) * outer)} ${round(cy + Math.sin(angle) * outer)}`;
      return `M${from}L${to}`;
    }).join("");

  return {
    "add-download": data(
      guide("M4 27.5h24") +
        body("M16 16.4 10.2 10.4h3.4V4.6h4.8v5.8H22z") +
        body("M6.5 19h19v3.6a3.4 3.4 0 0 1-3.4 3.4H9.9a3.4 3.4 0 0 1-3.4-3.4z") +
        guide("M16 4v6"),
    ),

    "add-torrent": data(
      guide("M16 5v22") +
        body("M10 6h4.6v9.6a1.4 1.4 0 0 0 2.8 0V6H22v9.6a6 6 0 0 1-12 0z") +
        line("M10 10.2h4.6M17.4 10.2H22", 2.4),
    ),

    resume: data(
      guide("M16 4v24") +
        body("M6 7h20a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2z") +
        mark("M13 11.5v9l7.5-4.5z"),
    ),

    stop: data(
      guide("M16 3.5v25") +
        body(octagon(16, 16, 10.5)) +
        mark("M11 14.2h10a1.8 1.8 0 0 1 0 3.6H11a1.8 1.8 0 0 1 0-3.6z"),
    ),

    "stop-all": data(
      guide("M16 6v20") +
        body("M7 7h18v18H7z") +
        line("m12 12 8 8M20 12l-8 8", 2.6),
    ),

    delete: data(
      guide("M16 4v5") +
        body("M9.4 11h13.2l-1.3 13.6a3 3 0 0 1-3 2.7h-4.6a3 3 0 0 1-3-2.7z") +
        line("M6.6 7.6h18.8") +
        line("M13.2 7.6V4.8h5.6v2.8") +
        line("M14 14.4v8.4M18 14.4v8.4", 1.7),
    ),

    "delete-completed": data(
      guide("M12 4v5") +
        body("M5.8 11h11.4l-1.1 13.4a3 3 0 0 1-3 2.8h-3.2a3 3 0 0 1-3-2.8z") +
        line("M3.6 7.6h15.8") +
        line("M8.6 7.6V4.8h5.4v2.8") +
        line("m16.6 21.4 2.6 2.6 5.6-6.4", 3.2),
    ),

    options: data(
      guide(circle(16, 16, 11.4)) +
        body(circle(16, 16, 9)) +
        line(ticks(16, 16, 9, 11.4), 2.2) +
        body(circle(16, 16, 3.4)) +
        mark(circle(16, 16, 1.6)),
    ),

    scheduler: data(
      guide("M16 3v4M16 25v4") +
        line("M9.4 4.4 7.6 7M22.6 4.4l1.8 2.6") +
        body(circle(16, 16, 9.6)) +
        line("M16 10.4V16l4 2.6", 2.2) +
        mark(circle(16, 16, 1.4)),
    ),

    "start-queue": data(
      guide("M4 16h24") +
        body("M4.6 9h22.8a1.6 1.6 0 0 1 1.6 1.6v10.8a1.6 1.6 0 0 1-1.6 1.6H4.6A1.6 1.6 0 0 1 3 21.4V10.6A1.6 1.6 0 0 1 4.6 9z") +
        mark("M9.6 12.4v7.2l6.2-3.6z") +
        line("M19.4 13.4h5M19.4 18.6h5", 1.7),
    ),

    "stop-queue": data(
      guide("M4 16h24") +
        body("M4.6 9h22.8a1.6 1.6 0 0 1 1.6 1.6v10.8a1.6 1.6 0 0 1-1.6 1.6H4.6A1.6 1.6 0 0 1 3 21.4V10.6A1.6 1.6 0 0 1 4.6 9z") +
        mark("M9.4 12.4h7.2v7.2H9.4z") +
        line("M19.4 13.4h5M19.4 18.6h5", 1.7),
    ),

    "tell-friend": data(
      guide("M4 16h24") +
        body("M5.2 9.4h21.6a1.6 1.6 0 0 1 1.6 1.6v12.4a1.6 1.6 0 0 1-1.6 1.6H5.2A1.6 1.6 0 0 1 3.6 23.4V11a1.6 1.6 0 0 1 1.6-1.6z") +
        line("M6.4 12.2 16 19l9.6-6.8", 1.8) +
        mark("M24.2 9.2c-1.7-1.3-3-2.1-3-3.4 0-1 1.1-1.5 1.9-.7l1.1 1.1 1.1-1.1c.8-.8 1.9-.3 1.9.7 0 1.3-1.3 2.1-3 3.4z"),
    ),
  };
}

export const TOOLBAR_ICONS_BLUEPRINT = paint();
