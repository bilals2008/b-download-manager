import { useEffect, useRef, useState } from "react";

import { ListBox } from "@/components/ui/listbox";
import { SettingsButton } from "@/components/settings/settings-button";
import { Switch } from "@/components/ui/switch";
import {
  Section,
  SettingRow,
  SettingsPage,
} from "@/components/settings/settings-page";
import { Tooltip } from "@/components/ui/tooltip";
import { BackupTools, RemoteControl } from "@/components/settings/tool-settings";
import { copyText } from "@/lib/clipboard";
import { describeError, isDesktop } from "@/lib/errors";
import { appPaths, openPath, type AppPaths } from "@/lib/ipc";
import { mcpOptions, setMcpOption, type McpOptions } from "@/lib/ipc-mcp";
import { MCP_PROMPT } from "@/lib/mcp-prompt";
import { DIALOG_SIZES, type DialogSize, type Settings } from "@/lib/settings";

interface AdvancedSettingsProps {
  settings: Settings;
  onChange: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
  /** Restore every preference, after the second click. */
  onReset: () => void;
}

/** What an assistant may do, once the door is open. */
const MCP_PERMISSIONS: { option: keyof McpOptions; label: string }[] = [
  { option: "add", label: "Start a new download" },
  { option: "control", label: "Pause and resume a download" },
  { option: "remove", label: "Remove a download from the list" },
  { option: "delete", label: "Delete a finished file from disk" },
];

/**
 * Advanced: where the application keeps its data, the door an AI assistant
 * comes through, and a guarded reset.
 */
