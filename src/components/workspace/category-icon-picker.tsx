import { useState } from "react";

import { CategoryFolderIcon } from "@/components/icons/desktop-icons";
import { DisclosureGlyph } from "@/components/icons/ui-icons";
import { Tooltip } from "@/components/ui/tooltip";
import { CategoryColorPicker } from "@/components/workspace/category-color-picker";
import {
  CATEGORY_GLYPHS,
  CATEGORY_GLYPH_IDS,
  CATEGORY_PALETTES,
  suggestedCategoryGlyphs,
  type CategoryGlyphId,
  type CategoryIcon,
} from "@/lib/category-icons";
import { cn } from "@/lib/utils";

interface CategoryIconPickerProps {
  /** The category whose icon is being chosen, so the preview reads like the tree. */
  category: string;
  value: CategoryIcon;
  onChange: (icon: CategoryIcon) => void;
  disabled?: boolean;
  /** Where a context menu wants the keyboard to start. */
  focus?: "icon" | "color";
}

/**
 * Folder appearance: a live preview, the drawings that suit this category and
 * the full set one click away. The drawing and colour stay ids, so a saved
 * preference cannot inject artwork and the theme keeps its paint.
 */
export function CategoryIconPicker({
  category,
  value,
  onChange,
  disabled = false,
  focus,
}: CategoryIconPickerProps) {
  const [more, setMore] = useState(false);
  const suggested = suggestedCategoryGlyphs(category);
  const description = value.color ? "Custom" : CATEGORY_PALETTES[value.palette].label;

  function tile(glyph: CategoryGlyphId, first = false) {
    const picked = value.glyph === glyph;
    return (
      <Tooltip key={glyph} content={CATEGORY_GLYPHS[glyph]} side="top">
        <button
          type="button"
          aria-label={CATEGORY_GLYPHS[glyph]}
          aria-pressed={picked}
          data-autofocus={first && focus === "icon" ? true : undefined}
          disabled={disabled}
          onClick={() => onChange({ ...value, glyph })}
          className={cn(
            "grid size-10 place-items-center rounded-chrome transition-colors focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none disabled:cursor-default disabled:opacity-50",
            picked ? "bg-chrome-menu-active" : "hover:bg-chrome-menu-hover",
          )}
        >
          <CategoryFolderIcon
            category={category || "Other"}
            icon={{ ...value, glyph }}
            className="size-8"
          />
        </button>
      </Tooltip>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3 py-1">
        <CategoryFolderIcon
          category={category || "Other"}
          icon={value}
          className="size-10 shrink-0"
        />
        <div className="min-w-0">
          <p className="text-xs text-chrome-title-text">Folder preview</p>
          <p className="truncate text-chrome-micro text-chrome-muted">
            {CATEGORY_GLYPHS[value.glyph]} · {description}
          </p>
        </div>
      </div>

      <div>
        <span className="mb-1.5 block text-xs text-chrome-muted">
          Suggested icons
        </span>
        <div
          role="group"
          aria-label="Suggested icon shapes"
          className="flex flex-wrap gap-1.5"
        >
          {suggested.map((glyph, index) => tile(glyph, index === 0))}
        </div>
      </div>

      <div>
        <button
          type="button"
          aria-expanded={more}
          disabled={disabled}
          onClick={() => setMore((open) => !open)}
          className="flex items-center gap-1.5 rounded-chrome text-xs text-chrome-muted transition-colors hover:text-chrome-menu-text focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:outline-none disabled:cursor-default disabled:opacity-50"
        >
          <DisclosureGlyph
            className={cn(
              "size-3 transition-transform duration-150 motion-reduce:transition-none",
              more && "rotate-90",
            )}
          />
          More icons
        </button>
        {more ? (
          <div
            role="group"
            aria-label="All icon shapes"
            className="mt-2 grid grid-cols-8 gap-1"
          >
            {CATEGORY_GLYPH_IDS.map((glyph) => tile(glyph))}
          </div>
        ) : null}
      </div>

      <CategoryColorPicker
        value={value}
        onChange={onChange}
        disabled={disabled}
        focusColor={focus === "color"}
      />
    </div>
  );
}
