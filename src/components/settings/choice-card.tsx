import type { ReactNode } from "react";

import { CheckGlyph } from "@/components/icons/ui-icons";
import { cn } from "@/lib/utils";

/**
 * One choice drawn as a card: a picture of what it does, its name, and a tick
 * when it is the one running. Themes, fonts and weights all use it, so the
 * appearance page offers every option the same way.
 */
export function ChoiceCard({
  label,
  hint,
  selected,
  onSelect,
  children,
}: {
  label: string;
  hint?: string;
  selected: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        "flex flex-col gap-1.5 rounded-md p-1.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:outline-none",
        selected ? "bg-chrome-menu-active" : "hover:bg-chrome-menu-hover",
      )}
    >
      <span
        className={cn(
          "block rounded-sm p-px",
          selected ? "ring-2 ring-chrome-focus" : "ring-1 ring-chrome-line",
        )}
      >
        {children}
      </span>
      <span className="flex min-w-0 items-center gap-1 px-0.5">
        <span className="truncate text-xs text-chrome-title-text">{label}</span>
        {hint ? (
          <span className="truncate text-chrome-caption text-chrome-muted">
            {hint}
          </span>
        ) : null}
        {selected ? (
          <CheckGlyph className="ml-auto size-3 shrink-0 text-chrome-focus" />
        ) : null}
      </span>
    </button>
  );
}

/** A named run of cards, laid out three to a line. */
export function ChoiceGroup({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-2">
      <p className="text-chrome-caption font-medium text-chrome-muted">
        {label}
      </p>
      <div className="grid grid-cols-3 gap-2">{children}</div>
    </div>
  );
}
