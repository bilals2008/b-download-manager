import { describe, expect, it } from "vitest";

import {
  PALETTE_COMMANDS,
  searchPalette,
  type PaletteDownload,
} from "@/lib/command-palette";

const downloads: PaletteDownload[] = [
  {
    id: 1,
    fileName: "ubuntu-24.04.iso",
    url: "https://mirror.example.com/ubuntu-24.04.iso",
    category: "Other",
    status: "completed",
  },
  {
    id: 2,
    fileName: "holiday-video mp4 1080p.mp4",
    url: "https://video.example.com/watch/9",
    category: "Video",
    status: "downloading",
  },
];

describe("searchPalette", () => {
  it("lists every command and the newest downloads when empty", () => {
    const items = searchPalette("", downloads);
    const commands = items.filter((item) => item.kind === "command");
    const rows = items.filter((item) => item.kind === "download");
    expect(commands).toHaveLength(PALETTE_COMMANDS.length);
    expect(rows.map((item) => item.kind === "download" && item.downloadId)).toEqual([
      2, 1,
    ]);
  });

  it("finds a command by its name and keywords", () => {
    const byName = searchPalette("insights", downloads);
    expect(byName[0]).toMatchObject({
      kind: "command",
      command: "insights",
    });

    const byKeyword = searchPalette("stats", downloads);
    expect(byKeyword[0]).toMatchObject({ kind: "command", command: "insights" });

    const byWords = searchPalette("paste links", downloads);
    expect(byWords.some((item) => item.kind === "command" && item.command === "add-batch-clipboard")).toBe(true);
  });

  it("finds a download by its displayed name, status or site", () => {
    const byName = searchPalette("holiday", downloads);
    expect(byName[0]).toMatchObject({ kind: "download", downloadId: 2 });
    expect(byName[0].label).toBe("holiday-video.mp4");

    const byStatus = searchPalette("completed", downloads);
    expect(byStatus.some((item) => item.kind === "download" && item.downloadId === 1)).toBe(true);

    const byHost = searchPalette("mirror.example", downloads);
    expect(byHost[0]).toMatchObject({ kind: "download", downloadId: 1 });
  });

  it("returns nothing when no command or download matches", () => {
    expect(searchPalette("zzz-does-not-exist", downloads)).toEqual([]);
  });
});
