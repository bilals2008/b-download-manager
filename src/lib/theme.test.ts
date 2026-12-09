import { afterEach, describe, expect, it } from "vitest";

import { applyTheme, isLightTheme, resolveTheme } from "@/lib/theme";

function preferLight(light: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: light,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}

afterEach(() => {
  delete document.documentElement.dataset.theme;
});

describe("resolveTheme", () => {
  it("returns a fixed preference as it is", () => {
    expect(resolveTheme("light")).toBe("light");
    expect(resolveTheme("dark")).toBe("dark");
    expect(resolveTheme("arke-orange")).toBe("arke-orange");
    expect(resolveTheme("arke-orange-dark")).toBe("arke-orange-dark");
    expect(resolveTheme("cyberpunk")).toBe("cyberpunk");
    expect(resolveTheme("volt")).toBe("volt");
    expect(resolveTheme("softblack")).toBe("softblack");
    expect(resolveTheme("ayu")).toBe("ayu");
    expect(resolveTheme("graphite")).toBe("graphite");
    expect(resolveTheme("bloom")).toBe("bloom");
    expect(resolveTheme("bloom-dark")).toBe("bloom-dark");
    expect(resolveTheme("hive")).toBe("hive");
    expect(resolveTheme("porcelain-ember")).toBe("porcelain-ember");
    expect(resolveTheme("arctic-breeze")).toBe("arctic-breeze");
    expect(resolveTheme("sage-linen")).toBe("sage-linen");
    expect(resolveTheme("obsidian-ember")).toBe("obsidian-ember");
    expect(resolveTheme("midnight-pine")).toBe("midnight-pine");
    expect(resolveTheme("midnight-harbor")).toBe("midnight-harbor");
    expect(resolveTheme("nord-frost")).toBe("nord-frost");
    expect(resolveTheme("slate-ink")).toBe("slate-ink");
    expect(resolveTheme("slate-ink-dark")).toBe("slate-ink-dark");
    expect(resolveTheme("high-contrast")).toBe("high-contrast");
  });

  it("follows the operating system in auto mode", () => {
    preferLight(true);
    expect(resolveTheme("auto")).toBe("light");

    preferLight(false);
    expect(resolveTheme("auto")).toBe("dark");
  });
});

describe("isLightTheme", () => {
  it("names the appearances drawn on pale surfaces", () => {
    expect(isLightTheme("light")).toBe(true);
    expect(isLightTheme("arke-orange")).toBe(true);
    expect(isLightTheme("bloom")).toBe(true);
    expect(isLightTheme("porcelain-ember")).toBe(true);
    expect(isLightTheme("arctic-breeze")).toBe(true);
    expect(isLightTheme("sage-linen")).toBe(true);
    expect(isLightTheme("slate-ink")).toBe(true);
    expect(isLightTheme("high-contrast")).toBe(true);
  });

  it("keeps the dark appearances off the light tray inks", () => {
    expect(isLightTheme("dark")).toBe(false);
    expect(isLightTheme("arke-orange-dark")).toBe(false);
    expect(isLightTheme("cyberpunk")).toBe(false);
    expect(isLightTheme("volt")).toBe(false);
    expect(isLightTheme("softblack")).toBe(false);
    expect(isLightTheme("ayu")).toBe(false);
    expect(isLightTheme("graphite")).toBe(false);
    expect(isLightTheme("bloom-dark")).toBe(false);
    expect(isLightTheme("hive")).toBe(false);
    expect(isLightTheme("obsidian-ember")).toBe(false);
    expect(isLightTheme("midnight-pine")).toBe(false);
    expect(isLightTheme("midnight-harbor")).toBe(false);
    expect(isLightTheme("nord-frost")).toBe(false);
    expect(isLightTheme("slate-ink-dark")).toBe(false);
  });
});

describe("applyTheme", () => {
  it("writes the resolved appearance where the tokens look for it", () => {
    preferLight(true);
    applyTheme("auto");
    expect(document.documentElement.dataset.theme).toBe("light");

    applyTheme("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});
