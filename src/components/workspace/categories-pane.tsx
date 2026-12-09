import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { CategoryFolderIcon, ViewIcon } from "@/components/icons/desktop-icons";
import { PlusGlyph, SidebarGlyph } from "@/components/icons/ui-icons";
import { Tooltip } from "@/components/ui/tooltip";
import { CategoryContextMenu, type CategoryMenuTarget } from "@/components/workspace/category-context-menu";
import {
  CategoryEditorDialog,
  RemoveCategoryDialog,
} from "@/components/workspace/category-dialogs";
import { CategoryNavRow } from "@/components/workspace/category-nav-row";
import type { CategoryIcon } from "@/lib/category-icons";
import { DOWNLOAD_VIEWS, type ViewId } from "@/lib/downloads";
import { describeError } from "@/lib/errors";
import { openPath } from "@/lib/ipc";
import { OTHER_CATEGORY } from "@/lib/categories";
import type { CategoryName } from "@/lib/downloads";
import { cn } from "@/lib/utils";
import { useDownloads } from "@/state/download-store";

type Row =
  | {
      kind: "view";
      key: string;
      id: ViewId;
      label: string;
      count: number;
    }
  | {
      kind: "category";
      key: string;
      id: CategoryName;
      label: string;
      count: number;
      expanded: boolean;
      hasFolders: boolean;
      icon: CategoryIcon;
    }
  | {
      kind: "folder";
      key: string;
      id: CategoryName;
      path: string;
      label: string;
      count: number;
    };

type EditorFocus = "name" | "icon" | "color";

/** The pane a header button folds, named once for its `aria-controls`. */
export const CATEGORIES_PANE_ID = "categories-pane";

interface CategoriesPaneProps {
  /** Folded to a thin strip that keeps the way back in place. */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
}

/**
 * The navigation tree: four download views over the categories, each category
 * unfolding into the save folders its downloads actually live in. A category
 * with one save folder does not unfold — clicking the category already shows
 * every file in it, and a child row with the same name reads as a duplicate.
 *
 * The pane folds to a strip instead of disappearing, so the reader who made
 * room for the list always sees how to bring it back.
 */
