import { useEffect, useRef, useState } from "react";

import { CheckGlyph } from "@/components/icons/ui-icons";
import { SelectionCheckbox } from "@/components/workspace/selection-checkbox";
import { formatSize } from "@/lib/downloads";
import type { QualityRow } from "@/lib/media";

const ROW =
  "flex w-full items-center gap-2 rounded-chrome px-2.5 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none disabled:cursor-default disabled:opacity-45";
const CHECK_ROW =
  "flex w-full shrink-0 cursor-pointer items-center gap-2 rounded-chrome px-2.5 py-2 text-left transition-colors hover:bg-chrome-popup-hover";

/** Rows added per click. A long gallery never mounts all of its thumbnails. */
const PAGE_SIZE = 12;

function rowClass(selected: boolean): string {
  return `${ROW} ${
    selected
      ? "bg-chrome-menu-active text-chrome-menu-text"
      : "text-chrome-menu-text hover:bg-chrome-popup-hover"
  }`;
}

/** The tick, the name, the note and the size: one row of either list. */
function RowBody({
  row,
  selected,
  check = true,
}: {
  row: QualityRow;
  selected: boolean;
  check?: boolean;
}) {
  const [broken, setBroken] = useState(false);
  const size = row.size === null ? null : formatSize(row.size);
  return (
    <>
      {row.preview && !broken ? (
        <img
          src={row.preview}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
          className="size-8 shrink-0 rounded-chrome border border-chrome-line object-cover"
        />
      ) : row.preview ? (
        <span
          aria-hidden="true"
          className="size-8 shrink-0 rounded-chrome border border-chrome-line bg-chrome-canvas"
        />
      ) : null}
      {check ? (
        <CheckGlyph
          className={`size-3.5 shrink-0 ${selected ? "opacity-100" : "opacity-0"}`}
        />
      ) : null}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-xs">{row.label}</span>
        {row.note ? (
          <span className="truncate text-chrome-micro text-chrome-muted">
            {row.note}
          </span>
        ) : null}
      </span>
      {size ? (
        <span className="shrink-0 text-chrome-micro tabular-nums text-chrome-muted">
          {size}
        </span>
      ) : null}
    </>
  );
}

interface FormatListProps {
  rows: QualityRow[];
  value: string | null;
  onSelect: (id: string) => void;
  /** Enter starts the selected row; the button in the footer does the same. */
  onActivate: (id: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
}

/**
 * The quality rows, as one ARIA listbox.
 *
 * A native `<select>` cannot show a size beside a name or a note under it, and
 * it draws its own popup outside the theme. This is the listbox pattern the
 * dialog lists use, with roving focus: arrows move, Enter starts, Space only
 * selects, Home and End jump.
 */
export function FormatList({
  rows,
  value,
  onSelect,
  onActivate,
  disabled = false,
  autoFocus = false,
}: FormatListProps) {
  const [active, setActive] = useState(0);
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    const index = rows.findIndex((row) => row.id === value);
    setActive(index >= 0 ? index : 0);
  }, [rows, value]);

  useEffect(() => {
    if (autoFocus && rows.length) {
      buttons.current[Math.min(active, rows.length - 1)]?.focus();
    }
    // Only the first ready render takes the focus; later polls must not steal
    // it from a reader who moved on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFocus, rows.length]);

  function move(next: number) {
    if (!rows.length) {
      return;
    }
    const index = (next + rows.length) % rows.length;
    setActive(index);
    onSelect(rows[index].id);
    buttons.current[index]?.focus();
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (!rows.length) {
      return;
    }
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        move(active + 1);
        break;
      case "ArrowUp":
        event.preventDefault();
        move(active - 1);
        break;
      case "Home":
        event.preventDefault();
        move(0);
        break;
      case "End":
        event.preventDefault();
        move(rows.length - 1);
        break;
      case "Enter":
        event.preventDefault();
        onActivate(rows[active].id);
        break;
      case " ":
        event.preventDefault();
        onSelect(rows[active].id);
        break;
      default:
        break;
    }
  }

  return (
    <div
      role="listbox"
      aria-label="Quality"
      aria-activedescendant={rows.length ? `quality-${active}` : undefined}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto"
    >
      {rows.map((row, index) => {
        const selected = row.id === value;
        const size = row.size === null ? null : formatSize(row.size);
        return (
          <button
            key={`${row.kind}-${row.id}`}
            id={`quality-${index}`}
            ref={(node) => {
              buttons.current[index] = node;
            }}
            type="button"
            role="option"
            aria-selected={selected}
            aria-label={`${row.label}${row.note ? `, ${row.note}` : ""}${size ? `, ${size}` : ""}`}
            tabIndex={index === active ? 0 : -1}
            disabled={disabled}
            onClick={() => {
              setActive(index);
              onSelect(row.id);
            }}
            onFocus={() => setActive(index)}
            className={rowClass(selected)}
          >
            <RowBody row={row} selected={selected} />
          </button>
        );
      })}
    </div>
  );
}

interface FormatCheckListProps {
  label: string;
  rows: QualityRow[];
  values: string[];
  onToggle: (id: string) => void;
  disabled?: boolean;
}

/**
 * The same rows for a page that names several files.
 *
 * A real checkbox per row: the box says whether that one file will be taken,
 * and the whole row is its label, so a click anywhere on it toggles it. The
 * qualities stay a listbox because exactly one of them is chosen; here many
 * can be, so a listbox would only mimic the native control it hides.
 */
export function FormatCheckList({
  label,
  rows,
  values,
  onToggle,
  disabled = false,
}: FormatCheckListProps) {
  const [page, setPage] = useState({ signature: "", count: PAGE_SIZE });
  // A new page of rows starts at its first rows again; the count for the old
  // list is not carried over to a different address.
  const signature = `${rows.length}:${rows[0]?.id ?? ""}:${rows[rows.length - 1]?.id ?? ""}`;
  const visible = page.signature === signature ? page.count : PAGE_SIZE;
  const shown = rows.slice(0, visible);
  const more = rows.length - visible;

  return (
    <fieldset disabled={disabled} className="m-0 flex min-h-0 min-w-0 flex-1 flex-col border-0 p-0">
      <legend className="sr-only">{label}</legend>
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden rounded-chrome bg-chrome-panel p-1">
        <div className="flex flex-col gap-0.5">
          {shown.map((row) => {
            const selected = values.includes(row.id);
            const size = row.size === null ? null : formatSize(row.size);
            const name = `${row.label}${row.note ? `, ${row.note}` : ""}${size ? `, ${size}` : ""}`;
            return (
              <label
                key={row.id}
                className={`${CHECK_ROW} ${disabled ? "cursor-default opacity-45" : ""} ${selected ? "bg-chrome-menu-active text-chrome-menu-text" : "text-chrome-menu-text"}`}
              >
                <SelectionCheckbox
                  checked={selected}
                  label={name}
                  onToggle={() => onToggle(row.id)}
                />
                <RowBody row={row} selected={selected} check={false} />
              </label>
            );
          })}
        </div>
        {more > 0 ? (
          <button
            type="button"
            onClick={() =>
              setPage({ signature, count: visible + PAGE_SIZE })
            }
            className="m-1 rounded-chrome px-2 py-1.5 text-chrome-micro text-chrome-muted transition-colors hover:bg-chrome-popup-hover hover:text-chrome-menu-text focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:outline-none"
          >
            Show {Math.min(PAGE_SIZE, more)} more · {more} left
          </button>
        ) : null}
      </div>
    </fieldset>
  );
}
