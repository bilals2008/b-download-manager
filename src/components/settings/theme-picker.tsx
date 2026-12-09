import {
  ChoiceCard,
  ChoiceGroup,
} from "@/components/settings/choice-card";
import type { ThemePreference } from "@/lib/settings";
import type { ResolvedTheme } from "@/lib/theme";

/** One fixed appearance the picker offers, with the name it goes by. */
interface ThemeChoice {
  value: ResolvedTheme;
  label: string;
}

/*
  The order is the order the page reads: the new pairings first, then the
  appearances the application shipped with. Light and dark are kept apart so a
  reader can stay inside the side they are looking for.
*/
const LIGHT_THEMES: readonly ThemeChoice[] = [
  { value: "light", label: "Light" },
  { value: "arke-orange", label: "Arke Orange" },
  { value: "bloom", label: "Bloom" },
  { value: "porcelain-ember", label: "Porcelain Ember" },
  { value: "arctic-breeze", label: "Arctic Breeze" },
  { value: "sage-linen", label: "Sage & Linen" },
  { value: "slate-ink", label: "Slate Ink" },
  { value: "high-contrast", label: "High Contrast" },
];

const DARK_THEMES: readonly ThemeChoice[] = [
  { value: "dark", label: "Dark" },
  { value: "arke-orange-dark", label: "Arke Orange Dark" },
  { value: "ayu", label: "Ayu Dark" },
  { value: "bloom-dark", label: "Bloom Dark" },
  { value: "obsidian-ember", label: "Obsidian Ember" },
  { value: "midnight-pine", label: "Midnight Pine" },
  { value: "midnight-harbor", label: "Midnight Harbor" },
  { value: "nord-frost", label: "Nord Frost" },
  { value: "slate-ink-dark", label: "Slate Ink Dark" },
  { value: "cyberpunk", label: "Cyberpunk" },
  { value: "volt", label: "Volt" },
  { value: "softblack", label: "Soft Black" },
  { value: "graphite", label: "Graphite" },
  { value: "hive", label: "Hive" },
];

interface ThemePickerProps {
  value: ThemePreference;
  onChange: (theme: ThemePreference) => void;
}

/**
 * The appearances as cards, each drawn with the colours it actually uses.
 *
 * A preview carries `data-theme`, so the theme stylesheets paint it with their
 * own tokens instead of a hand-made swatch: what the card shows is what the
 * window becomes when it is picked.
 */
export function ThemePicker({ value, onChange }: ThemePickerProps) {
  return (
    <div className="flex flex-col gap-4">
      <ChoiceCard
        label="Auto"
        hint="Follows your system"
        selected={value === "auto"}
        onSelect={() => onChange("auto")}
      >
        <AutoPreview />
      </ChoiceCard>

      <ThemeGroup
        label="Light"
        choices={LIGHT_THEMES}
        value={value}
        onChange={onChange}
      />
      <ThemeGroup
        label="Dark"
        choices={DARK_THEMES}
        value={value}
        onChange={onChange}
      />
    </div>
  );
}

function ThemeGroup({
  label,
  choices,
  value,
  onChange,
}: {
  label: string;
  choices: readonly ThemeChoice[];
  value: ThemePreference;
  onChange: (theme: ThemePreference) => void;
}) {
  return (
    <ChoiceGroup label={label}>
      {choices.map((choice) => (
        <ChoiceCard
          key={choice.value}
          label={choice.label}
          selected={value === choice.value}
          onSelect={() => onChange(choice.value)}
        >
          <ThemePreview theme={choice.value} />
        </ChoiceCard>
      ))}
    </ChoiceGroup>
  );
}

/** A miniature window: title bar, a pane, two lines of text and the action. */
function ThemePreview({ theme }: { theme: ResolvedTheme }) {
  return (
    <span
      data-theme={theme}
      aria-hidden="true"
      className="flex h-12 flex-col overflow-hidden rounded-sm bg-background"
    >
      <span className="flex h-3 shrink-0 items-center gap-1 bg-chrome-title px-1.5">
        <span className="size-1 rounded-full bg-primary" />
        <span className="h-0.5 w-4 rounded-full bg-chrome-muted" />
      </span>
      <span className="flex min-h-0 flex-1 gap-1 p-1.5">
        <span className="w-1/4 bg-chrome-panel" />
        <span className="flex min-w-0 flex-1 flex-col justify-center gap-1">
          <span className="h-1 w-3/4 rounded-full bg-foreground" />
          <span className="h-0.5 w-1/2 rounded-full bg-chrome-muted" />
          <span className="h-1 w-full rounded-full bg-primary" />
        </span>
      </span>
    </span>
  );
}

/** Auto has no colours of its own, so it shows the two it can resolve to. */
function AutoPreview() {
  return (
    <span aria-hidden="true" className="flex h-12 overflow-hidden rounded-sm">
      <span
        data-theme="light"
        className="flex w-1/2 items-end bg-background p-1.5"
      >
        <span className="h-1 w-3/4 rounded-full bg-primary" />
      </span>
      <span
        data-theme="dark"
        className="flex w-1/2 items-end bg-background p-1.5"
      >
        <span className="h-1 w-3/4 rounded-full bg-primary" />
      </span>
    </span>
  );
}