export function CategoriesPane({
  collapsed = false,
  onToggleCollapsed,
}: CategoriesPaneProps) {
  const {
    categories,
    filter,
    filterPath,
    setFilter,
    setFolder,
    counts,
    folders,
    selectByFilter,
    reportError,
  } = useDownloads();
  // Only categories the user opened or closed explicitly are recorded; the
  // rest follow their content, so a second save folder fills out as files arrive.
  const [openCategories, setOpenCategories] = useState<Record<string, boolean>>(
    {},
  );
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [menu, setMenu] = useState<{
    target: CategoryMenuTarget;
    at: { x: number; y: number };
  } | null>(null);
  // "new" opens the editor on an empty category; a name opens it on that one.
  const [editing, setEditing] = useState<{
    name: CategoryName | "new";
    focus?: EditorFocus;
  } | null>(null);
  const [removing, setRemoving] = useState<CategoryName | null>(null);
  const itemRefs = useRef(new Map<string, HTMLButtonElement | null>());

  /**
   * A save folder is a child worth a row when there is more than one of them,
   * or when its name is not the category's own. Hiding only the look-alike
   * keeps a real, differently named folder reachable — and with it the
   * "Open folder in File Explorer" command.
   */
  function shownFolders(category: CategoryName) {
    const all = folders[category] ?? [];
    return all.length > 1
      ? all
      : all.filter((child) => child.label !== category);
  }

  function isExpanded(category: CategoryName): boolean {
    return openCategories[category] ?? shownFolders(category).length > 0;
  }

  const viewRows: Row[] = DOWNLOAD_VIEWS.map((view) => ({
    kind: "view" as const,
    key: `view:${view.id}`,
    id: view.id,
    label: view.label,
    count: counts[view.id] ?? 0,
  }));

  const treeRows: Row[] = categories.flatMap<Row>((category) => {
    const children = shownFolders(category.name);
    const expanded = isExpanded(category.name);
    const categoryRow: Row = {
      kind: "category",
      key: `category:${category.name}`,
      id: category.name,
      label: category.name,
      count: counts[category.name] ?? 0,
      expanded,
      hasFolders: children.length > 0,
      icon: category.icon,
    };
    if (!expanded) {
      return [categoryRow];
    }
    return [
      categoryRow,
      ...children.map<Row>((child) => ({
        kind: "folder",
        key: `folder:${category.name}:${child.path}`,
        id: category.name,
        path: child.path,
        label: child.label,
        count: child.count,
      })),
    ];
  });

  const rows = [...viewRows, ...treeRows];

  function isSelected(row: Row): boolean {
    if (row.kind === "folder") {
      return filter === row.id && filterPath === row.path;
    }
    return filter === row.id && filterPath === null;
  }

  function select(row: Row) {
    setFocusKey(row.key);
    if (row.kind === "folder") {
      setFolder(row.id, row.path);
    } else {
      setFilter(row.id);
    }
  }

  function toggleCategory(category: CategoryName) {
    const expanded = isExpanded(category);
    // Collapsing a category must not leave its folder filtered behind hidden rows.
    if (expanded && filter === category && filterPath !== null) {
      setFilter(category);
    }
    setOpenCategories((current) => ({ ...current, [category]: !expanded }));
  }

  function focusRow(key: string) {
    setFocusKey(key);
    itemRefs.current.get(key)?.focus();
  }

  function openMenu(row: Row, at: { x: number; y: number }) {
    setMenu({
      target: {
        kind: row.kind,
        id: row.id,
        ...(row.kind === "folder" ? { path: row.path } : {}),
      },
      at,
    });
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, row: Row) {
    const index = rows.findIndex((candidate) => candidate.key === row.key);
    const step = (delta: number) =>
      rows[(index + delta + rows.length) % rows.length];

    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        focusRow(step(1).key);
        break;
      case "ArrowUp":
        event.preventDefault();
        focusRow(step(-1).key);
        break;
      case "Home":
        event.preventDefault();
        focusRow(rows[0].key);
        break;
      case "End":
        event.preventDefault();
        focusRow(rows[rows.length - 1].key);
        break;
      case "ArrowRight": {
        if (row.kind !== "category") {
          break;
        }
        event.preventDefault();
        if (!row.expanded && row.hasFolders) {
          toggleCategory(row.id);
        } else if (row.expanded) {
          const child = rows[index + 1];
          if (child?.kind === "folder") {
            focusRow(child.key);
          }
        }
        break;
      }
      case "ArrowLeft": {
        event.preventDefault();
        if (row.kind === "folder") {
          focusRow(`category:${row.id}`);
        } else if (row.kind === "category" && row.expanded) {
          toggleCategory(row.id);
        }
        break;
      }
      case "ContextMenu":
        event.preventDefault();
        openMenu(row, menuSpot(event.currentTarget));
        break;
    }
  }

  const selectedRow = rows.find(isSelected);
  const editingCategory =
    editing && editing.name !== "new"
      ? (categories.find((category) => category.name === editing.name) ?? null)
      : null;
  const editorOpen = editing !== null && (editing.name === "new" || editingCategory !== null);
  const removingCategory =
    categories.find((category) => category.name === removing) ?? null;
  const focusedKey = rows.some((row) => row.key === focusKey) ? focusKey : null;
  const rovingKey = focusedKey ?? selectedRow?.key ?? rows[0]?.key;

  function renderRow(row: Row) {
    const selected = isSelected(row);
    return (
      <CategoryNavRow
        key={row.key}
        kind={row.kind}
        label={row.label}
        hint={row.kind === "folder" ? row.path : null}
        count={row.count}
        selected={selected}
        tabIndex={row.key === rovingKey ? 0 : -1}
        buttonRef={(node) => {
          if (node) {
            itemRefs.current.set(row.key, node);
          } else {
            itemRefs.current.delete(row.key);
          }
        }}
        onFocus={() => setFocusKey(row.key)}
        onSelect={() => select(row)}
        onMenu={(at) => openMenu(row, at)}
        onKeyDown={(event) => handleKeyDown(event, row)}
        hasChildren={row.kind === "category" ? row.hasFolders : undefined}
        expanded={row.kind === "category" ? row.expanded : undefined}
        onToggle={
          row.kind === "category" ? () => toggleCategory(row.id) : undefined
        }
        icon={
          row.kind === "view" ? (
            <ViewIcon view={row.id} className="size-5" />
          ) : row.kind === "category" ? (
            <CategoryFolderIcon
              category={row.id}
              icon={row.icon}
              open={row.expanded}
              className="size-5"
            />
          ) : (
            <CategoryFolderIcon
              category={row.id}
              icon={{ glyph: "folder", palette: "silver" }}
              badge={false}
              className="size-5"
            />
          )
        }
      />
    );
  }

  // Folded, the pane is a rail of icons: the same views and categories, one
  // narrow column, so the reader still moves around the list.
  const widths = "w-52 sm:w-60 lg:w-72";
  const railRows = rows.filter((row) => row.kind !== "folder");

  function renderRailRow(row: Row) {
    const selected = isSelected(row);
    return (
      <Tooltip key={row.key} content={row.label} side="right">
        <button
          type="button"
          aria-label={row.label}
          aria-current={selected ? "true" : undefined}
          onClick={() => select(row)}
          className={cn(
            "grid size-8 shrink-0 place-items-center rounded-chrome transition-colors focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none",
            selected
              ? "bg-chrome-menu-active text-chrome-title-text"
              : "text-chrome-menu-text hover:bg-chrome-menu-hover",
          )}
        >
          {row.kind === "view" ? (
            <ViewIcon view={row.id} className="size-5" />
          ) : row.kind === "category" ? (
            <CategoryFolderIcon
              category={row.id}
              icon={row.icon}
              className="size-5"
            />
          ) : null}
        </button>
      </Tooltip>
    );
  }

  return (
    <div
      className={cn(
        "shrink-0 overflow-hidden rounded-lg transition-[width] duration-200 ease-out motion-reduce:transition-none",
        collapsed ? "w-11" : widths,
      )}
    >
    <nav
      id={CATEGORIES_PANE_ID}
      aria-label="Categories"
      data-shortcut-section="categories"
      className={cn(
        "flex h-full flex-col overflow-hidden bg-chrome-panel",
        collapsed ? "w-11" : widths,
      )}
    >
      <div
        className={
          collapsed
            ? "flex h-9 shrink-0 items-center justify-center"
            : "flex h-9 shrink-0 items-center justify-between pl-2.5 pr-1.5"
        }
      >
        <span
          className={cn(
            "flex min-w-0 items-center gap-1.5 text-chrome-micro font-medium tracking-wide text-chrome-muted",
            collapsed && "hidden",
          )}
        >
          <CategoryFolderIcon
            category="General"
            open
            className="size-4 shrink-0"
          />
          <span className="truncate">Categories</span>
        </span>
        <div className="flex shrink-0 items-center gap-0.5">
          {collapsed ? (
            <PaneButton
              label="Show categories"
              expanded={false}
              onClick={onToggleCollapsed}
            >
              <SidebarGlyph className="size-4" />
            </PaneButton>
          ) : (
            <>
              <PaneButton
                label="Add category"
                onClick={() => setEditing({ name: "new", focus: "name" })}
              >
                <PlusGlyph className="size-3.5" />
              </PaneButton>
              <PaneButton
                label="Hide categories"
                expanded
                onClick={onToggleCollapsed}
              >
                <SidebarGlyph className="size-4" />
              </PaneButton>
            </>
          )}
        </div>
      </div>

      {collapsed ? (
        <div className="scrollbar-none flex min-h-0 flex-1 flex-col items-center gap-0.5 overflow-y-auto px-1.5 py-2">
          {railRows.map(renderRailRow)}
        </div>
      ) : (
        <div className="scrollbar-none min-h-0 flex-1 overflow-y-auto px-1.5 py-2">
          <SectionLabel>Downloads</SectionLabel>
          <ul className="flex flex-col gap-0.5">{viewRows.map(renderRow)}</ul>

          <SectionLabel className="mt-3">Categories</SectionLabel>
          <ul className="flex flex-col gap-0.5">{treeRows.map(renderRow)}</ul>
        </div>
      )}

      {menu ? (
        <CategoryContextMenu
          target={menu.target}
          removable={menu.target.id !== OTHER_CATEGORY}
          at={menu.at}
          onOpen={() => {
            const target = menu.target;
            if (target.kind === "folder" && target.path) {
              setFolder(target.id, target.path);
            } else {
              setFilter(target.id);
            }
          }}
          onOpenFolder={(path) => {
            void openPath(path).catch((failure: unknown) =>
              reportError(describeError(failure)),
            );
          }}
          onSelectAll={() => {
            const target = menu.target;
            selectByFilter(target.id, target.path ?? null);
          }}
          onAddCategory={() => setEditing({ name: "new", focus: "name" })}
          onEdit={(itemFocus) => {
            if (menu.target.kind === "category") {
              setEditing({ name: menu.target.id, focus: itemFocus });
            }
          }}
          onRemove={() => setRemoving(menu.target.id)}
          onClose={() => setMenu(null)}
        />
      ) : null}

      {editorOpen ? (
        <CategoryEditorDialog
          open
          category={editingCategory}
          focus={editing?.focus}
          onClose={() => setEditing(null)}
        />
      ) : null}

      {removingCategory ? (
        <RemoveCategoryDialog
          open
          category={removingCategory}
          onClose={() => setRemoving(null)}
        />
      ) : null}
    </nav>
    </div>
  );
}

