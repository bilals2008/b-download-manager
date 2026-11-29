/**
 * The Neon and Outline toolbar artwork.
 *
 * One stroke drawing per button on the same 32-unit grid: no body fills, round
 * caps, a 2.2 stroke, and two colours — the ink that draws the shape and one
 * accent for the part that does something. Neon paints it in cyan and magenta
 * on a dark bar; Outline in slate and blue on whatever bar the theme paints.
 * Both are original drawings for this application.
 */

import { toolbarIconDataUrl } from "./toolbar-art.ts";
import type { ToolbarCommand } from "./toolbars.ts";

interface LinePalette {
  /** The body of the drawing. */
  ink: string;
  /** The part that carries the action. */
  accent: string;
  /** A mark that means stop, remove or alert. */
  hot: string;
}

const NEON: LinePalette = {
  ink: "#5df2ff",
  accent: "#ff5bd0",
  hot: "#ff7a6b",
};

const OUTLINE: LinePalette = {
  ink: "#6f8496",
  accent: "#2f7fe0",
  hot: "#d0554f",
};

function paint(p: LinePalette): Record<ToolbarCommand, string> {
  const data = (body: string): string =>
    toolbarIconDataUrl(
      `<g fill="none" stroke="${p.ink}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${body}</g>`,
    );

  /** A filled mark: the action's own colour, no outline. */
  const solid = (d: string, color: string, width = 1.6): string =>
    `<path d="${d}" fill="${color}" stroke="${color}" stroke-width="${width}"/>`;

  return {
    "add-download": data(
      `<path d="M16 5.5v14.5"/>
<path d="m10.5 14.5 5.5 5.5 5.5-5.5" stroke="${p.accent}" stroke-width="2.8"/>
<path d="M6 22.5v3.2a2.8 2.8 0 0 0 2.8 2.8h14.4a2.8 2.8 0 0 0 2.8-2.8v-3.2"/>`,
    ),

    "add-torrent": data(
      `<path d="M10.5 6.5v10a5.5 5.5 0 0 0 11 0v-10"/>
<path d="M14.5 6.5v10a1.5 1.5 0 0 0 3 0v-10"/>
<path d="M10.5 6.5h4M17.5 6.5h4" stroke="${p.accent}" stroke-width="3"/>`,
    ),

    resume: data(
      `<circle cx="16" cy="16" r="11"/>
${solid("M13.5 11.2v9.6l7.4-4.8z", p.accent, 2)}`,
    ),

    stop: data(
      `<path d="M12.2 5h7.6L27 12.2v7.6L19.8 27h-7.6L5 19.8v-7.6z"/>
<path d="M11 16h10" stroke="${p.accent}" stroke-width="3"/>`,
    ),

    "stop-all": data(
      `<rect x="6" y="6" width="20" height="20" rx="4"/>
<path d="m12 12 8 8M20 12l-8 8" stroke="${p.hot}" stroke-width="2.6"/>`,
    ),

    delete: data(
      `<path d="M7 10.2h18"/>
<path d="M13 10.2V7.4h6v2.8"/>
<path d="M9.2 10.2 10.6 25a2.2 2.2 0 0 0 2.2 2h6.4a2.2 2.2 0 0 0 2.2-2l1.4-14.8"/>
<path d="M14 14.5v7.5M18 14.5v7.5" stroke="${p.hot}" stroke-width="2"/>`,
    ),

    "delete-completed": data(
      `<path d="M5 9.5h16"/>
<path d="M10 9.5V7h6v2.5"/>
<path d="M7 9.5 8.2 23a2 2 0 0 0 2 1.8h5.6a2 2 0 0 0 2-1.8l.5-5"/>
<path d="m16.5 18.5 3 3 7-8" stroke="${p.accent}" stroke-width="2.6"/>`,
    ),

    options: data(
      `<circle cx="16" cy="16" r="6.2"/>
<circle cx="16" cy="16" r="2.4" stroke="${p.accent}"/>
<path d="M16 3.5v4M16 24.5v4M3.5 16h4M24.5 16h4M7.2 7.2l2.8 2.8M22 22l2.8 2.8M24.8 7.2 22 10M10 22l-2.8 2.8"/>`,
    ),

    scheduler: data(
      `<circle cx="16" cy="16" r="11"/>
<path d="M16 10.5V16l4.2 2.6" stroke="${p.accent}"/>
<path d="M8.2 5 6.2 7.4M23.8 5l2 2.4"/>
<path d="M12.5 27.4 11.6 30M19.5 27.4l.9 2.6"/>`,
    ),

    "start-queue": data(
      `<rect x="4.5" y="8.5" width="23" height="15.5" rx="3"/>
${solid("M10.5 12.6v6.8l6-3.4z", p.accent)}
<path d="M19.5 13.5h4.5M19.5 18.5h4.5"/>`,
    ),

    "stop-queue": data(
      `<rect x="4.5" y="8.5" width="23" height="15.5" rx="3"/>
<rect x="9.5" y="12.5" width="7" height="7" rx="1.4" fill="${p.hot}" stroke="${p.hot}" stroke-width="1.2"/>
<path d="M19.5 13.5h4.5M19.5 18.5h4.5"/>`,
    ),

    "tell-friend": data(
      `<rect x="4.5" y="10" width="23" height="15" rx="3"/>
<path d="m6.5 12.6 9.5 6.8 9.5-6.8"/>
<path d="M24 9.8c-1.5-1.1-2.8-1.9-2.8-3.1 0-.9 1-1.3 1.8-.6l1 1 1-1c.8-.7 1.8-.3 1.8.6 0 1.2-1.3 2-2.8 3.1z" fill="${p.hot}" stroke="${p.hot}" stroke-width="1.2"/>`,
    ),
  };
}

export const TOOLBAR_ICONS_NEON = paint(NEON);
export const TOOLBAR_ICONS_OUTLINE = paint(OUTLINE);
