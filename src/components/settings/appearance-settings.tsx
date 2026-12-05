import { ChoiceCard, ChoiceGroup } from "@/components/settings/choice-card";
import { Section, SettingsPage } from "@/components/settings/settings-page";
import { ThemePicker } from "@/components/settings/theme-picker";
import { FONT_OPTIONS, WEIGHT_OPTIONS } from "@/lib/fonts";
import type { Settings } from "@/lib/settings";

interface AppearanceSettingsProps {
  settings: Settings;
  onChange: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
}

export function AppearanceSettings({
  settings,
  onChange,
}: AppearanceSettingsProps) {
  return (
    <SettingsPage page="appearance">
      <Section title="Theme">
        <div
          id="setting-theme"
          tabIndex={-1}
          data-setting-row=""
          className="py-2.5 focus:outline-none"
        >
          <ThemePicker
            value={settings.theme}
            onChange={(theme) => onChange("theme", theme)}
          />
        </div>
      </Section>

      <Section title="Typography">
        <div
          id="setting-font"
          tabIndex={-1}
          data-setting-row=""
          className="py-2.5 focus:outline-none"
        >
          <ChoiceGroup label="Font">
            {FONT_OPTIONS.map((option) => (
              <ChoiceCard
                key={option.value}
                label={option.label}
                selected={settings.uiFont === option.value}
                onSelect={() => onChange("uiFont", option.value)}
              >
                {/* The card is drawn in the face it names: `data-font` sets
                    the stack on this element, not just on the root. */}
                <span
                  data-font={option.value}
                  aria-hidden="true"
                  className="flex h-9 items-center justify-center bg-background font-sans text-base text-foreground"
                >
                  Aa
                </span>
              </ChoiceCard>
            ))}
          </ChoiceGroup>
        </div>

        <div
          id="setting-weight"
          tabIndex={-1}
          data-setting-row=""
          className="py-2.5 focus:outline-none"
        >
          <ChoiceGroup label="Weight">
            {WEIGHT_OPTIONS.map((option) => (
              <ChoiceCard
                key={option.value}
                label={option.label}
                selected={settings.uiWeight === option.value}
                onSelect={() => onChange("uiWeight", option.value)}
              >
                <span
                  data-weight={option.value}
                  aria-hidden="true"
                  className="flex h-9 items-center justify-center bg-background text-base font-normal text-foreground"
                >
                  Aa
                </span>
              </ChoiceCard>
            ))}
          </ChoiceGroup>
        </div>
      </Section>

    </SettingsPage>
  );
}
