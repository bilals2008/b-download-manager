import {
  FolderGlyph,
  InfoGlyph,
  OpenFileGlyph,
  PaletteGlyph,
  RenameGlyph,
  TrashGlyph,
} from "@/components/icons/action-icons";
import { CheckGlyph, PlusGlyph } from "@/components/icons/ui-icons";
import { MenuPopup, type MenuRow } from "@/components/shell/menu-popup";
import type { CategoryName } from "@/lib/downloads";

type CategoryCommand =
  | "open"
  | "open-folder"
  | "select-all"
  | "add-category"
  | "rename"
  | "change-icon"
  | "change-color"
  | "edit-category"
  | "remove-category";

export interface CategoryMenuTarget {
  kind: "view" | "category" | "folder";
  /** The filter this row selects. */
  id: CategoryName;
  /** A folder row also owns the save directory to reveal. */
  path?: string;
}

interface CategoryContextMenuProps {
  target: CategoryMenuTarget;
  /** Other is the fallback every unmatched file lands in, so it stays. */
  removable: boolean;
  at: { x: number; y: number };
  onOpen: () => void;
  onOpenFolder: (path: string) => void;
  onSelectAll: () => void;
  onAddCategory: () => void;
  onEdit: (focus?: "name" | "icon" | "color") => void;
  onRemove: () => void;
  onClose: () => void;
}

/**
 * The menu of a navigation row. Views only get the commands that make sense
 * for a view; save folders get File Explorer, and the category commands stay
 * on the category rows that own them.
 */
export function CategoryContextMenu({
  target,
  removable,
  at,
  onOpen,
  onOpenFolder,
  onSelectAll,
  onAddCategory,
  onEdit,
  onRemove,
  onClose,
}: CategoryContextMenuProps) {
  function choose(command: CategoryCommand) {
    if (command === "open") {
      onOpen();
    } else if (command === "open-folder" && target.path) {
      onOpenFolder(target.path);
    } else if (command === "select-all") {
      onSelectAll();
    } else if (command === "add-category") {
      onAddCategory();
    } else if (command === "rename") {
      onEdit("name");
    } else if (command === "change-icon") {
      onEdit("icon");
    } else if (command === "change-color") {
      onEdit("color");
    } else if (command === "edit-category") {
      onEdit();
    } else if (command === "remove-category") {
      onRemove();
    }
    onClose();
  }

  const rows: MenuRow<CategoryCommand>[] = [
    {
      command: "open",
      label: target.kind === "folder" ? "Open folder" : "Open category",
      icon: <OpenFileGlyph className="size-3.5" />,
    },
  ];
  if (target.path) {
    rows.push({
      command: "open-folder",
      label: "Open folder in File Explorer",
      icon: <FolderGlyph className="size-3.5" />,
    });
  }
  rows.push(
    {
      command: "select-all",
      label: "Select all downloads",
      icon: <CheckGlyph className="size-3.5" />,
    },
    "separator",
    {
      command: "add-category",
      label: "Add category...",
      icon: <PlusGlyph className="size-3.5" />,
    },
  );

  if (target.kind === "category") {
    rows.push(
      {
        command: "rename",
        label: "Rename...",
        icon: <RenameGlyph className="size-3.5" />,
      },
      {
        command: "change-icon",
        label: "Change icon...",
        icon: <PaletteGlyph className="size-3.5" />,
      },
      {
        command: "change-color",
        label: "Change folder colour...",
        icon: <PaletteGlyph className="size-3.5" />,
      },
      {
        command: "edit-category",
        label: "Edit category...",
        icon: <InfoGlyph className="size-3.5" />,
      },
    );
    // Other is the fallback every unmatched file lands in, so it has no remove
    // command at all rather than a greyed one with no reason.
    if (removable) {
      rows.push({
        command: "remove-category",
        label: "Remove category...",
        icon: <TrashGlyph className="size-3.5" />,
        danger: true,
      });
    }
  }

  return (
    <MenuPopup
      id="category-context-menu"
      label="Category actions"
      rows={rows}
      level={0}
      focus="first"
      at={at}
      onChoose={(row) => choose(row.command)}
      onClose={onClose}
    />
  );
}
