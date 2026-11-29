/**
 * The Sticker toolbar artwork.
 *
 * The fun-isometric sticker idiom: bright die-cut shapes with a white rim, a
 * thick ink outline and a soft drop shadow, so the buttons sit on the bar like
 * peeled stickers. Every drawing here is its own — sliders for the options, a
 * calendar for the scheduler, a card stack for the queues, a speech bubble for
 * Tell a Friend — so no other style shares these silhouettes.
 */

import { toolbarIconDataUrl } from "./toolbar-art.ts";
import type { ToolbarCommand } from "./toolbars.ts";

const MAIN = "#ff58a8";
const DEEP = "#2b50e0";
const HOT = "#ff6b3d";
const OK = "#15b9a6";
const PAPER = "#ffffff";
const INK = "#141414";

/** The die-cut pass: shadow, white rim, then the ink outline. */
function dieCut(body: string): string {
  return (
    `<g transform="translate(2.4 3.2)" fill="#000" opacity=".22">${body}</g>` +
    `<g stroke="#fff" stroke-width="9" stroke-linejoin="round" stroke-linecap="round">${body}</g>` +
    `<g stroke="${INK}" stroke-width="3.4" stroke-linejoin="round" stroke-linecap="round">${body}</g>`
  );
}

function paint(): Record<ToolbarCommand, string> {
  const data = (body: string): string => toolbarIconDataUrl(dieCut(body));

  /** A drawn line, for details that are strokes rather than shapes. */
  const line = (d: string, color: string, width = 2.4): string =>
    `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;

  return {
    "add-download": data(
      `<rect x="13.4" y="4.6" width="5.2" height="10" rx="2.6" fill="${MAIN}"/>` +
        `<path d="M9.4 12.6h13.2L16 21.8z" fill="${MAIN}"/>` +
        `<rect x="6" y="23.4" width="20" height="4.8" rx="2.4" fill="${DEEP}"/>`,
    ),

    "add-torrent": data(
      `<path d="M11.5 8.2v7.6a4.5 4.5 0 0 0 9 0V8.2" fill="none" stroke="${MAIN}" stroke-width="6"/>` +
        `<rect x="8.5" y="4.6" width="6" height="4" rx="1.2" fill="${PAPER}"/>` +
        `<rect x="17.5" y="4.6" width="6" height="4" rx="1.2" fill="${PAPER}"/>`,
    ),

    resume: data(
      `<rect x="4.5" y="10" width="23" height="13" rx="6.5" fill="${DEEP}"/>` +
        `<path d="M13.2 13v6.4l6-3.2z" fill="${PAPER}"/>`,
    ),

    stop: data(
      `<circle cx="16" cy="16" r="10.6" fill="${HOT}"/>` +
        `<rect x="10.4" y="13.4" width="11.2" height="5.2" rx="2.6" fill="${PAPER}"/>`,
    ),

    "stop-all": data(
      `<rect x="6.8" y="6.8" width="18.4" height="18.4" rx="4.4" fill="${PAPER}"/>` +
        line("m12 12 8 8M20 12l-8 8", HOT, 3.6),
    ),

    delete: data(
      `<path d="M9.6 11h12.8l-1.1 13.2a3.4 3.4 0 0 1-3.4 3.2h-3.8a3.4 3.4 0 0 1-3.4-3.2z" fill="${MAIN}"/>` +
        `<rect x="7" y="10.6" width="18" height="3.6" rx="1.8" fill="${DEEP}"/>` +
        `<circle cx="16" cy="7.6" r="3.2" fill="${DEEP}"/>`,
    ),

    "delete-completed": data(
      `<path d="M7.8 11.6h9.6l-.8 12a3.2 3.2 0 0 1-3.2 2.9h-1.8a3.2 3.2 0 0 1-3.2-2.9z" fill="${MAIN}"/>` +
        `<rect x="5.6" y="8.4" width="14" height="3.4" rx="1.7" fill="${DEEP}"/>` +
        `<circle cx="23" cy="21.6" r="5.6" fill="${OK}"/>` +
        line("m20.4 21.6 1.9 1.9 3.2-3.6", PAPER),
    ),

    options: data(
      `<rect x="4.6" y="8.6" width="22.8" height="3.2" rx="1.6" fill="${DEEP}"/>` +
        `<circle cx="20.4" cy="10.2" r="3.4" fill="${MAIN}"/>` +
        `<rect x="4.6" y="19" width="22.8" height="3.2" rx="1.6" fill="${DEEP}"/>` +
        `<circle cx="11.6" cy="20.6" r="3.4" fill="${MAIN}"/>`,
    ),

    scheduler: data(
      `<rect x="5" y="7.6" width="22" height="19.4" rx="4.2" fill="${PAPER}"/>` +
        `<path d="M5 11.8a4.2 4.2 0 0 1 4.2-4.2h13.6a4.2 4.2 0 0 1 4.2 4.2v.8H5z" fill="${DEEP}"/>` +
        `<rect x="9.6" y="4.4" width="3" height="5.2" rx="1.5" fill="${HOT}"/>` +
        `<rect x="19.4" y="4.4" width="3" height="5.2" rx="1.5" fill="${HOT}"/>` +
        `<rect x="9.8" y="16.4" width="5.2" height="5.2" rx="1.4" fill="${OK}"/>` +
        `<rect x="17" y="16.4" width="5.2" height="5.2" rx="1.4" fill="${MAIN}"/>`,
    ),

    "start-queue": data(
      `<rect x="4" y="6.4" width="17.4" height="14" rx="3.6" fill="${DEEP}"/>` +
        `<rect x="7.4" y="10.8" width="17.4" height="14" rx="3.6" fill="${PAPER}"/>` +
        `<circle cx="23.4" cy="22" r="6" fill="${OK}"/>` +
        `<path d="m21.6 19.2 5 2.8-5 2.8z" fill="${PAPER}"/>`,
    ),

    "stop-queue": data(
      `<rect x="4" y="6.4" width="17.4" height="14" rx="3.6" fill="${DEEP}"/>` +
        `<rect x="7.4" y="10.8" width="17.4" height="14" rx="3.6" fill="${PAPER}"/>` +
        `<circle cx="23.4" cy="22" r="6" fill="${HOT}"/>` +
        `<rect x="20.6" y="19.2" width="5.6" height="5.6" rx="1.2" fill="${PAPER}"/>`,
    ),

    "tell-friend": data(
      `<rect x="4.4" y="7" width="23.2" height="15" rx="4.6" fill="${PAPER}"/>` +
        `<path d="M10 21.6h6.4l-4.4 6.4z" fill="${PAPER}"/>` +
        `<path d="M16 19.4c-3.7-2.7-6.5-4.7-6.5-7.5 0-1.9 2.1-3 3.9-1.4l2.6 2.4 2.6-2.4c1.8-1.6 3.9-.5 3.9 1.4 0 2.8-2.8 4.8-6.5 7.5z" fill="${HOT}"/>`,
    ),
  };
}

export const TOOLBAR_ICONS_STICKER = paint();