interface PaneButtonProps {
  /** Both the tooltip and the screen-reader name, so they cannot disagree. */
  label: string;
  /** Set only on the button that folds the pane. */
  expanded?: boolean;
  onClick?: () => void;
  children: ReactNode;
}

/** A small header control of the pane, the size the add button already had. */
function PaneButton({ label, expanded, onClick, children }: PaneButtonProps) {
  return (
    <Tooltip content={label} side="bottom">
      <button
        type="button"
        aria-label={label}
        aria-expanded={expanded}
        aria-controls={expanded === undefined ? undefined : CATEGORIES_PANE_ID}
        onClick={onClick}
        className="grid size-6 shrink-0 place-items-center rounded-chrome text-chrome-muted hover:bg-chrome-menu-hover hover:text-chrome-menu-text focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none"
      >
        {children}
      </button>
    </Tooltip>
  );
}

function SectionLabel({
  children,
  className,
}: {
  children: string;
  className?: string;
}) {
  return (
    <p
      className={cn(
        "flex items-center gap-2 px-2 pb-1.5 text-chrome-caption font-medium text-chrome-muted",
        className,
      )}
    >
      {children}
    </p>
  );
}

/** Where the menu of a category opens when the keyboard asked for it. */
function menuSpot(element: HTMLElement): { x: number; y: number } {
  const box = element.getBoundingClientRect();
  return { x: box.left, y: box.bottom };
}
