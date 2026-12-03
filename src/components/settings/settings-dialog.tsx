import { useEffect, useRef, useState } from "react";

import { AdvancedSettings } from "@/components/settings/advanced-settings";
import { AboutSettings } from "@/components/settings/about-settings";
import { AppearanceSettings } from "@/components/settings/appearance-settings";
import { BrowserSettings } from "@/components/settings/browser-settings";
import { ConnectionsSettings } from "@/components/settings/connections-settings";
import { DownloadsSettings } from "@/components/settings/downloads-settings";
import { DebridSettings } from "@/components/settings/debrid-settings";

import { TorrentSettings } from "@/components/settings/torrent-settings";
import {
  GeneralSettings,
  type TraySettingsProps,
} from "@/components/settings/general-settings";
import { ProxySettings } from "@/components/settings/proxy-settings";
import { SaveLocationsSettings } from "@/components/settings/save-locations-settings";
import { ShortcutsSettings } from "@/components/settings/shortcuts-settings";
import { TipsSettings } from "@/components/settings/tips-settings";
import {
  ToolbarSettings,
  type ToolbarSettingsProps,
} from "@/components/settings/toolbar-settings";
import { VideoDownloadButtonSettings } from "@/components/settings/video-download-button-settings";
import {
  settingsPageLabelKey,
  type SettingsPageId,
} from "@/components/settings/settings-nav";
import { useT } from "@/i18n";
import { SettingsSidebar } from "@/components/settings/settings-sidebar";
import { SettingsSearch } from "@/components/settings/settings-search";
import type { SettingsCatalogEntry } from "@/components/settings/settings-search-data";
import {
  useSettingReveal,
  type SettingTarget,
} from "@/components/settings/use-setting-reveal";
import { Dialog } from "@/components/ui/dialog";
import { broadcastSettings } from "@/lib/app-events";
import { describeError } from "@/lib/errors";
import { applyFont, applyWeight } from "@/lib/fonts";
import {
  pushCategoryRules,
  setBrowserConnections,
  setBrowserFolder,
  setBrowserPolicy,
  setClipboardCapture,
  setCloseToTray,
  setLaunchOnStartup,
  setMaxConnections,
  setMinimizeToTray,
  setProxy,
  setExtractAfterDone,
  setDeleteArchiveAfterExtract,
  setVerifyAfterDone,
  setShowCompleteDialog,
  setShowProgressOnStart,
  setShowVideoWindowOnStart,
  setSpeedLimit,
  setVideoButtonSettings,
  onBrowserPolicy,
} from "@/lib/ipc";
import {
  hideMiniPanel,
  onMiniPanelVisibility,
  showMiniPanel,
} from "@/lib/ipc-mini";
import {
  cleanCaptureType,
  cleanSite,
  clearLastFolder,
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  syncEngineSettings,
  type Settings,
} from "@/lib/settings";
import { applyTheme } from "@/lib/theme";
import { resetTipCursor } from "@/lib/tips";

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
  /** The page that is open. The shell may open one page straight away. */
  page: SettingsPageId;
  onPageChange: (page: SettingsPageId) => void;
  /** A row to scroll to and flash when the window opens. */
  anchor?: string | null;
  /** Open the latest release notes from the About page. */
  onWhatsNew: () => void;
  /** The toolbar page reads and writes the bar the shell already owns. */
  toolbar: ToolbarSettingsProps;
  /** The General page reads and writes the tray icon the backend owns. */
  tray: TraySettingsProps;
}

/** How long typing settles before the engine hears about it. */
const ENGINE_PUSH_DELAY = 350;

/** The settings that live in the engine, not only in this window. */
const ENGINE_KEYS: readonly (keyof Settings)[] = [
  "proxyUrl",
  "speedLimitEnabled",
  "speedLimitBytes",
  "maxConnections",
  "minimizeToTray",
  "closeToTray",
  "showCompleteDialog",
  "extractAfterDone",
  "deleteArchiveAfterExtract",
  "verifyAfterDone",
  "showProgressOnStart",
  "showVideoWindowOnStart",
  "clipboardCapture",
  "defaultFolder",
  "defaultConnections",
  "browserCapture",
  "captureAsk",
  "captureTypes",
  "skipSites",
];

