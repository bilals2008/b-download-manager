/**
 * The Pixel toolbar artwork.
 *
 * Every button is a 16x16 grid of square blocks, drawn from a small palette and
 * rasterised into run-length rectangles, so the whole set snaps to one pixel
 * grid and stays crisp at any size. Original drawings for this application.
 */

import { toolbarIconDataUrl } from "./toolbar-art.ts";
import type { ToolbarCommand } from "./toolbars.ts";

/** `.` is empty; every other letter is a block of that colour. */
const COLORS: Record<string, string> = {
  k: "#4a7fd4",
  w: "#ffffff",
  g: "#37c46a",
  r: "#e5513c",
  y: "#f2c14e",
  b: "#4a7fd4",
  s: "#94a3b2",
};

const GRIDS: Record<ToolbarCommand, readonly string[]> = {
  "add-download": [
    "................",
    ".......gg.......",
    ".......gg.......",
    ".......gg.......",
    ".......gg.......",
    ".......gg.......",
    "...g...gg...g...",
    "....g..gg..g....",
    ".....g.gg.g.....",
    "......gggg......",
    ".......gg.......",
    "................",
    ".kkkkkkkkkkkkkk.",
    ".k............k.",
    ".kkkkkkkkkkkkkk.",
    "................",
  ],

  "add-torrent": [
    "................",
    "................",
    "...wwww....wwww.",
    "...rrrr....rrrr.",
    "...rrrr....rrrr.",
    "...rrrr....rrrr.",
    "...rrrr....rrrr.",
    "...rrrr....rrrr.",
    "...rrrr....rrrr.",
    "...rrrr....rrrr.",
    "....rrrrrrrrrr..",
    ".....rrrrrrrr...",
    "................",
    "................",
    "................",
    "................",
  ],

  resume: [
    "................",
    "....gggg........",
    "....gggggg......",
    "....gggggggg....",
    "....gggggggggg..",
    "....gggggggggggg",
    "....gggggggggg..",
    "....gggggggg....",
    "....gggggg......",
    "....gggg........",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
  ],

  stop: [
    "................",
    "................",
    ".....rrrrrr.....",
    "....rrrrrrrr....",
    "...rrrrrrrrrr...",
    "..rrrrrrrrrrrr..",
    "..rrrrrrrrrrrr..",
    "..rrrrwwwwrrrr..",
    "..rrrrwwwwrrrr..",
    "..rrrrrrrrrrrr..",
    "..rrrrrrrrrrrr..",
    "...rrrrrrrrrr...",
    "....rrrrrrrr....",
    ".....rrrrrr.....",
    "................",
    "................",
  ],

  "stop-all": [
    "................",
    "..rrrrrrrrrrrr..",
    "..rrrrrrrrrrrr..",
    "..rwwrrrrrrwwr..",
    "..rrwwrrrrwwrr..",
    "..rrrwwrrwwrrr..",
    "..rrrrwwwwrrrr..",
    "..rrrrrwwrrrrr..",
    "..rrrrwwwwrrrr..",
    "..rrrwwrrwwrrr..",
    "..rrwwrrrrwwrr..",
    "..rwwrrrrrrwwr..",
    "..rrrrrrrrrrrr..",
    "..rrrrrrrrrrrr..",
    "................",
    "................",
  ],

  delete: [
    "................",
    "......kkkk......",
    "....kkkkkkkk....",
    "..kkkkkkkkkkkk..",
    ".kkkkkkkkkkkkkk.",
    "...kkkkkkkkkk...",
    "...kkkkkkkkkk...",
    "...kkkkkkkkkk...",
    "...kkkkkkkkkk...",
    "...kkkkkkkkkk...",
    "...kkkkkkkkkk...",
    "...kkkkkkkkkk...",
    "....kkkkkkkk....",
    "................",
    "................",
    "................",
  ],

  "delete-completed": [
    "................",
    ".....kkkkkk.....",
    "...kkkkkkkkkk...",
    ".kkkkkkkkkkkkkk.",
    "...kkkkkkkkkk...",
    "...kkkkkkkkkk...",
    "...kkkkkkkkkk...",
    "...kkkkkkkkkk...",
    "....kkkkkkkk....",
    "................",
    "..........gg....",
    ".........gg.....",
    "........gg......",
    "..gg...gg.......",
    "...ggggg........",
    "....ggg.........",
  ],

  options: [
    "................",
    "....kkk..kkk....",
    "....kkkkkkkk....",
    "...kkkkkkkkkk...",
    "..kkkkkkkkkkkk..",
    "..kkkkkwwkkkkk..",
    "..kkkkwwwwkkkk..",
    "..kkkkwwwwkkkk..",
    "..kkkkkwwkkkkk..",
    "..kkkkkkkkkkkk..",
    "...kkkkkkkkkk...",
    "....kkkkkkkk....",
    "....kkk..kkk....",
    "................",
    "................",
    "................",
  ],

  scheduler: [
    "................",
    ".....kkkkkk.....",
    "...kkkkkkkkkk...",
    "..kkkwwwwwwkkk..",
    ".kkkwwwwwwwwkkk.",
    ".kkwwwwwkwwwwwk.",
    ".kkwwwwwkwwwwwk.",
    ".kkwwwwwkkkwwwk.",
    ".kkwwwwwwwwwwwk.",
    ".kkwwwwwwwwwwwk.",
    ".kkkwwwwwwwwkkk.",
    "..kkkwwwwwwkkk..",
    "...kkkkkkkkkk...",
    ".....kkkkkk.....",
    "................",
    "................",
  ],

  "start-queue": [
    "................",
    "..kkkkkkkkkkkk..",
    "..kwwwwwwwwwwk..",
    "..kwwwwwwwwwwk..",
    "..kwwggggwwwwk..",
    "..kwwgggggwwwk..",
    "..kwwggggggwwk..",
    "..kwwgggggwwwk..",
    "..kwwggggwwwwk..",
    "..kwwwwwwwwwwk..",
    "..kwwwwwwwwwwk..",
    "..kkkkkkkkkkkk..",
    "................",
    "................",
    "................",
    "................",
  ],

  "stop-queue": [
    "................",
    "..rrrrrrrrrrrr..",
    "..rrrrrrrrrrrr..",
    "..rrwwwwwwwwrr..",
    "..rrwwwwwwwwrr..",
    "..rrwwwwwwwwrr..",
    "..rrwwwwwwwwrr..",
    "..rrwwwwwwwwrr..",
    "..rrwwwwwwwwrr..",
    "..rrwwwwwwwwrr..",
    "..rrrrrrrrrrrr..",
    "..rrrrrrrrrrrr..",
    "................",
    "................",
    "................",
    "................",
  ],

  "tell-friend": [
    "................",
    "...rrr..rrr.....",
    "..rrrrrrrrrr....",
    "...rrrrrrrr.....",
    "....rrrrrr......",
    "..kkkkkkkkkkkk..",
    "..kkkkkkkkkkkk..",
    "..kwwkkkkkkwwk..",
    "..kkwwkkkkwwkk..",
    "..kkkwwkkwwkkk..",
    "..kkkkwwwwkkkk..",
    "..kkkkkkkkkkkk..",
    "..kkkkkkkkkkkk..",
    "................",
    "................",
    "................",
  ],
};

/** One rectangle per run of equal blocks in a row. */
function raster(rows: readonly string[]): string {
  let out = "";
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const block = row[x];
      if (block === ".") {
        x += 1;
        continue;
      }
      let run = 1;
      while (x + run < row.length && row[x + run] === block) {
        run += 1;
      }
      out += `<rect x="${x}" y="${y}" width="${run}" height="1" fill="${COLORS[block] ?? COLORS.k}"/>`;
      x += run;
    }
  });
  return out;
}

export const TOOLBAR_ICONS_PIXEL: Record<ToolbarCommand, string> = Object.fromEntries(
  Object.entries(GRIDS).map(([command, rows]) => [
    command,
    toolbarIconDataUrl(raster(rows), "", "0 0 16 16"),
  ]),
) as Record<ToolbarCommand, string>;
