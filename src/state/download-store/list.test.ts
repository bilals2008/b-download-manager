import { describe, expect, it } from "vitest";

import { DEFAULT_CATEGORIES } from "@/lib/categories";
import type { Download } from "@/lib/downloads";

import { countByCategory, filterDownloads } from "./list";

function row(status: Download["status"], category: string, savePath: string) {
  return { status, category, savePath } as Download;
}

describe("download views", () => {
  const rows = [
    row("completed", "Video", "C:\\Downloads\\Video"),
    row("paused", "Video", "C:\\Downloads\\Video"),
    row("downloading", "Music", "C:\\Downloads\\Music"),
  ];

  it("counts the paused view alongside the other three", () => {
    const counts = countByCategory(DEFAULT_CATEGORIES, rows);
    expect(counts.paused).toBe(1);
    expect(counts.finished).toBe(1);
    expect(counts.unfinished).toBe(2);
    expect(counts.all).toBe(3);
  });

  it("filters by the paused view and still narrows by save folder", () => {
    expect(
      filterDownloads(rows, "paused", null, "all").map((item) => item.status),
    ).toEqual(["paused"]);
    expect(
      filterDownloads(rows, "all", "C:\\Downloads\\Video", "all"),
    ).toHaveLength(2);
  });
});
