import { useEffect, useMemo, useState } from "react";

import { SearchGlyph } from "@/components/icons/ui-icons";
import type { ShellCommand } from "@/components/shell/commands";
import { Dialog } from "@/components/ui/dialog";
import {
  searchPalette,
  type PaletteDownload,
  type PaletteItem,
} from "@/lib/command-palette";
import { commandShortcutLabel } from "@/lib/shortcuts";

interface CommandPaletteProps {
  downloads: readonly PaletteDownload[];
  /** Run a command from the menu set. */
  onCommand: (command: ShellCommand) => void;
  /** Jump to a download in the list. */
  onOpenDownload: (id: number) => void;
  onClose: () => void;
}

/**
 * A keyboard-first launcher over every main command and the downloads already
 * in the list. Ctrl+K opens it, typing narrows the rows, and Enter runs the
 * highlighted row.
 */
export function CommandPalette({
  downloads,
  onCommand,
  onOpenDownload,
  onClose,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const items = useMemo(
    () => searchPalette(query, downloads),
    [query, downloads],
  );
  const safeActive =
    items.length === 0 ? -1 : Math.min(active, items.length - 1);

  useEffect(() => {
    if (safeActive < 0) {
      return;
    }
    document
      .getElementById(`palette-item-${safeActive}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [safeActive]);

  function choose(item: PaletteItem) {
    if (item.kind === "command") {
      onCommand(item.command);
    } else {
      onOpenDownload(item.downloadId);
    }
  }

  function step(delta: number) {
    if (items.length === 0) {
      return;
    }
    setActive((current) => {
      const from = Math.min(current, items.length - 1);
      return (from + delta + items.length) % items.length;
    });
  }

  return (
    <Dialog
      open
      title="Command palette"
      onClose={onClose}
      className="w-[min(34rem,calc(100vw-2rem))]"
      headerClassName="py-2.5 pr-2 pl-4"
      bodyClassName="flex min-h-0 flex-col px-0 pb-0"
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-chrome-line px-4 py-2">
        <SearchGlyph className="size-4 shrink-0 text-chrome-muted" />
        <input
          data-autofocus
          type="text"
          value={query}
          role="combobox"
          aria-expanded="true"
          aria-controls="command-palette-list"
          aria-activedescendant={
            safeActive >= 0 ? `palette-item-${safeActive}` : undefined
          }
          aria-label="Search commands and downloads"
          placeholder="Type a command or a file name…"
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              step(1);
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              step(-1);
            } else if (event.key === "Enter") {
              event.preventDefault();
              const item = items[safeActive];
              if (item) {
                choose(item);
              }
            } else if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              onClose();
            }
          }}
          className="h-7 min-w-0 flex-1 bg-transparent text-sm text-chrome-menu-text placeholder:text-chrome-muted focus-visible:outline-none"
        />
      </div>

      <ul
        id="command-palette-list"
        role="listbox"
        aria-label="Command palette results"
        className="max-h-[min(24rem,55vh)] min-h-0 flex-1 overflow-y-auto scrollbar-thin px-1.5 py-1.5"
      >
        {items.length === 0 ? (
          <li
            role="presentation"
            className="px-3 py-8 text-center text-xs text-chrome-muted"
          >
            No command or download matches “{query.trim()}”.
          </li>
        ) : (
          items.map((item, index) => {
            const previous = index > 0 ? items[index - 1] : null;
            const newGroup = !previous || previous.kind !== item.kind;
            const shortcut =
              item.kind === "command"
                ? commandShortcutLabel(item.command)
                : null;
            return (
              <li key={item.key} role="presentation">
                {newGroup ? (
                  <p className="px-2.5 pt-2 pb-1 text-chrome-caption font-medium tracking-wide text-chrome-muted uppercase">
                    {item.kind === "command" ? "Commands" : "Downloads"}
                  </p>
                ) : null}
                <button
                  id={`palette-item-${index}`}
                  type="button"
                  role="option"
                  aria-selected={index === safeActive}
                  tabIndex={-1}
                  onPointerEnter={() => setActive(index)}
                  onClick={() => choose(item)}
                  className={
                    "flex w-full items-center gap-3 rounded-chrome px-2.5 py-1.5 text-left transition-colors focus-visible:outline-none " +
                    (index === safeActive
                      ? "bg-chrome-menu-active"
                      : "hover:bg-chrome-menu-hover")
                  }
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs text-chrome-menu-text">
                      {item.label}
                    </span>
                    <span className="mt-0.5 block truncate text-chrome-micro text-chrome-muted">
                      {item.hint}
                    </span>
                  </span>
                  {shortcut ? (
                    <span
                      aria-hidden="true"
                      className="shrink-0 text-chrome-micro tabular-nums text-chrome-muted"
                    >
                      {shortcut}
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })
        )}
      </ul>

      <div className="flex shrink-0 items-center justify-between gap-3 border-t border-chrome-line px-4 py-2 text-chrome-micro text-chrome-muted">
        <span>↑ ↓ to move</span>
        <span>Enter to run · Esc to close</span>
      </div>
    </Dialog>
  );
}
