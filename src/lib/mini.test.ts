import { describe, expect, it } from "vitest";

import {
  miniDownloads,
  miniName,
  miniPercent,
  miniPercentText,
  miniSummary,
} from "./mini";
import type { DownloadInfo } from "@/types";

function download(overrides: Partial<DownloadInfo>): DownloadInfo {
  return {
    id: 1,
    url: "https://example.com/file.zip",
    dest: "C:\\Downloads\\file.zip",
    total: 1000,
    downloaded: 250,
    connections: 8,
    status: "running",
    error: null,
    referer: null,
    segments: [],
    resumable: true,
    speedLimit: 0,
    category: null,
    description: null,
    ...overrides,
  };
}

describe("mini downloads", () => {
  it("keeps the live rows first and drops the finished ones", () => {
    const rows = miniDownloads([
      download({ id: 3, status: "queued" }),
      download({ id: 2, status: "completed" }),
      download({ id: 1, status: "paused" }),
      download({ id: 4, status: "running" }),
    ]);
    expect(rows.map((row) => row.id)).toEqual([4, 1, 3]);
  });

  it("measures progress and prints it the way the panel does", () => {
    expect(miniPercent(download({ downloaded: 250 }))).toBe(25);
    expect(miniPercent(download({ total: 0 }))).toBeNull();
    expect(miniPercentText(download({ downloaded: 25 }))).toBe("2.5%");
    expect(miniPercentText(download({ downloaded: 1000 }))).toBe("100%");
  });

  it("names the file from the path, and sums only the live rates", () => {
    expect(miniName(download({ dest: "C:\\Downloads\\clip.mp4" }))).toBe(
      "clip.mp4",
    );
    const rows = [
      download({ id: 1, status: "running" }),
      download({ id: 2, status: "running" }),
      download({ id: 3, status: "paused" }),
    ];
    const summary = miniSummary(rows, { 1: 1200, 2: 800, 3: 5000 });
    expect(summary.speed).toBe(2000);
    expect(summary.label).toBe("2 downloading · 1 paused");
  });
});
