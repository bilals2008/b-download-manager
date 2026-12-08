import { beforeEach, describe, expect, it } from "vitest";

import { LIST_VIEW_START, loadListView, saveListView } from "@/lib/list-view";

beforeEach(() => {
  window.localStorage.clear();
});

describe("list view", () => {
  it("opens on everything when nothing was chosen", () => {
    expect(loadListView()).toEqual(LIST_VIEW_START);
  });

  it("comes back to the section and the status the window left", () => {
    saveListView({ filter: "unfinished", statusFilter: "paused" });
    expect(loadListView()).toEqual({
      filter: "unfinished",
      statusFilter: "paused",
    });
  });

  it("keeps a category, so the tree shows the section it was on", () => {
    saveListView({ filter: "Video", statusFilter: "all" });
    expect(loadListView()).toEqual({ filter: "Video", statusFilter: "all" });
  });

  it("falls back to everything when the category is gone", () => {
    saveListView({ filter: "Removed by the reader", statusFilter: "all" });
    expect(loadListView()).toEqual(LIST_VIEW_START);
  });

  it("falls back to everything when the saved data is not a view", () => {
    window.localStorage.setItem("idm-clone.list-view.v1", "not json");
    expect(loadListView()).toEqual(LIST_VIEW_START);
    window.localStorage.setItem(
      "idm-clone.list-view.v1",
      JSON.stringify({ filter: 7, statusFilter: "gone" }),
    );
    expect(loadListView()).toEqual(LIST_VIEW_START);
  });
});
