import { Tooltip } from "@/components/ui/tooltip";
import {
  CATEGORY_PALETTE_IDS,
  CATEGORY_PALETTES,
  DEFAULT_CUSTOM_COLOR,
  type CategoryIcon,
} from "@/lib/category-icons";
import { cn } from "@/lib/utils";

interface CategoryColorPickerProps {
  value: CategoryIcon;
  onChange: (icon: CategoryIcon) => void;
  disabled?: boolean;
  /** Put the keyboard in the custom colour control when a menu asked for it. */
  focusColor?: boolean;
}

/** The colour plate of a folder: six theme palettes and one colour of the user's own. */
export function CategoryColorPicker({
  value,
  onChange,
  disabled = false,
  focusColor = false,
}: CategoryColorPickerProps) {
  const custom = Boolean(value.color);
  return (
    <div>
      <span className="mb-1.5 block text-xs text-chrome-muted">
        Folder colour
      </span>
      <div
        role="group"
        aria-label="Folder colour"
        className="flex flex-wrap items-center gap-1.5"
      >
        {CATEGORY_PALETTE_IDS.map((id) => {
          const palette = CATEGORY_PALETTES[id];
          const picked = !custom && value.palette === id;
          return (
            <Tooltip key={id} content={palette.label} side="top">
              <button
                type="button"
                aria-label={palette.label}
                aria-pressed={picked}
                disabled={disabled}
                onClick={() =>
                  onChange({ ...value, palette: id, color: undefined })
                }
                className={cn(
                  "grid size-7 place-items-center rounded-chrome transition-colors focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none disabled:cursor-default disabled:opacity-50",
                  picked ? "bg-chrome-menu-active" : "hover:bg-chrome-menu-hover",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-4 rounded-[4px]",
                    picked &&
                      "ring-2 ring-chrome-focus ring-offset-1 ring-offset-chrome-popup",
                  )}
                  style={{ backgroundColor: `var(${palette.base})` }}
                />
              </button>
            </Tooltip>
          );
        })}

        <Tooltip content="Custom colour" side="top">
          <label
            className={cn(
              "relative grid size-7 cursor-pointer place-items-center rounded-chrome transition-colors focus-within:ring-2 focus-within:ring-chrome-focus focus-within:ring-inset",
              custom ? "bg-chrome-menu-active" : "hover:bg-chrome-menu-hover",
              disabled && "cursor-default opacity-50",
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "size-4 rounded-[4px]",
                custom &&
                  "ring-2 ring-chrome-focus ring-offset-1 ring-offset-chrome-popup",
              )}
              style={{
                background:
                  value.color ??
                  "conic-gradient(from 0deg, var(--icon-red), var(--icon-amber), var(--icon-green), var(--icon-blue), var(--icon-red))",
              }}
            />
            <input
              type="color"
              aria-label="Custom colour"
              data-autofocus={focusColor ? true : undefined}
              disabled={disabled}
              value={value.color ?? DEFAULT_CUSTOM_COLOR}
              onChange={(event) =>
                onChange({ ...value, color: event.target.value })
              }
              className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-default"
            />
          </label>
        </Tooltip>

        <span className="ml-auto pr-1 text-chrome-micro text-chrome-muted">
          {custom ? "Custom" : CATEGORY_PALETTES[value.palette].label}
        </span>
      </div>
    </div>
  );
}
