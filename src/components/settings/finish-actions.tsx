import { useEffect, useRef, useState } from "react";

import { TextInput } from "@/components/settings/fields";
import { SettingRow } from "@/components/settings/settings-page";
import { ListBox } from "@/components/ui/listbox";
import { describeError } from "@/lib/errors";
import {
  finishSettings,
  setFinishSettings,
  type FinishSettings,
} from "@/lib/ipc-tools";

const OPTIONS: { value: FinishSettings["action"]; label: string }[] = [
  { value: "none", label: "Do nothing" },
  { value: "exit", label: "Close B Download Manager" },
  { value: "sleep", label: "Put the computer to sleep" },
  { value: "hibernate", label: "Hibernate the computer" },
  { value: "shutdown", label: "Shut down the computer" },
  { value: "run", label: "Run a command" },
];

/**
 * "When all downloads finish": the rows inside the Downloads page. The
 * backend watches completions, so the choice is saved as soon as it changes.
 */
export function FinishActions() {
  const [action, setAction] = useState<FinishSettings["action"]>("none");
  const [command, setCommand] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const loaded = useRef(false);

  useEffect(() => {
    let active = true;
    finishSettings()
      .then((value) => {
        if (active) {
          setAction(value.action);
          setCommand(value.command);
        }
      })
      .catch(() => {
        // The default "Do nothing" stays when the engine cannot answer.
      })
      .finally(() => {
        loaded.current = true;
      });
    return () => {
      active = false;
    };
  }, []);

  async function save(
    nextAction: FinishSettings["action"],
    nextCommand: string,
  ) {
    setError(null);
    setNotice(null);
    try {
      const saved = await setFinishSettings(nextAction, nextCommand);
      setAction(saved.action);
      setCommand(saved.command);
      setNotice("Saved.");
    } catch (failure) {
      setError(describeError(failure));
    }
  }

  function choose(next: FinishSettings["action"]) {
    setAction(next);
    if (next === "run" && !command.trim()) {
      // The backend wants a command before it can save "run".
      setNotice("Enter a command, then leave the field to save it.");
      return;
    }
    void save(next, command);
  }

  return (
    <>
      <SettingRow settingId="setting-finish-action" label="When all downloads finish">
        <div className="w-56">
          <ListBox
            label="When all downloads finish"
            value={action}
            options={OPTIONS}
            onChange={(value) => choose(value as FinishSettings["action"])}
          />
        </div>
      </SettingRow>
      {action === "run" ? (
        <SettingRow
          settingId="setting-finish-command"
          stacked
          label="Command to run"
          htmlFor="finish-command"
        >
          <TextInput
            id="finish-command"
            mono
            value={command}
            placeholder='powershell -File "C:\\Scripts\\done.ps1"'
            onChange={(value) => {
              setCommand(value);
              setError(null);
              setNotice(null);
            }}
            onBlur={() => {
              if (loaded.current) {
                void save("run", command);
              }
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void save("run", command);
              }
            }}
          />
          <p className="mt-1.5 text-chrome-micro leading-4 text-chrome-muted">
            Runs after the last active download completes. The command runs in
            the background, so a mistake in it cannot stop the downloads.
          </p>
        </SettingRow>
      ) : null}
      <p className="pb-2 text-chrome-micro leading-4 text-chrome-muted">
        {action === "shutdown"
          ? "A shutdown waits 30 seconds so it can be cancelled. On Windows, run shutdown /a in a terminal to cancel it."
          : action === "run" || action === "none"
            ? "Applies when no other download is running or waiting in the queue."
            : "Runs only when no other download is running or waiting in the queue."}
      </p>
      {error ? (
        <p role="alert" className="pb-2 text-chrome-micro text-chrome-error">
          {error}
        </p>
      ) : notice ? (
        <p role="status" className="pb-2 text-chrome-micro text-chrome-muted">
          {notice}
        </p>
      ) : null}
    </>
  );
}
