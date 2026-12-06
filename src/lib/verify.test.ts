import { describe, expect, it } from "vitest";

import {
  algorithmFromHash,
  hashDigits,
  hashProblem,
  progressFraction,
  statusExplanation,
  statusLabel,
} from "./verify";

const SHA256 = "d7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592";
const MD5 = "9e107d9d372bb6826bd81d3542a419d6";

describe("a hash in the expected field", () => {
  it("is read without the separators it was copied with", () => {
    expect(hashDigits("D7A8 FBB3 07D7 8094")).toBe("d7a8fbb307d78094");
    expect(hashDigits("ab:cd-ef")).toBe("abcdef");
  });

  it("names its algorithm by its length", () => {
    expect(algorithmFromHash(SHA256)).toBe("SHA-256");
    expect(algorithmFromHash(MD5)).toBe("MD5");
    expect(algorithmFromHash("a".repeat(128))).toBe("SHA-512");
    expect(algorithmFromHash("a".repeat(40))).toBe("SHA-1");
    expect(algorithmFromHash("414fa339")).toBe("CRC32");
    expect(algorithmFromHash("abc")).toBeNull();
  });

  it("is accepted when it is the length of the chosen algorithm", () => {
    expect(hashProblem(SHA256, "auto")).toBeNull();
    expect(hashProblem("", "auto")).toBeNull();
    expect(hashProblem("  ", "sha256")).toBeNull();
    expect(hashProblem(MD5, "md5")).toBeNull();
  });

  it("is refused with the length it should have", () => {
    expect(hashProblem(MD5, "sha256")).toContain("64");
    expect(hashProblem(MD5, "sha256")).toContain("32");
    expect(hashProblem("nonsense", "auto")).not.toBeNull();
    expect(hashProblem("a".repeat(33), "auto")).not.toBeNull();
  });
});

describe("a result", () => {
  it("never calls a calculated hash verified", () => {
    expect(statusLabel("calculated")).toBe("Calculated");
    expect(statusExplanation("calculated")).toContain("Nothing was compared");
    expect(statusExplanation("calculated")).not.toMatch(/verified/i);
  });

  it("names each of the four outcomes", () => {
    expect(statusLabel("verified")).toBe("Verified");
    expect(statusLabel("mismatch")).toBe("Mismatch");
    expect(statusLabel("failed")).toBe("Failed");
  });

  it("reports progress as a fraction that never leaves its range", () => {
    expect(progressFraction(0, 100)).toBe(0);
    expect(progressFraction(50, 100)).toBe(0.5);
    expect(progressFraction(200, 100)).toBe(1);
    expect(progressFraction(10, 0)).toBe(0);
  });
});
