import { describe, expect, it } from "vitest";

import { miniPanelHeight, MINI_MAX_HEIGHT, MINI_MIN_HEIGHT } from "./mini-size";

describe("mini panel height", () => {
  it("keeps the measured content inside the panel's bounds", () => {
    expect(miniPanelHeight(212.4)).toBe(212);
    expect(miniPanelHeight(10)).toBe(MINI_MIN_HEIGHT);
    expect(miniPanelHeight(5000)).toBe(MINI_MAX_HEIGHT);
    expect(miniPanelHeight(Number.NaN)).toBe(MINI_MIN_HEIGHT);
  });
});
