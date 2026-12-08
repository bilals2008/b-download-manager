import { loadCategories } from "./categories.ts";
import {
  DOWNLOAD_VIEWS,
  STATUS_FILTER_LABELS,
  type DownloadFilter,
  type StatusFilter,
} from "./downloads.ts";

/** The section and the status the list was left on. */
export interface ListViewChoice {
  filter: DownloadFilter;
  statusFilter: StatusFilter;
}

/** The view every window opens on when nothing was chosen yet. */
export const LIST_VIEW_START: ListViewChoice = {
  filter: "all",
  statusFilter: "all",
};

const STORAGE_KEY = "idm-clone.list-view.v1";

const VIEW_IDS = new Set<string>(DOWNLOAD_VIEWS.map((view) => view.id));

/**
 * The view the last window left the list on.
 *
 * A closed application forgets everything that is not written down, and the
 * list opened on "All Downloads" every time, whatever the reader had been
 * looking at. The choice is a preference like the language or the categories,
 * so it lives beside them in `localStorage`, which every window shares.
 *
 * A saved category that has since been removed is not a section the tree can
 * show: the list opens on everything rather than on nothing.
 */
export function loadListView(): ListViewChoice {
  try {
    if (typeof window === "undefined") {
      return LIST_VIEW_START;
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return LIST_VIEW_START;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return LIST_VIEW_START;
    }
    const saved = parsed as { filter?: unknown; statusFilter?: unknown };
    const names = new Set(loadCategories().map((category) => category.name));
    const filter =
      typeof saved.filter === "string" &&
      (VIEW_IDS.has(saved.filter) || names.has(saved.filter))
        ? (saved.filter as DownloadFilter)
        : LIST_VIEW_START.filter;
    const statusFilter =
      typeof saved.statusFilter === "string" &&
      saved.statusFilter in STATUS_FILTER_LABELS
        ? (saved.statusFilter as StatusFilter)
        : LIST_VIEW_START.statusFilter;
    return { filter, statusFilter };
  } catch {
    // Storage can be blocked or hold something else's data; the list still
    // works from the view it opens on.
    return LIST_VIEW_START;
  }
}

/** Remember the view a window is leaving the list on. */
export function saveListView(choice: ListViewChoice): void {
  try {
    if (typeof window === "undefined") {
      return;
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(choice));
  } catch {
    // A blocked storage only costs the choice at the next start.
  }
}
