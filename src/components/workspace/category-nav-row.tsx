import type { KeyboardEvent, ReactNode } from "react";

import { DisclosureGlyph } from "@/components/icons/ui-icons";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

interface CategoryNavRowProps {
  kind: "view" | "category" | "folder";
  label: string;
  /** The full path of a save folder; too long for the row, so it is a tooltip. */
  hint: string | null;
  count: number;
  selected: boolean;
  icon: ReactNode;
  tabIndex: number;
  buttonRef: (node: HTMLButtonElement | null) => void;
  onFocus: () => void;
  onSelect: () => void;
  onMenu: (at: { x: number; y: number }) => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
  /** Only real child folders get a disclosure control. */
  hasChildren?: boolean;
  expanded?: boolean;
  onToggle?: () => void;
}

/**
 * One row of the navigation tree. The disclosure is its own control, so
 * opening a folder never changes the download filter with it — the way a
 * Windows explorer row behaves.
 */
export function CategoryNavRow({
  kind,
  label,
  hint,
  count,
  selected,
  icon,
  tabIndex,
  buttonRef,
  onFocus,
  onSelect,
  onMenu,
  onKeyDown,
  hasChildren = false,
  expanded = false,
  onToggle,
}: CategoryNavRowProps) {
  const button = (
    <button
      ref={buttonRef}
      type="button"
      data-nav-kind={kind}
      aria-current={selected ? "true" : undefined}
      tabIndex={tabIndex}
      onClick={onSelect}
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu({ x: event.clientX, y: event.clientY });
      }}
      onFocus={onFocus}
      onKeyDown={onKeyDown}
      className={cn(
        "flex h-8 min-w-0 flex-1 items-center gap-2 rounded-chrome pr-2 text-left text-xs transition-colors duration-100 focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none",
        selected
          ? "bg-chrome-menu-active text-chrome-title-text"
          : "text-chrome-menu-text hover:bg-chrome-menu-hover active:bg-chrome-toolbar-active",
      )}
    >
      <span className="grid size-5 shrink-0 place-items-center">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span
        className={cn(
          "shrink-0 text-chrome-micro tabular-nums",
          selected
            ? "text-chrome-title-text"
            : "text-chrome-muted group-hover:text-chrome-menu-text",
        )}
      >
        {count}
      </span>
    </button>
  );

  return (
    <li
      className={cn(
        "group flex items-center",
        kind === "folder" &&
          "animate-details-in pl-3 motion-reduce:animate-none",
      )}
    >
      {kind === "folder" ? null : hasChildren ? (
        <button
          type="button"
          aria-label={`${expanded ? "Collapse" : "Expand"} ${label}`}
          aria-expanded={expanded}
          onClick={onToggle}
          className="grid size-4 shrink-0 place-items-center rounded-chrome text-chrome-muted transition-colors hover:text-chrome-menu-text focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:outline-none"
        >
          <DisclosureGlyph
            className={cn(
              "size-3 transition-transform duration-150 ease-out motion-reduce:transition-none",
              expanded && "rotate-90",
            )}
          />
        </button>
      ) : (
        <span className="size-4 shrink-0" aria-hidden="true" />
      )}
      {hint ? (
        <Tooltip content={hint} side="bottom" className="flex min-w-0 flex-1">
          {button}
        </Tooltip>
      ) : (
        button
      )}
    </li>
  );
}
