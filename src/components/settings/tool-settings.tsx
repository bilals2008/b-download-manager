import { useEffect, useState } from "react";

import { TextInput } from "@/components/settings/fields";
import { SettingsButton } from "@/components/settings/settings-button";
import { SettingRow } from "@/components/settings/settings-page";
import { Switch } from "@/components/ui/switch";
import { copyText } from "@/lib/clipboard";
import { describeError } from "@/lib/errors";
import {
  remoteInfo,
  remoteNewToken,
  setRemoteAccess,
  type RemoteInfo,
} from "@/lib/ipc-tools";
import {
  exportBackup,
  exportLinks,
  importBackup,
  importLinks,
} from "@/lib/portability";
import { useDownloads } from "@/state/download-store";

/**
 * Phone remote control: a switch, the local addresses and the pairing token.
 * The rows live on the Advanced page.
 */
export function RemoteControl() {
  const [info, setInfo] = useState<RemoteInfo | null>(null);
  const [port, setPort] = useState("27580");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    remoteInfo()
      .then((value) => {
        if (active) {
          setInfo(value);
          setPort(String(value.port));
        }
      })
      .catch(() => {
        // The section stays off when the backend cannot answer.
      });
    return () => {
      active = false;
    };
  }, []);

  async function change(enabled: boolean, portValue?: number) {
    if (busy) {
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const next = await setRemoteAccess(enabled, portValue);
      setInfo(next);
      setPort(String(next.port));
      setNotice(
        next.running
          ? "The remote page is on."
          : enabled
            ? ""
            : "The remote page is off.",
      );
    } catch (failure) {
      setError(describeError(failure));
      try {
        setInfo(await remoteInfo());
      } catch {
        // Leave the last answer on screen.
      }
    } finally {
      setBusy(false);
    }
  }

  function applyPort() {
    const value = Number(port.trim());
    if (!Number.isInteger(value) || value < 1024 || value > 65535) {
      setError("Use a port between 1024 and 65535.");
      return;
    }
    void change(true, value);
  }

  async function newToken() {
    if (busy) {
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const next = await remoteNewToken();
      setInfo(next);
      setNotice("New token made. Old links and signed-in phones stop at once.");
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setBusy(false);
    }
  }

  async function copy(value: string, label: string) {
    if (await copyText(value)) {
      setNotice(`${label} copied.`);
      setError(null);
    } else {
      setError(`${label} could not be copied.`);
    }
  }

  const on = info?.enabled ?? false;

  return (
    <>
      <SettingRow settingId="setting-remote" label="Control downloads from a phone">
        <Switch
          label="Control downloads from a phone"
          checked={on}
          disabled={busy || info === null}
          onChange={(next) => void change(next)}
        />
      </SettingRow>
      <p className="pb-2 text-chrome-micro leading-4 text-chrome-muted">
        {info?.running
          ? "The page is on. Open one of these addresses on a phone or tablet on the same network. Only local-network devices can connect, and every device must pair first."
          : on
            ? "Starting the remote page…"
            : "Off by default. When it is on, a phone on the same network must pair with the token before it can see the list or control downloads."}
      </p>
      {on && info ? (
        <>
          <SettingRow settingId="setting-remote-port" label="Port">
            <div className="flex items-center gap-2">
              <div className="w-24">
                <TextInput
                  id="remote-port"
                  value={port}
                  disabled={busy}
                  onChange={(value) => setPort(value.replace(/[^0-9]/g, ""))}
                />
              </div>
              <SettingsButton disabled={busy} onClick={applyPort}>
                Apply
              </SettingsButton>
            </div>
          </SettingRow>
          {info.urls.length > 0 ? (
            <SettingRow settingId="setting-remote-address" stacked label="Open on your phone">
              <div className="flex flex-col gap-1.5">
                {info.urls.map((url) => (
                  <div key={url} className="flex items-center gap-2">
                    <p className="min-w-0 flex-1 font-mono text-chrome-micro break-all text-chrome-menu-text">
                      {url}
                    </p>
                    <SettingsButton onClick={() => void copy(url, "Pairing link")}>
                      Copy
                    </SettingsButton>
                  </div>
                ))}
              </div>
            </SettingRow>
          ) : (
            <p className="pb-2 text-chrome-micro text-chrome-muted">
              The page is not listening yet. Pick another port if this one is busy.
            </p>
          )}
          <SettingRow settingId="setting-remote-token" label="Pairing token">
            <div className="flex flex-wrap items-center justify-end gap-2">
              <span className="font-mono text-chrome-micro break-all text-chrome-menu-text">
                {info.token}
              </span>
              <SettingsButton
                disabled={busy}
                onClick={() => void copy(info.token, "Token")}
              >
                Copy
              </SettingsButton>
              <SettingsButton disabled={busy} onClick={() => void newToken()}>
                New token
              </SettingsButton>
            </div>
          </SettingRow>
          <p className="pb-2 text-chrome-micro leading-4 text-chrome-muted">
            {info.sessions > 0
              ? `${info.sessions} ${info.sessions === 1 ? "device is" : "devices are"} signed in now. `
              : "No device is signed in now. "}
            Keep the token private. The link in the address bar never carries
            the token, and a signed-in phone expires after 30 minutes without
            use. A new token signs out every phone at once. Turn the switch off
            when you do not need it.
          </p>
        </>
      ) : null}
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

/**
 * Backup and restore for settings and feeds, and a plain text list of links.
 * The rows live on the Advanced page and the Tasks menu has the same actions.
 */
export function BackupTools() {
  const { reload } = useDownloads();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function run(key: string, task: () => Promise<string | null>, after?: () => void) {
    if (busy) {
      return;
    }
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      const message = await task();
      if (message) {
        setNotice(message);
      }
      after?.();
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <SettingRow settingId="setting-backup" label="Back up settings">
        <SettingsButton
          disabled={busy !== null}
          onClick={() => void run("backup-out", exportBackup)}
        >
          {busy === "backup-out" ? "Saving…" : "Save backup…"}
        </SettingsButton>
      </SettingRow>
      <SettingRow settingId="setting-restore" label="Restore settings">
        <SettingsButton
          disabled={busy !== null}
          onClick={() => void run("backup-in", importBackup)}
        >
          {busy === "backup-in" ? "Reading…" : "Open backup…"}
        </SettingsButton>
      </SettingRow>
      <p className="pb-2 text-chrome-micro leading-4 text-chrome-muted">
        A backup holds the settings, smart rules, categories and RSS feeds. It
        does not hold the download list or stop active downloads. The window
        reloads after a restore.
      </p>
      <SettingRow settingId="setting-links-export" label="Export download links">
        <SettingsButton
          disabled={busy !== null}
          onClick={() => void run("links-out", exportLinks)}
        >
          {busy === "links-out" ? "Saving…" : "Save link list…"}
        </SettingsButton>
      </SettingRow>
      <SettingRow settingId="setting-links-import" label="Import download links">
        <SettingsButton
          disabled={busy !== null}
          onClick={() =>
            void run(
              "links-in",
              importLinks,
              () => reload(),
            )
          }
        >
          {busy === "links-in" ? "Reading…" : "Add links from a file…"}
        </SettingsButton>
      </SettingRow>
      <p className="pb-2 text-chrome-micro leading-4 text-chrome-muted">
        A link list holds one address per line. New links join the queue; links
        already in the list are skipped.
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
