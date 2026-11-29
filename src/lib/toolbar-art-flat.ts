/**
 * The Duotone and Sticker toolbar artwork.
 *
 * One set of solid silhouettes, drawn twice: Duotone lays them flat in two
 * colours with no outline, and Sticker gives them the fun-isometric sticker
 * treatment — a white die-cut rim, a thick ink outline and a soft drop shadow.
 * Both are original drawings for this application.
 */

import { toolbarIconDataUrl } from "./toolbar-art.ts";
import type { ToolbarCommand } from "./toolbars.ts";

interface FlatPalette {
  /** The body of a button. */
  main: string;
  /** The lid, the panel behind, the second colour. */
  deep: string;
  /** Stop, remove, alert. */
  hot: string;
  /** Done, start. */
  ok: string;
  /** The light colour of a face or a detail. */
  paper: string;
  /** The ink of the sticker outline. */
  ink: string;
}

const DUOTONE: FlatPalette = {
  main: "#3f7bd9",
  deep: "#1c3f74",
  hot: "#c9483d",
  ok: "#2f9468",
  paper: "#eef3fb",
  ink: "#1c3f74",
};

const STICKER: FlatPalette = {
  main: "#ff58a8",
  deep: "#2b50e0",
  hot: "#ff6b3d",
  ok: "#15b9a6",
  paper: "#ffffff",
  ink: "#141414",
};

/** A cog: eight teeth around a solid wheel. */
function cog(p: FlatPalette, cx: number, cy: number, r: number, hole: number): string {
  const teeth = Array.from(
    { length: 8 },
    (_, index) =>
      `<rect x="${cx - 1.4}" y="${cy - r - 2.1}" width="2.8" height="4.2" rx="1" fill="${p.main}" transform="rotate(${index * 45} ${cx} ${cy})"/>`,
  ).join("");
  return `${teeth}<circle cx="${cx}" cy="${cy}" r="${r}" fill="${p.main}"/><circle cx="${cx}" cy="${cy}" r="${hole}" fill="${p.paper}"/>`;
}

/** The body of every button, as filled shapes on the 32-unit grid. */
function bodies(p: FlatPalette): Record<ToolbarCommand, string> {
  const line = (d: string, color: string, width = 2.2): string =>
    `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;

  return {
    "add-download":
      `<path d="M16 4.5 9.4 11.2h3.8v5.6h5.6v-5.6h3.8z" fill="${p.main}"/>` +
      `<path d="M5.6 18.6h20.8v4.8a3.6 3.6 0 0 1-3.6 3.6H9.2a3.6 3.6 0 0 1-3.6-3.6z" fill="${p.deep}"/>`,

    "add-torrent":
      `<path d="M10 5.4h4.4V16a1.6 1.6 0 0 0 3.2 0V5.4H22V16a6 6 0 0 1-12 0z" fill="${p.main}"/>` +
      `<path d="M10 5.4h4.4v4.6H10zM17.6 5.4H22v4.6h-4.4z" fill="${p.paper}"/>`,

    resume:
      `<circle cx="16" cy="16" r="11.4" fill="${p.deep}"/>` +
      `<path d="M13.2 10.4v11.2l9-5.6z" fill="${p.paper}"/>`,

    stop:
      `<path d="M12.4 5h7.2L27 12.4v7.2L19.6 27h-7.2L5 19.6v-7.2z" fill="${p.hot}"/>` +
      `<path d="M11.2 14.1h9.6a1.9 1.9 0 0 1 0 3.8h-9.6a1.9 1.9 0 0 1 0-3.8z" fill="${p.paper}"/>`,

    "stop-all":
      `<rect x="5.5" y="5.5" width="21" height="21" rx="4.5" fill="${p.hot}"/>` +
      line("m11.4 11.4 9.2 9.2M20.6 11.4l-9.2 9.2", p.paper, 3.4),

    delete:
      `<path d="M9.2 10.6h13.6l-1.3 14.1a3 3 0 0 1-3 2.7h-5a3 3 0 0 1-3-2.7z" fill="${p.main}"/>` +
      `<rect x="7" y="7.2" width="18" height="4.2" rx="2.1" fill="${p.deep}"/>` +
      `<rect x="13" y="4.2" width="6" height="3.2" rx="1.4" fill="${p.deep}"/>` +
      line("M14 14.4v8.2M18 14.4v8.2", p.deep),

    "delete-completed":
      `<path d="M7.6 10.6h12.2l-1.2 13.2a3 3 0 0 1-3 2.7h-4a3 3 0 0 1-3-2.7z" fill="${p.main}"/>` +
      `<rect x="5.6" y="7.2" width="16.4" height="4.2" rx="2.1" fill="${p.deep}"/>` +
      `<circle cx="23.4" cy="22.4" r="6" fill="${p.ok}"/>` +
      line("m20.6 22.4 1.9 1.9 3.3-3.7", p.paper, 2.4),

    options: cog(p, 16, 16, 8.2, 3.2),

    scheduler:
      `<circle cx="16" cy="16" r="11.4" fill="${p.main}"/>` +
      `<circle cx="16" cy="16" r="8.2" fill="${p.paper}"/>` +
      line("M16 10.6V16l4 2.5", p.deep, 2.6) +
      line("M10.2 4.8 8.4 7.2M21.8 4.8l1.8 2.4", p.deep, 2.6),

    "start-queue":
      `<rect x="4.6" y="8.6" width="22.8" height="15.6" rx="3.4" fill="${p.deep}"/>` +
      `<path d="M10 12.6v7l6.2-3.5z" fill="${p.paper}"/>` +
      line("M19.6 13.6h4.4M19.6 18.6h4.4", p.paper),

    "stop-queue":
      `<rect x="4.6" y="8.6" width="22.8" height="15.6" rx="3.4" fill="${p.hot}"/>` +
      `<rect x="9.6" y="12.6" width="6.8" height="6.8" rx="1.6" fill="${p.paper}"/>` +
      line("M19.6 13.6h4.4M19.6 18.6h4.4", p.paper),

    "tell-friend":
      `<rect x="4.6" y="9.6" width="22.8" height="16" rx="3" fill="${p.paper}"/>` +
      line("M6.4 12.2 16 19l9.6-6.8", p.deep) +
      `<path d="M24.4 9.4c-1.6-1.2-2.9-2-2.9-3.2 0-.9 1-1.4 1.8-.6l1.1 1 1.1-1c.8-.8 1.8-.3 1.8.6 0 1.2-1.3 2-2.9 3.2z" fill="${p.hot}"/>`,
  };
}

/** The die-cut sticker pass: shadow, white rim, then the ink outline. */
function sticker(path: FlatPalette, body: string): string {
  return (
    `<g transform="translate(2.4 3.2)" fill="#000" opacity=".22">${body}</g>` +
    `<g stroke="#fff" stroke-width="9" stroke-linejoin="round" stroke-linecap="round">${body}</g>` +
    `<g stroke="${path.ink}" stroke-width="3.4" stroke-linejoin="round" stroke-linecap="round">${body}</g>`
  );
}

function paint(
  palette: FlatPalette,
  dieCut: boolean,
): Record<ToolbarCommand, string> {
  const drawings = bodies(palette);
  const out = {} as Record<ToolbarCommand, string>;
  for (const [command, body] of Object.entries(drawings)) {
    out[command as ToolbarCommand] = toolbarIconDataUrl(
      dieCut ? sticker(palette, body) : body,
    );
  }
  return out;
}

export const TOOLBAR_ICONS_DUOTONE = paint(DUOTONE, false);
export const TOOLBAR_ICONS_STICKER = paint(STICKER, true);