export function AdvancedSettings({
  settings,
  onChange,
  onReset,
}: AdvancedSettingsProps) {
  const [paths, setPaths] = useState<AppPaths | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [armed, setArmed] = useState(false);
  const [assistants, setAssistants] = useState<McpOptions | null>(null);
  // "Copied" is a short confirmation, not a page state. The timer is kept so a
  // second press restarts it instead of stacking two.
  const [copied, setCopied] = useState<"" | "Copied" | "Not copied">("");
  const copiedTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!isDesktop()) {
      return;
    }
    let active = true;
    void mcpOptions()
      .then((answer) => {
        if (active) {
          setAssistants(answer);
        }
      })
      .catch(() => {
        // Every switch stays off when the engine cannot say.
      });
    return () => {
      active = false;
    };
  }, []);

  /** Put the setup note on the clipboard, ready to paste into any assistant. */
  function copyPrompt() {
    void copyText(MCP_PROMPT).then((ok) => {
      setCopied(ok ? "Copied" : "Not copied");
      window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopied(""), 2000);
    });
  }

  function toggleAssistants(option: keyof McpOptions, on: boolean) {
    setAssistants((current) => (current ? { ...current, [option]: on } : current));
    void setMcpOption(option, on)
      .then(setAssistants)
      .catch((failure: unknown) => {
        setProblem(describeError(failure));
        void mcpOptions().then(setAssistants).catch(() => undefined);
      });
  }

  useEffect(() => {
    let active = true;
    if (!isDesktop()) {
      setProblem("Folders can only be opened in the desktop app.");
      return;
    }
    appPaths()
      .then((answer) => {
        if (active) {
          setPaths(answer);
        }
      })
      .catch((failure: unknown) => {
        if (active) {
          setProblem(describeError(failure));
        }
      });
    return () => {
      active = false;
    };
  }, []);

  function reveal(path: string | undefined) {
    if (!path) {
      return;
    }
    void openPath(path).catch((failure: unknown) =>
      setProblem(describeError(failure)),
    );
  }

  return (
    <SettingsPage page="advanced">
      <Section title="Application data">
        <SettingRow
          settingId="setting-data-folder"
          stacked
          label="Data folder"
        >
          <div className="flex items-center gap-2">
            <Tooltip
              content={paths?.dataDir ?? "Reading the folder…"}
              side="top"
              className="block min-w-0 flex-1"
            >
              <p className="truncate font-mono text-chrome-micro text-chrome-menu-text">
                {paths?.dataDir ?? "Reading the folder…"}
              </p>
            </Tooltip>
            <SettingsButton
              onClick={() => reveal(paths?.dataDir)}
              disabled={!paths}
            >
              Open
            </SettingsButton>
          </div>
        </SettingRow>
        <SettingRow
          settingId="setting-staging-folder"
          stacked
          label="Temporary files"
        >
          <div className="flex items-center gap-2">
            <Tooltip
              content={paths?.stagingDir ?? "Reading the folder…"}
              side="top"
              className="block min-w-0 flex-1"
            >
              <p className="truncate font-mono text-chrome-micro text-chrome-menu-text">
                {paths?.stagingDir ?? "Reading the folder…"}
              </p>
            </Tooltip>
            <SettingsButton
              onClick={() => reveal(paths?.stagingDir)}
              disabled={!paths}
            >
              Open
            </SettingsButton>
          </div>
        </SettingRow>
        <SettingRow
          settingId="setting-log"
          stacked
          label="Log"
        >
          <div className="flex items-center gap-2">
            <Tooltip
              content={paths?.logPath ?? "Reading the log…"}
              side="top"
              className="block min-w-0 flex-1"
            >
              <p className="truncate font-mono text-chrome-micro text-chrome-menu-text">
                {paths?.logPath ?? "Reading the log…"}
              </p>
            </Tooltip>
            <SettingsButton
              onClick={() => reveal(paths?.logPath)}
              disabled={!paths}
            >
              Open
            </SettingsButton>
          </div>
        </SettingRow>
        {problem ? (
          <p role="alert" className="text-chrome-micro text-chrome-error">
            {problem}
          </p>
        ) : null}
      </Section>

      <Section title="Add URL dialog">
        <SettingRow settingId="setting-dialog-size" label="Dialog size">
          <div className="w-52">
            <ListBox
              label="Dialog size"
              value={settings.dialogSize}
              onChange={(value) => onChange("dialogSize", value as DialogSize)}
              options={DIALOG_SIZES}
            />
          </div>
        </SettingRow>
      </Section>

      <Section title="AI assistants">
        <SettingRow
          settingId="setting-mcp"
          label="Let AI assistants drive this app"
        >
          <Switch
            label="Let AI assistants drive this app"
            checked={assistants?.enabled ?? false}
            onChange={(on) => toggleAssistants("enabled", on)}
          />
        </SettingRow>
        <p className="pt-1 text-chrome-micro leading-4 text-chrome-muted">
          Off by default. An assistant starts the idm-mcp program and sees the
          download list.
        </p>
        <SettingRow
          settingId="setting-mcp-prompt"
          label="Prompt for an AI assistant"
        >
          <div className="flex items-center gap-2">
            <span
              role="status"
              aria-live="polite"
              className="text-chrome-micro text-chrome-muted"
            >
              {copied}
            </span>
            <Tooltip
              content="A short note to paste into any AI assistant. It names the switch, the program and the tools."
              side="top"
            >
              <SettingsButton onClick={copyPrompt}>Copy prompt</SettingsButton>
            </Tooltip>
          </div>
        </SettingRow>
        {MCP_PERMISSIONS.map((permission) => (
          <SettingRow
            key={permission.option}
            settingId={`setting-mcp-${permission.option}`}
            label={permission.label}
          >
            <Switch
              label={permission.label}
              checked={assistants?.[permission.option] ?? false}
              disabled={!assistants?.enabled}
              onChange={(on) => toggleAssistants(permission.option, on)}
            />
          </SettingRow>
        ))}
      </Section>

      <Section title="Phone remote control">
        <RemoteControl />
      </Section>

      <Section title="Backup and restore">
        <BackupTools />
      </Section>

      <Section id="setting-reset" title="Reset">
        <p className="pb-2 text-xs leading-5 text-chrome-menu-text">
          Restores every setting on these pages, including the last folder used.
          Downloads and saved files are kept.
        </p>
        {armed ? (
          <div className="flex flex-wrap items-center gap-2">
            <SettingsButton tone="danger" onClick={onReset}>
              Reset everything
            </SettingsButton>
            <SettingsButton onClick={() => setArmed(false)}>Cancel</SettingsButton>
          </div>
        ) : (
          <div>
            <SettingsButton tone="danger" onClick={() => setArmed(true)}>
              Reset settings…
            </SettingsButton>
          </div>
        )}
      </Section>
    </SettingsPage>
  );
}
