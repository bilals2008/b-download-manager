import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Download } from "@/lib/downloads";

const mocks = vi.hoisted(() => ({
  playCompletionSound: vi.fn(),
  playFailureSound: vi.fn(),
  loadSettings: vi.fn(),
}));

vi.mock("@/lib/completion-sound", () => ({
  playCompletionSound: mocks.playCompletionSound,
  playFailureSound: mocks.playFailureSound,
}));

vi.mock("@/lib/settings", () => ({ loadSettings: mocks.loadSettings }));

import { useDownloadSounds } from "./use-download-sounds";

function row(id: number, status: Download["status"]): Download {
  return { id, status } as Download;
}

function setup(downloads: Download[]) {
  return renderHook(
    ({ rows }) => useDownloadSounds(rows),
    { initialProps: { rows: downloads } },
  );
}

describe("useDownloadSounds", () => {
  beforeEach(() => {
    mocks.playCompletionSound.mockReset();
    mocks.playFailureSound.mockReset();
    mocks.loadSettings.mockReset();
    mocks.loadSettings.mockReturnValue({
      completionSound: true,
      completionSoundName: "chime",
      completionSoundVolume: 60,
      failureSound: true,
      failureSoundName: "thud",
      failureSoundVolume: 60,
    });
  });

  it("plays the failure sound once when a row turns to error", () => {
    const { rerender } = setup([row(1, "downloading")]);
    rerender({ rows: [row(1, "error")] });

    expect(mocks.playFailureSound).toHaveBeenCalledTimes(1);
    expect(mocks.playFailureSound).toHaveBeenCalledWith("thud", 60);
    expect(mocks.playCompletionSound).not.toHaveBeenCalled();
  });

  it("stays quiet for a row that was already failed and for a repeat status", () => {
    const { rerender } = setup([row(1, "error")]);
    expect(mocks.playFailureSound).not.toHaveBeenCalled();

    rerender({ rows: [row(1, "error")] });
    expect(mocks.playFailureSound).not.toHaveBeenCalled();
  });

  it("plays each kind from its own settings", () => {
    const { rerender } = setup([row(1, "downloading"), row(2, "downloading")]);
    rerender({ rows: [row(1, "completed"), row(2, "error")] });

    expect(mocks.playCompletionSound).toHaveBeenCalledWith("chime", 60);
    expect(mocks.playFailureSound).toHaveBeenCalledWith("thud", 60);
  });

  it("obeys a switch that is off", () => {
    mocks.loadSettings.mockReturnValue({
      completionSound: true,
      completionSoundName: "chime",
      completionSoundVolume: 60,
      failureSound: false,
      failureSoundName: "thud",
      failureSoundVolume: 60,
    });
    const { rerender } = setup([row(1, "downloading")]);
    rerender({ rows: [row(1, "error")] });

    expect(mocks.playFailureSound).not.toHaveBeenCalled();
  });
});
