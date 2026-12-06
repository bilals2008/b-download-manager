import { useState, type KeyboardEvent } from "react";

import { CloseGlyph } from "@/components/icons/ui-icons";
import { FIELD } from "@/components/ui/field";
import {
  MAX_CATEGORY_EXTENSIONS,
  cleanCategoryExtension,
  parseCategoryExtensions,
} from "@/lib/categories";
import { cn } from "@/lib/utils";

/** What typing a comma-separated list adds to the chips already accepted. */
export function mergeExtensionDraft(
  chips: string[],
  draft: string,
): { chips: string[]; error: string | null } {
  const tokens = draft
    .split(/[\s,;]+/)
    .map((token) => token.trim())
    .filter(Boolean);
  if (tokens.length === 0) {
    return { chips, error: null };
  }
  const invalid = tokens.filter((token) => !cleanCategoryExtension(token));
  if (invalid.length > 0) {
    return {
      chips,
      error: `Not a file type: ${invalid.join(", ")}. Use letters and digits, without the dot.`,
    };
  }
  const next = [...chips];
  let added = false;
  for (const token of tokens) {
    const extension = cleanCategoryExtension(token);
    if (!next.includes(extension)) {
      next.push(extension);
      added = true;
    }
  }
  if (!added) {
    return { chips, error: "That file type is already listed." };
  }
  if (next.length > MAX_CATEGORY_EXTENSIONS) {
    return { chips, error: `Up to ${MAX_CATEGORY_EXTENSIONS} file types.` };
  }
  return { chips: next, error: null };
}

interface CategoryExtensionsFieldProps {
  /** The accepted types, as the dialog keeps them for persistence. */
  value: string;
  /** The text still being typed, kept by the dialog so submission sees it. */
  draft: string;
  onDraftChange: (draft: string) => void;
  onChange: (value: string) => void;
  disabled?: boolean;
}

/**
 * File types as chips: one extension per chip, with a box for the next one.
 * A comma-separated paste still works, and the dot is optional either way.
 */
export function CategoryExtensionsField({
  value,
  draft,
  onDraftChange,
  onChange,
  disabled = false,
}: CategoryExtensionsFieldProps) {
  const chips = parseCategoryExtensions(value);
  const [error, setError] = useState<string | null>(null);

  function commit() {
    if (!draft.trim()) {
      return;
    }
    const merged = mergeExtensionDraft(chips, draft);
    if (merged.error) {
      setError(merged.error);
      return;
    }
    onChange(merged.chips.join(", "));
    onDraftChange("");
    setError(null);
  }

  function remove(index: number) {
    onChange(chips.filter((_, at) => at !== index).join(", "));
    setError(null);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      commit();
    } else if (event.key === "Backspace" && !draft && chips.length > 0) {
      event.preventDefault();
      remove(chips.length - 1);
    }
  }

  return (
    <div>
      <label htmlFor="category-extensions" className="mb-1.5 block text-xs text-chrome-muted">
        File types
      </label>
      <div
        className={cn(
          FIELD,
          "flex min-h-8 flex-wrap items-center gap-1 py-1",
          error && "border-chrome-error",
        )}
      >
        {chips.map((extension, index) => (
          <span
            key={extension}
            className="inline-flex h-5 items-center gap-0.5 rounded-chrome bg-chrome-menu-hover pl-1.5 pr-0.5 text-chrome-micro text-chrome-menu-text"
          >
            .{extension}
            <button
              type="button"
              aria-label={`Remove ${extension}`}
              disabled={disabled}
              onClick={() => remove(index)}
              className="grid size-4 place-items-center rounded-chrome text-chrome-muted transition-colors hover:text-chrome-menu-text focus-visible:ring-1 focus-visible:ring-chrome-focus focus-visible:outline-none disabled:cursor-default disabled:opacity-50"
            >
              <CloseGlyph className="size-2.5" />
            </button>
          </span>
        ))}
        <input
          id="category-extensions"
          aria-label="Add file types"
          value={draft}
          disabled={disabled}
          placeholder={chips.length > 0 ? "Add" : "pdf, docx, epub"}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => {
            onDraftChange(event.target.value);
            setError(null);
          }}
          onKeyDown={handleKeyDown}
          onBlur={commit}
          className="min-w-[5rem] flex-1 bg-transparent text-xs text-chrome-menu-text outline-none placeholder:text-chrome-muted/70 disabled:cursor-default"
        />
      </div>
      <div className="mt-1.5 flex items-start justify-between gap-2">
        <p
          role={error ? "alert" : undefined}
          className={cn(
            "text-chrome-micro",
            error ? "text-chrome-error" : "text-chrome-muted",
          )}
        >
          {error ??
            `Comma-separated, dot optional, up to ${MAX_CATEGORY_EXTENSIONS}.`}
        </p>
        <span className="shrink-0 text-chrome-micro tabular-nums text-chrome-muted">
          {chips.length}/{MAX_CATEGORY_EXTENSIONS}
        </span>
      </div>
    </div>
  );
}
