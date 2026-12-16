import { describe, expect, it } from "vitest";

import {
  pushSpeedSample,
  sparklinePaths,
  speedStats,
} from "@/lib/speed-history";

describe("speed history", () => {
  it("keeps the newest samples and drops bad rates", () => {
    expect(pushSpeedSample([], 100)).toEqual([100]);
    expect(pushSpeedSample([100], -5)).toEqual([100, 0]);
    expect(pushSpeedSample([100], Number.NaN)).toEqual([100, 0]);
    expect(pushSpeedSample([1, 2, 3], 4, 3)).toEqual([2, 3, 4]);
  });

  it("reports current, peak and average", () => {
    expect(speedStats([])).toEqual({ current: 0, peak: 0, average: 0 });
    const stats = speedStats([0, 100, 300, 200]);
    expect(stats.current).toBe(200);
    expect(stats.peak).toBe(300);
    expect(stats.average).toBe(150);
  });

  it("draws a line and a closed area inside the box", () => {
    const empty = sparklinePaths([]);
    expect(empty).toEqual({ line: "", area: "" });

    const flat = sparklinePaths([0, 0, 0], 100, 28);
    expect(flat.line.startsWith("M")).toBe(true);
    expect(flat.area.endsWith("Z")).toBe(true);
    expect(flat.line).toContain("26.00");

    const spike = sparklinePaths([0, 100, 0], 100, 28);
    expect(spike.line).toBe("M0.00 26.00 L50.00 2.00 L100.00 26.00");
    expect(spike.area).toBe(
      "M0.00 26.00 L50.00 2.00 L100.00 26.00 L100.00 28 L0 28 Z",
    );

    const single = sparklinePaths([50], 120, 28);
    expect(single.line).toBe("M120.00 2.00");
  });
});
