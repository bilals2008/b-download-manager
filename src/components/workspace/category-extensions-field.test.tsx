import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { CategoryExtensionsField } from "./category-extensions-field";

describe("CategoryExtensionsField", () => {
  it("turns a comma-separated list into chips and removes one", () => {
    const onChange = vi.fn();
    const onDraftChange = vi.fn();
    const view = render(
      <CategoryExtensionsField
        value=""
        draft="pdf, .DOCX"
        onDraftChange={onDraftChange}
        onChange={onChange}
      />,
    );

    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("pdf, docx");
    expect(onDraftChange).toHaveBeenCalledWith("");

    view.rerender(
      <CategoryExtensionsField
        value="pdf, docx"
        draft=""
        onDraftChange={onDraftChange}
        onChange={onChange}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove pdf" }));
    expect(onChange).toHaveBeenLastCalledWith("docx");
  });

  it("keeps invalid and duplicate types out of the chips", () => {
    const onChange = vi.fn();
    const view = render(
      <CategoryExtensionsField
        value="pdf"
        draft="???"
        onDraftChange={() => undefined}
        onChange={onChange}
      />,
    );
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("Not a file type");

    view.rerender(
      <CategoryExtensionsField
        value="pdf"
        draft="PDF"
        onDraftChange={() => undefined}
        onChange={onChange}
      />,
    );
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("already listed");
  });
});
