import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { QualityRow } from "@/lib/media";

import { FormatCheckList } from "./quality-list";

function pictures(count: number): QualityRow[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `image-${index}`,
    label: `image-${index}.jpg`,
    note: null,
    size: null,
    audio: null,
    kind: "image",
    height: null,
    bandwidth: null,
    preview: `https://example.org/image-${index}.jpg`,
  }));
}

describe("FormatCheckList", () => {
  it("mounts one page of a long gallery and reveals the rest on demand", () => {
    const { container } = render(
      <FormatCheckList
        label="Images"
        rows={pictures(20)}
        values={[]}
        onToggle={() => undefined}
      />,
    );

    expect(container.querySelectorAll("img")).toHaveLength(12);
    fireEvent.click(screen.getByRole("button", { name: /Show 8 more/ }));
    expect(container.querySelectorAll("img")).toHaveLength(20);
    expect(screen.queryByRole("button", { name: /more/ })).toBeNull();
  });
});
