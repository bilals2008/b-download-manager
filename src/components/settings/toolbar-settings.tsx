import { useId, useState } from "react";

import { CheckGlyph } from "@/components/icons/ui-icons";
import { SettingsButton } from "@/components/settings/settings-button";
import {
  Section,
  SettingRow,
  SettingsPage,
} from "@/components/settings/settings-page";
import { ToolbarPackIcon } from "@/components/shell/toolbar-icon";
import { Switch } from "@/components/ui/switch";
import type { ToolbarSize } from "@/lib/settings";
import type { ToolbarPack } from "@/lib/toolbar-packs";
import { describeToolbarPackError } from "@/lib/toolbar-packs-api";
import type { ToolbarCommand, ToolbarToken } from "@/lib/toolbars";
import { cn } from "@/lib/utils";

export interface ToolbarSettingsProps {
  /** The pack in use. */
  pack: ToolbarPack;
  /** Every bar the reader can switch to, built in and installed. */
  packs: readonly ToolbarPack[];
  /** The buttons of the active pack, in order. */
  layout: readonly ToolbarToken[];
  size: ToolbarSize;
  showLabels: boolean;
  onSelectPack: (id: string) => void;
  onSize: (size: ToolbarSize) => void;
  onShowLabels: (show: boolean) => void;
  onCustomize: () => void;
  onManage: () => void;
  /** Remove a pack the reader installed. Built-in styles are never offered it. */
  onRemovePack?: (id: string) => Promise<void>;
}

/** The drawings that name a style in the list, one colourful, one alerting. */
const SAMPLE: readonly ToolbarCommand[] = ["add-download", "stop", "options"];

/**
 * The Toolbar page of the options window.
 *
 * The style list, the size switch and the label switch write the same state
 * the bar reads, so every change lands at once. Customize and Manage open the
 * same two dialogs the View menu opens.
 */
export function ToolbarSettings({
  pack,
  packs,
  size,
  showLabels,
  onSelectPack,
  onSize,
  onShowLabels,
  onCustomize,
  onManage,
  onRemovePack,
}: ToolbarSettingsProps) {
  const radioName = useId();
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // A pack the reader added can leave from here as well as from the toolbars
  // window. The row asks once, because the file is deleted rather than hidden.
  async function removePack(id: string) {
    if (!onRemovePack) {
      return;
    }
    setBusyId(id);
    setError(null);
    try {
      await onRemovePack(id);
      setRemoveId(null);
    } catch (failure) {
      setError(describeToolbarPackError(failure).message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <SettingsPage page="toolbar">
      <Section id="setting-toolbar-style" title="Style">
        {/* A fieldset keeps its own min-content width; without this the long
            descriptions push the page sideways and the dialog grows a bar. */}
        <fieldset className="flex min-w-0 flex-col">
          <legend className="sr-only">Toolbar style</legend>
          {packs.map((choice) => {
            const active = choice.id === pack.id;
            const removable = !choice.builtin && onRemovePack !== undefined;
            return (
              <div
                key={choice.id}
                className={cn(
                  "flex min-w-0 items-center gap-2 rounded-chrome px-2 py-2 transition-colors",
                  active ? "bg-chrome-menu-active" : "hover:bg-chrome-menu-hover",
                )}
              >
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-chrome focus-within:ring-2 focus-within:ring-chrome-focus focus-within:ring-inset">
                  <input
                    type="radio"
                    name={radioName}
                    value={choice.id}
                    aria-label={choice.name}
                    checked={active}
                    onChange={() => onSelectPack(choice.id)}
                    className="sr-only"
                  />
                  <span
                    aria-hidden="true"
                    className="flex w-16 shrink-0 items-center gap-0.5"
                  >
                    {SAMPLE.map((command) => (
                      <ToolbarPackIcon
                        key={command}
                        command={command}
                        pack={choice}
                        className="size-5"
                      />
                    ))}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs text-chrome-title-text">
                      {choice.name}
                    </span>
                    <span className="block truncate text-chrome-micro text-chrome-muted">
                      {choice.description}
                    </span>
                  </span>
                  <CheckGlyph
                    className={cn(
                      "size-3.5 shrink-0 text-chrome-focus",
                      active ? "opacity-100" : "opacity-0",
                    )}
                  />
                </label>
                {removable ? (
                  removeId === choice.id ? (
                    <span className="flex shrink-0 items-center gap-1.5">
                      <SettingsButton
                        onClick={() => setRemoveId(null)}
                        disabled={busyId !== null}
                      >
                        Keep
                      </SettingsButton>
                      <SettingsButton
                        tone="danger"
                        aria-label={`Remove ${choice.name}`}
                        onClick={() => void removePack(choice.id)}
                        disabled={busyId !== null}
                      >
                        Remove
                      </SettingsButton>
                    </span>
                  ) : (
                    <SettingsButton
                      aria-label={`Remove ${choice.name}`}
                      onClick={() => {
                        setRemoveId(choice.id);
                        setError(null);
                      }}
                      disabled={busyId !== null}
                    >
                      Remove
                    </SettingsButton>
                  )
                ) : null}
              </div>
            );
          })}
        </fieldset>
        {error ? (
          <p
            role="alert"
            className="mt-2 rounded-chrome bg-chrome-danger px-2.5 py-2 text-xs text-chrome-danger-text"
          >
            {error}
          </p>
        ) : null}
      </Section>

      <Section title="Size and labels">
        <SettingRow
          settingId="setting-toolbar-size"
          label="Large buttons"
        >
          <Switch
            label="Large buttons"
            checked={size === "large"}
            onChange={(large) => onSize(large ? "large" : "small")}
          />
        </SettingRow>
        <SettingRow
          settingId="setting-toolbar-labels"
          label="Show text labels"
        >
          <Switch
            label="Show text labels"
            checked={showLabels}
            onChange={onShowLabels}
          />
        </SettingRow>
      </Section>

      <Section title="Buttons">
        <SettingRow
          settingId="setting-toolbar-buttons"
          label="Customize buttons"
        >
          <SettingsButton aria-haspopup="dialog" onClick={onCustomize}>
            Customize...
          </SettingsButton>
        </SettingRow>
        <SettingRow
          settingId="setting-toolbar-manage"
          label="More toolbars"
        >
          <SettingsButton aria-haspopup="dialog" onClick={onManage}>
            Manage toolbars...
          </SettingsButton>
        </SettingRow>
      </Section>
    </SettingsPage>
  );
}
