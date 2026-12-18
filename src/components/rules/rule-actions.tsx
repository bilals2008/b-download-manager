import { useState, type ReactNode } from "react";

import { FolderGlyph } from "@/components/icons/action-icons";
import { NumberInput, TextInput } from "@/components/settings/fields";
import { SettingsButton } from "@/components/settings/settings-button";
import { ListBox } from "@/components/ui/listbox";
import { Switch } from "@/components/ui/switch";
import type { CategoryDefinition } from "@/lib/categories";
import { describeError, isDesktop } from "@/lib/errors";
import { chooseFolder } from "@/lib/ipc";
import {
  bytesToKbps,
  kbpsToBytes,
  MAX_CONNECTIONS,
  ruleFolderProblem,
  ruleRenameProblem,
  type RuleAction,
} from "@/lib/smart-rules";

const LABEL = "text-xs leading-5 text-chrome-title-text";
const NOTE = "text-chrome-micro leading-4 text-chrome-muted";

function Row({
  label,
  note,
  htmlFor,
  children,
}: {
  label: string;
  note?: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-2">
      <div className="min-w-0">
        {htmlFor ? (
          <label htmlFor={htmlFor} className={LABEL}>
            {label}
          </label>
        ) : (
          <span className={LABEL}>{label}</span>
        )}
        {note ? <p className={NOTE}>{note}</p> : null}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

/** What a matching rule changes about the download. */
export function RuleActions({
  action,
  categories,
  onChange,
}: {
  action: RuleAction;
  categories: readonly CategoryDefinition[];
  onChange: (action: RuleAction) => void;
}) {
  const [browseError, setBrowseError] = useState<string | null>(null);
  const folderProblem = ruleFolderProblem(action.folder);

  async function browse() {
    if (!isDesktop()) {
      setBrowseError("Folders can only be chosen in the desktop app.");
      return;
    }
    try {
      const picked = await chooseFolder(action.folder);
      if (picked) {
        setBrowseError(null);
        onChange({ ...action, folder: picked });
      }
    } catch (failure) {
      setBrowseError(describeError(failure));
    }
  }

  const categoryOptions = [
    { value: "", label: "Detected from the file name" },
    ...categories.map((category) => ({
      value: category.name,
      label: category.name,
    })),
  ];

  return (
    <div className="flex flex-col">
      <div className="flex flex-col py-2">
        <label htmlFor="rule-folder" className={LABEL}>
          Save in folder
        </label>
        <div className="mt-1.5 flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <TextInput
              id="rule-folder"
              mono
              value={action.folder}
              placeholder="Leave empty to keep the folder"
              invalid={folderProblem !== null}
              onChange={(folder) => {
                setBrowseError(null);
                onChange({ ...action, folder });
              }}
            />
          </div>
          <SettingsButton type="button" onClick={() => void browse()}>
            <FolderGlyph className="size-3.5" />
            Browse…
          </SettingsButton>
        </div>
        {folderProblem ? (
          <p className="mt-1.5 text-chrome-micro break-all text-chrome-error">
            {folderProblem}
          </p>
        ) : null}
        {browseError ? (
          <p role="alert" className="mt-1 text-chrome-micro text-chrome-error">
            {browseError}
          </p>
        ) : null}
      </div>

      <Row label="Category">
        <div className="w-52">
          <ListBox
            label="Category"
            value={action.category}
            options={categoryOptions}
            onChange={(category) => onChange({ ...action, category })}
          />
        </div>
      </Row>

      <Row label="Add to the download queue">
        <Switch
          label="Add to the download queue"
          checked={action.queue}
          onChange={(queue) => onChange({ ...action, queue })}
        />
      </Row>

      <Row label="Download speed limit">
        <div className="flex items-center gap-2">
          <NumberInput
            id="rule-speed-limit"
            value={action.speedLimit > 0 ? bytesToKbps(action.speedLimit) : 2048}
            min={16}
            max={1024 * 1024}
            suffix="KB/s"
            disabled={action.speedLimit === 0}
            onChange={(kbps) =>
              onChange({ ...action, speedLimit: kbpsToBytes(kbps) })
            }
          />
          <Switch
            label="Cap this download's speed"
            checked={action.speedLimit > 0}
            onChange={(on) =>
              onChange({
                ...action,
                speedLimit: on ? kbpsToBytes(2048) : 0,
              })
            }
          />
        </div>
      </Row>

      <div className="flex flex-col py-2">
        <label htmlFor="rule-rename" className={LABEL}>
          Rename file <span className={NOTE}>(optional)</span>
        </label>
        <div className="mt-1.5">
          <TextInput
            id="rule-rename"
            mono
            value={action.rename}
            placeholder="{name}-{date}.{ext}"
            invalid={ruleRenameProblem(action.rename) !== null}
            onChange={(rename) => onChange({ ...action, rename })}
          />
        </div>
        <p className={`mt-1.5 ${NOTE}`}>
          Use {'{name}'}, {'{ext}'}, {'{host}'} and {'{date}'}. Leave {"{ext}"}{' '}
          out to keep the original file type; add .{"{ext}"} to choose where it
          goes.
        </p>
        {ruleRenameProblem(action.rename) ? (
          <p className="mt-1 text-chrome-micro text-chrome-error">
            {ruleRenameProblem(action.rename)}
          </p>
        ) : null}
      </div>

      <Row label="Connections (0 = default)">
        <NumberInput
          id="rule-connections"
          value={action.connections}
          min={0}
          max={MAX_CONNECTIONS}
          suffix="connections"
          onChange={(connections) => onChange({ ...action, connections })}
        />
      </Row>
    </div>
  );
}
