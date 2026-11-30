import { describe, expect, it } from "vitest";

import { isPlaylistUrl, playlistClock } from "./use-playlist";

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

describe("playlistClock", () => {
  it("reads seconds as a clock", () => {
    expect(playlistClock(9)).toBe("0:09");
    expect(playlistClock(734)).toBe("12:14");
    expect(playlistClock(3725)).toBe("1:02:05");
    expect(playlistClock(null)).toBe("");
  });
});