/**
 * The Settings window. Every change is written as it is made: there is no Save
 * to press and nothing to cancel, which is what makes the appearance previews
 * honest and the engine limits immediate.
 *
 * The engine owns the proxy, the speed cap, the connection ceiling and the
 * browser hand-over rules, so those are pushed to it once typing settles. The
 * startup entry is the one setting the operating system can refuse; its switch
 * follows what the system reports rather than what was asked.
 */
export function SettingsDialog({
  open,
  onClose,
  page,
  onPageChange,
  anchor,
  onWhatsNew,
  toolbar,
  tray,
}: SettingsDialogProps) {
  const t = useT();
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  // A search result asks for one anchor after the page has changed. The hook
  // scrolls it into view, focuses it and flashes it once the page has drawn.
  const [settingTarget, setSettingTarget] = useState<SettingTarget | null>(null);
  useSettingReveal(settingTarget);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const pushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Two changes can land in the same tick (a switch and the value it turns
  // on). The ref carries the newest object so the second one builds on the
  // first instead of overwriting it with the render it started from.
  const latest = useRef(settings);
  latest.current = settings;

  // The floating panel can be closed from its own title bar while this window
  // is open. Its switch follows the backend, and the saved cache follows the
  // switch, without disturbing any other setting being edited here.
  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    void onMiniPanelVisibility((open) => {
      if (!active || latest.current.miniPanel === open) return;
      const next = { ...latest.current, miniPanel: open };
      latest.current = next;
      setSettings(next);
      saveSettings(next);
    })
      .then((stop) => {
        if (active) {
          unlisten = stop;
        } else {
          stop();
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }
    let active = true;
    const adopt = (saved: Settings) => {
      if (!active) return;
      latest.current = saved;
      setSettings(saved);
      // The bridge serves the button appearance to the extension, so push
      // what is saved so open tabs pick it up without reloading.
      void setVideoButtonSettings({
        style: saved.videoButtonStyle,
        label: saved.videoButtonLabel,
        hover: saved.videoButtonHover,
      }).catch(() => {});
      setError(null);
      setNotice(null);
    };
    // The engine's file is the owner of the browser rules, the folders and
    // the limits. The extension's options page may have changed them since
    // this window started, so open on the file rather than the local cache.
    void syncEngineSettings()
      .then((synced) => adopt(synced ?? loadSettings()))
      .catch(() => adopt(loadSettings()));
    // A menu row that names one setting opens the window on it, so the row
    // is not just on the page but in front of the reader.
    if (anchor) {
      setSettingTarget({ anchor });
    }
    return () => {
      active = false;
    };
  }, [open, anchor]);

  // The extension can change the capture rules while this window is open.
  // Its answer is what the app already stored, so the page follows it without
  // waiting for a restart. A local change that is still being pushed owns the
  // newer state and keeps the event from overwriting it.
  useEffect(() => {
    if (!open) {
      return;
    }
    let active = true;
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    void onBrowserPolicy((policy) => {
      if (!active || pushTimer.current) return;
      const next: Settings = {
        ...latest.current,
        browserCapture: policy.capture === true,
        captureAsk: policy.ask === true,
        captureTypes: policy.types.map(cleanCaptureType).filter(Boolean),
        skipSites: policy.skipSites.map(cleanSite).filter(Boolean),
      };
      latest.current = next;
      setSettings(next);
      saveSettings(next);
      broadcastSettings();
    })
      .then((off) => {
        if (cancelled) off();
        else unlisten = off;
      })
      .catch(() => {
        // An older backend does not emit this event; the file is still read
        // the next time this window opens.
      });
    return () => {
      active = false;
      cancelled = true;
      unlisten?.();
    };
  }, [open]);

  useEffect(
    () => () => {
      if (pushTimer.current) {
        clearTimeout(pushTimer.current);
      }
    },
    [],
  );

  function openSetting(entry: SettingsCatalogEntry) {
    onPageChange(entry.page);
    setSettingTarget({ anchor: entry.id });
  }

  function scheduleEngine(next: Settings) {
    if (pushTimer.current) {
      clearTimeout(pushTimer.current);
    }
    pushTimer.current = setTimeout(() => {
      pushTimer.current = null;
      void applyEngine(next)
        .then(() => setError(null))
        .catch((failure: unknown) => setError(describeError(failure)));
    }, ENGINE_PUSH_DELAY);
  }

  function update<K extends keyof Settings>(key: K, value: Settings[K]) {
    let next = { ...latest.current, [key]: value };
    // Turning the cap on with no number yet is a cap of zero, which means no
    // cap to the engine. Start at a usable one instead.
    if (
      key === "speedLimitEnabled" &&
      next.speedLimitEnabled &&
      next.speedLimitBytes === 0
    ) {
      next = { ...next, speedLimitBytes: 1024 * 1024 };
    }

    latest.current = next;
    setSettings(next);
    saveSettings(next);
    setNotice(null);
    // Every window reads the saved preferences: the progress window follows
    // the appearance and the speed limit, the completion window the
    // appearance. The main window applies its own change below without
    // waiting for the round trip.
    broadcastSettings();

    if (key === "theme") {
      applyTheme(next.theme);
    } else if (key === "uiFont") {
      applyFont(next.uiFont);
    } else if (key === "uiWeight") {
      applyWeight(next.uiWeight);
    }

    if (key === "launchOnStartup") {
      void applyStartup(next.launchOnStartup);
      return;
    }
    // The bridge serves the button appearance to the extension. Push it at
    // once so an open tab picks up a change without reloading; the setting
    // was already saved above.
    if (
      key === "videoButtonStyle" ||
      key === "videoButtonLabel" ||
      key === "videoButtonHover"
    ) {
      void setVideoButtonSettings({
        style: next.videoButtonStyle,
        label: next.videoButtonLabel,
        hover: next.videoButtonHover,
      }).catch((failure: unknown) =>
        setError(describeError(failure)),
      );
    }
    if (key === "miniPanel") {
      void (next.miniPanel ? showMiniPanel() : hideMiniPanel()).catch(
        (failure: unknown) => setError(describeError(failure)),
      );
    }
    if (!ENGINE_KEYS.includes(key)) {
      return;
    }
    // A close choice has to be on disk before the next click on the close
    // button, which can arrive well inside the typing delay. It is one small
    // write, so it does not wait for the rest of the settings.
    if (key === "minimizeToTray" || key === "closeToTray") {
      const push =
        key === "minimizeToTray"
          ? setMinimizeToTray(Boolean(value))
          : setCloseToTray(Boolean(value));
      void push.catch((failure: unknown) =>
        setError(describeError(failure)),
      );
    }
    scheduleEngine(next);
  }

  async function applyStartup(requested: boolean) {
    try {
      const actual = await setLaunchOnStartup(requested);
      if (actual !== requested) {
        correctStartup(
          actual,
          requested
            ? "The system did not keep the startup entry on."
            : "The system kept the startup entry on.",
        );
        return;
      }
      setError(null);
    } catch (failure) {
      correctStartup(
        !requested,
        `The startup entry could not be changed: ${describeError(failure)}`,
      );
    }
  }

  /** Put the switch where the system really is, and say why. */
  function correctStartup(value: boolean, message: string) {
    const corrected = { ...loadSettings(), launchOnStartup: value };
    latest.current = corrected;
    setSettings(corrected);
    saveSettings(corrected);
    setError(message);
  }

  function resetAll() {
    const next: Settings = {
      ...DEFAULT_SETTINGS,
      captureTypes: [],
      skipSites: [],
    };
    latest.current = next;
    setSettings(next);
    saveSettings(next);
    clearLastFolder();
    resetTipCursor();
    applyTheme(next.theme);
    applyFont(next.uiFont);
    applyWeight(next.uiWeight);
    broadcastSettings();
    setError(null);
    setNotice(null);
    onPageChange("general");

    if (pushTimer.current) {
      clearTimeout(pushTimer.current);
      pushTimer.current = null;
    }
    void Promise.allSettled([
      applyEngine(next),
      setLaunchOnStartup(false),
    ]).then((results) => {
      const failed = results.find((result) => result.status === "rejected");
      if (failed?.status === "rejected") {
        setError(describeError(failed.reason));
      } else {
        setNotice("Settings restored to defaults.");
      }
    });
  }

  function body() {
    switch (page) {
      case "general":
        return (
          <GeneralSettings settings={settings} onChange={update} tray={tray} />
        );
      case "appearance":
        return <AppearanceSettings settings={settings} onChange={update} />;
      case "toolbar":
        return <ToolbarSettings {...toolbar} />;
      case "shortcuts":
        return <ShortcutsSettings />;
      case "tips":
        return <TipsSettings settings={settings} onChange={update} />;
      case "downloads":
        return <DownloadsSettings settings={settings} onChange={update} />;
      case "save-locations":
        return <SaveLocationsSettings settings={settings} onChange={update} />;
      case "browser":
        return <BrowserSettings settings={settings} onChange={update} />;
      case "video-download-button":
        return <VideoDownloadButtonSettings settings={settings} onChange={update} />;
      case "connections":
        return <ConnectionsSettings settings={settings} onChange={update} />;
      case "proxy":
        return <ProxySettings settings={settings} onChange={update} />;
      case "debrid":
        return <DebridSettings />;

      case "torrent":
        return <TorrentSettings />;

      case "advanced":
        return (
          <AdvancedSettings
            settings={settings}
            onChange={update}
            onReset={resetAll}
          />
        );
      case "about":
        return (
          <AboutSettings
            settings={settings}
            onChange={update}
            onWhatsNew={onWhatsNew}
          />
        );
    }
  }

  return (
    <Dialog
      open={open}
      title={t("settings.title")}
      onClose={onClose}
      className="h-[min(44rem,calc(100dvh-2rem))] w-[min(58rem,calc(100vw-2rem))] max-w-none border-0 bg-chrome-panel"
      headerClassName="py-2.5 pr-1.5 pl-5"
      tooltips={false}
      bodyClassName="flex min-h-0 flex-1 flex-col gap-0 p-0"
      footerClassName="items-center px-5 py-3"
      footer={
        <>
          {error ? (
            <span role="alert" className="mr-auto text-xs text-chrome-error">
              {error}
            </span>
          ) : (
            <span
              role="status"
              className="mr-auto text-chrome-micro text-chrome-muted"
            >
              {notice ?? "Changes apply as you make them."}
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-chrome bg-chrome-menu-hover px-3 py-1.5 text-xs text-chrome-menu-text transition-colors hover:bg-chrome-menu-active focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none"
          >
            Close
          </button>
        </>
      }
    >
      <div className="flex min-h-0 w-full flex-1">
        <SettingsSidebar page={page} onSelect={onPageChange} />
        <SettingsSearch page={page} onNavigate={openSetting}>
          <div
            role="region"
            aria-label={`${t(settingsPageLabelKey(page))} settings`}
            className="min-h-full"
          >
            {body()}
          </div>
        </SettingsSearch>
      </div>
    </Dialog>
  );
}

/**
 * Push every engine-owned preference. They run together so a refused proxy
 * does not keep the connection limit or the tray switch from being applied.
 */
async function applyEngine(next: Settings): Promise<void> {
  const results = await Promise.allSettled([
    setProxy(next.proxyUrl),
    setSpeedLimit(next.speedLimitEnabled ? next.speedLimitBytes : 0),
    setMaxConnections(next.maxConnections),
    setMinimizeToTray(next.minimizeToTray),
    setCloseToTray(next.closeToTray),
    setShowCompleteDialog(next.showCompleteDialog),
    setExtractAfterDone(next.extractAfterDone),
    setDeleteArchiveAfterExtract(next.deleteArchiveAfterExtract),
    setVerifyAfterDone(next.verifyAfterDone),
    setShowProgressOnStart(next.showProgressOnStart),
    setShowVideoWindowOnStart(next.showVideoWindowOnStart),
    setClipboardCapture(next.clipboardCapture),
    setBrowserFolder(next.defaultFolder),
    // The category folders decide where a start writes, so the engine needs
    // them before the next download begins.
    pushCategoryRules(),
    setBrowserConnections(next.defaultConnections),
    setBrowserPolicy({
      capture: next.browserCapture,
      ask: next.captureAsk,
      types: next.captureTypes,
      skipSites: next.skipSites,
    }),
  ]);
  const failed = results.find((result) => result.status === "rejected");
  if (failed?.status === "rejected") {
    throw failed.reason;
  }
}
