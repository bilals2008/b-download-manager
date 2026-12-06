import { describe, expect, it } from "vitest";

import { isPlaylistUrl, playlistClock, playlistTarget } from "./use-playlist";

describe("isPlaylistUrl", () => {
  it("knows a list from one video", () => {
    expect(isPlaylistUrl("https://www.youtube.com/playlist?list=PL123")).toBe(
      true,
    );
    expect(
      isPlaylistUrl("https://youtube.com/watch?v=abc&list=PL123"),
    ).toBe(false);
    expect(isPlaylistUrl("https://youtu.be/abc")).toBe(false);
    expect(isPlaylistUrl("https://example.com/playlist?list=PL123")).toBe(
      false,
    );
    expect(isPlaylistUrl("not an address")).toBe(false);
  });
});

describe("playlistTarget", () => {
  it("names the folder from the list the helper fetched", () => {
    expect(
      playlistTarget("C:\\Downloads", "Global Politics & History", true),
    ).toBe("C:\\Downloads\\Global Politics & History");
    expect(
      playlistTarget("C:\\Downloads", "Global Politics & History", false),
    ).toBe("C:\\Downloads");
    expect(playlistTarget("C:\\Downloads", "", true)).toBe(
      "C:\\Downloads\\Playlist",
    );
  });

  it("does not nest the list folder inside itself", () => {
    const own = "C:\\Downloads\\Global Politics & History";
    expect(playlistTarget(own, "Global Politics & History", true)).toBe(own);
    expect(
      playlistTarget("C:\\Downloads\\global politics & history", "Global Politics & History", true),
    ).toBe("C:\\Downloads\\global politics & history");
    expect(playlistTarget(`${own}\\`, "Global Politics & History", true)).toBe(
      `${own}\\`,
    );
  });
});

describe("playlistClock", () => {
  it("reads seconds as a clock", () => {
    expect(playlistClock(9)).toBe("0:09");
    expect(playlistClock(734)).toBe("12:14");
    expect(playlistClock(3725)).toBe("1:02:05");
    expect(playlistClock(null)).toBe("");
  });
});
