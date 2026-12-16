import { describe, expect, it } from "vitest";

import type { Download } from "@/lib/downloads";
import { buildInsights, hostOf } from "@/lib/insights";

function row(overrides: Partial<Download>): Download {
  return {
    id: 1,
    fileName: "file.zip",
    url: "https://example.com/file.zip",
    category: "Compressed",
    size: 100,
    downloaded: 0,
    status: "completed",
    speed: 0,
    eta: 0,
    addedAt: Date.now(),
    lastTryAt: Date.now(),
    savePath: "C:\\Downloads",
    dest: "C:\\Downloads\\file.zip",
    referer: null,
    connections: 0,
    error: null,
    resumable: null,
    description: null,
    ...overrides,
  };
}

const NOW = new Date(2026, 11, 16, 12, 0, 0).getTime();
const DAY = 24 * 60 * 60 * 1000;

describe("hostOf", () => {
  it("drops www and reads the host in lower case", () => {
    expect(hostOf("https://WWW.Example.com/a.zip")).toBe("example.com");
    expect(hostOf("not a link")).toBe("Direct link");
  });
});

describe("buildInsights", () => {
  it("counts statuses, bytes and the busiest site", () => {
    const insights = buildInsights(
      [
        row({ id: 1, size: 300, status: "completed", url: "https://www.a.com/1" }),
        row({ id: 2, fileName: "b.bin", size: 100, status: "downloading", speed: 50, url: "https://a.com/2" }),
        row({ id: 3, fileName: "c.bin", size: 50, status: "error", url: "https://b.com/3" }),
        row({ id: 4, fileName: "d.bin", size: 20, status: "queued", url: "https://b.com/4" }),
        row({ id: 5, fileName: "e.bin", size: 10, status: "paused", url: "https://b.com/5" }),
      ],
      NOW,
    );

    expect(insights.total).toBe(5);
    expect(insights.completed).toBe(1);
    expect(insights.active).toBe(1);
    expect(insights.failed).toBe(1);
    expect(insights.queued).toBe(1);
    expect(insights.paused).toBe(1);
    expect(insights.completedBytes).toBe(300);
    expect(insights.totalBytes).toBe(480);
    expect(insights.activeSpeed).toBe(50);
    expect(insights.averageSize).toBe(300);
    expect(insights.largest?.id).toBe(1);
    expect(insights.hosts[0]).toEqual({ host: "a.com", count: 2, bytes: 400 });
    expect(insights.categories[0].name).toBe("Compressed");
    expect(insights.categories[0].share).toBeCloseTo(1);
  });

  it("finds duplicate links and duplicate name-and-size pairs", () => {
    const insights = buildInsights(
      [
        row({ id: 1, url: "https://a.com/same", fileName: "one.zip", size: 10 }),
        row({ id: 2, url: "https://a.com/same", fileName: "two.zip", size: 10 }),
        row({ id: 3, url: "https://b.com/a", fileName: "Same.zip", size: 20 }),
        row({ id: 4, url: "https://c.com/a", fileName: "same.zip", size: 20 }),
        row({ id: 5, url: "https://d.com/unique", fileName: "unique.zip", size: 30 }),
      ],
      NOW,
    );

    const links = insights.duplicates.filter((group) => group.kind === "link");
    const names = insights.duplicates.filter((group) => group.kind === "name");
    expect(links).toHaveLength(1);
    expect(links[0].ids).toEqual([1, 2]);
    expect(names).toHaveLength(1);
    expect(names[0].ids).toEqual([3, 4]);
  });

  it("buckets the last seven days of additions", () => {
    const insights = buildInsights(
      [
        row({ id: 1, addedAt: NOW }),
        row({ id: 2, addedAt: NOW - DAY, fileName: "old.zip" }),
        row({ id: 3, addedAt: NOW - 10 * DAY, fileName: "ancient.zip" }),
      ],
      NOW,
    );

    expect(insights.activity).toHaveLength(7);
    expect(insights.activity[6].count).toBe(1);
    expect(insights.activity[5].count).toBe(1);
    expect(insights.activity[0].count).toBe(0);
    expect(insights.activity[6].label).toBe("Wed");
  });

  it("handles an empty list", () => {
    const insights = buildInsights([], NOW);
    expect(insights.total).toBe(0);
    expect(insights.largest).toBeNull();
    expect(insights.categories).toEqual([]);
    expect(insights.duplicates).toEqual([]);
    expect(insights.averageSize).toBe(0);
  });
});
