import { describe, expect, it } from "vitest";

import { alreadyInList, isWatchableLink, linkHost } from "./clipboard-link";

describe("isWatchableLink", () => {
  it("takes one address with a scheme", () => {
    expect(isWatchableLink("https://example.org/film.mp4")).toBe(true);
    expect(isWatchableLink("  ftp://example.org/archive.zip\n")).toBe(true);
    expect(isWatchableLink("mms://example.org/stream.asf")).toBe(true);
  });

  it("refuses a note, a second word, an empty answer or a document", () => {
    expect(isWatchableLink("see https://example.org/film.mp4")).toBe(false);
    expect(isWatchableLink("https://example.org/a.zip extra")).toBe(false);
    expect(isWatchableLink("   ")).toBe(false);
    expect(isWatchableLink("not an address")).toBe(false);
    expect(
      isWatchableLink(`https://example.org/${"a".repeat(4096)}`),
    ).toBe(false);
  });
});

describe("alreadyInList", () => {
  it("finds the same address written two ways", () => {
    const list = [{ url: "https://example.org/film.mp4" }];
    expect(alreadyInList(list, " https://example.org/film.mp4 ")).toBe(true);
  });

  it("keeps a different file apart", () => {
    const list = [{ url: "https://example.org/film.mp4" }];
    expect(alreadyInList(list, "https://example.org/other.mp4")).toBe(false);
    expect(alreadyInList([], "https://example.org/film.mp4")).toBe(false);
  });
});

describe("linkHost", () => {
  it("names the host the file comes from", () => {
    expect(linkHost("https://cdn.example.org/files/a.zip")).toBe(
      "cdn.example.org",
    );
  });

  it("gives nothing for text that is not an address", () => {
    expect(linkHost("not an address")).toBe("");
  });
});
