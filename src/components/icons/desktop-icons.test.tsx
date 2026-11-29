import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  CategoryFileIcon,
  FileTypeIcon,
} from "@/components/icons/desktop-icons";
import { defaultCategoryIcon } from "@/lib/category-icons";

describe("FileTypeIcon", () => {
  it("draws the file itself even when the category has its own icon", () => {
    const { container } = render(
      <FileTypeIcon
        category="Video"
        icon={defaultCategoryIcon("Video")}
        name="clip.mp4"
      />,
    );

    expect(container.querySelector("img")).not.toBeNull();
    expect(container.querySelector("svg")).toBeNull();
  });

  it("draws a known family over a name that has no extension", () => {
    const named = render(<FileTypeIcon category="Other" name="clip.mp4" />);
    const page = render(
      <FileTypeIcon category="Other" name="watch" kind="video" />,
    );
    const source = (view: typeof named) =>
      view.container.querySelector("img")?.getAttribute("src");

    expect(source(page)).toBe(source(named));
  });

  it("draws a category with the download list's own artwork", () => {
    const video = render(<CategoryFileIcon category="Video" />);
    const music = render(<CategoryFileIcon category="Music" />);
    const source = (view: typeof video) =>
      view.container.querySelector("img")?.getAttribute("src");

    expect(source(video)).not.toBeNull();
    expect(video.container.querySelector("svg")).toBeNull();
    expect(source(video)).not.toBe(source(music));
  });

  it("gives General and Other drawings of their own", () => {
    const general = render(<CategoryFileIcon category="General" />);
    const other = render(<CategoryFileIcon category="Other" />);
    const source = (view: typeof general) =>
      view.container.querySelector("img")?.getAttribute("src");

    expect(source(general)).not.toBeNull();
    expect(source(general)).not.toBe(source(other));
  });

  it("draws the category glyph when no file is named", () => {
    const { container } = render(
      <FileTypeIcon category="Video" icon={defaultCategoryIcon("Video")} />,
    );

    expect(container.querySelector("svg")).not.toBeNull();
    expect(container.querySelector("img")).toBeNull();
  });
});
