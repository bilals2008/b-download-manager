import { useEffect, useMemo, useRef, useState } from "react";

import { ScheduleDialog } from "@/components/queue/schedule-dialog";
import { RulesDialog } from "@/components/rules/rules-dialog";
import { arrangeKey } from "@/components/shell/arrange";
import { SettingsDialog } from "@/components/settings/settings-dialog";
import type { SettingsPageId } from "@/components/settings/settings-nav";
import type { ShellCommand } from "@/components/shell/commands";
import { CustomizeToolbarDialog } from "@/components/shell/customize-toolbar-dialog";
import { ToolbarsDialog } from "@/components/shell/toolbars-dialog";
import { TopBar } from "@/components/shell/top-bar";
import { toolbarState } from "@/components/shell/toolbar-state";
import { UrlListDialog } from "@/components/shell/url-list-dialog";
import { useShellShortcuts } from "@/components/shell/use-shell-shortcuts";
import { cycleSectionFocus } from "@/components/shell/section-focus";
import { TipOfTheDayDialog } from "@/components/tips/tip-of-the-day-dialog";
import { AboutDialog } from "@/components/workspace/about-dialog";
import { AddBatchDialog } from "@/components/workspace/add-batch-dialog";
import { AddDownloadDialog } from "@/components/workspace/add-download-dialog";
import { AddTorrentDialog } from "@/components/workspace/add-torrent-dialog";
import { ClipboardNotice } from "@/components/workspace/clipboard-notice";
import { CloseConfirmDialog } from "@/components/workspace/close-confirm-dialog";
import { UpdateDialog } from "@/components/workspace/update-dialog";
import { UpdateNotice } from "@/components/updates/update-notice";
import { Workspace } from "@/components/workspace/workspace";
import { WhatsNewDialog } from "@/components/whats-new/whats-new-dialog";
import { useWhatsNew } from "@/components/whats-new/use-whats-new";
import { setLanguage } from "@/i18n";
import { APP_HOME_PAGE } from "@/lib/brand";
import { alreadyInList, isWatchableLink } from "@/lib/clipboard-link";
import { describeError, isDesktop } from "@/lib/errors";
import { applyFont } from "@/lib/fonts";
import { openGrabberWindow } from "@/lib/grabber";
import { showTorrentWindow } from "@/lib/ipc-torrent";
import {
  defaultDestination,
  desktopPreferences,
  hideMainWindow,
  onClipboardLink,
  onCloseRequested,
  openPath,
  openUrl,
  quitApp,
  setClipboardCapture,
  setTrayDarkMode,
  setTrayHidden,
  setUrlProtocols,
} from "@/lib/ipc";
import {
  hideMiniPanel,
  miniPanelVisible,
  onMiniPanelVisibility,
  showMiniPanel,
} from "@/lib/ipc-mini";
import { loadSettings, saveSettings } from "@/lib/settings";
import { tellFriend } from "@/lib/invitation";
import { nextTipIndex, saveTipCursor } from "@/lib/tips";
import {
  DEFAULT_TRAY_PREFERENCES,
  normalizeUrlProtocols,
  type TrayPreferences,
  trayPreferencesFrom,
} from "@/lib/tray";
import { defaultToolbarLayoutFor } from "@/lib/toolbar-packs";
import { useToolbars } from "@/state/use-toolbars";
import { useBatchHandoff } from "@/components/workspace/batch-handoff";
import { useTorrentHandoff } from "@/components/workspace/torrent-handoff";
import { runCheck, type UpdateFound } from "@/lib/updates";
import { useDownloads } from "@/state/download-store";
import { useEngineSync } from "@/state/use-engine-sync";

export default function App() {
  const downloads = useDownloads();
  // The bar follows the list: a button whose command cannot act is dimmed
  // instead of quietly doing nothing.
  const toolbarDisabled = useMemo(
    () => toolbarState(downloads.downloads, downloads.selected),
    [downloads.downloads, downloads.selected],
  );
  const [categoriesVisible, setCategoriesVisible] = useState(true);
  // The queue panel is a workspace pane of its own; closed until the reader
  // asks for it, because the download list is the page they came for.
  const [queueVisible, setQueueVisible] = useState(false);
  const [addDownloadOpen, setAddDownloadOpen] = useState(false);
  // Torrents are a job of their own, so they have a dialog of their own.
  const torrent = useTorrentHandoff();
  const batch = useBatchHandoff();
  const [clipboardLink, setClipboardLink] = useState<string | null>(null);
  // A copied link the watch offered, before the reader answered. It is the
  // small notice in the corner, not a window that takes the keyboard.
  const [clipboardOffer, setClipboardOffer] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // The page the options window shows. The menu opens it straight on the
  // schedule, so the queue's rule is one click from Downloads.
  const [settingsPage, setSettingsPage] = useState<SettingsPageId>("general");
  const [settingsAnchor, setSettingsAnchor] = useState<string | null>(null);
  // The scheduler is a window of its own, the way a download manager's is:
  // the rule is edited there, not hunted for inside the options pages.
  const [schedulerOpen, setSchedulerOpen] = useState(false);
  // The smart rules are a manager of their own, reached from Downloads: they
  // decide new starts, not the list, so they do not belong inside Options.
  const [rulesOpen, setRulesOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [updateOpen, setUpdateOpen] = useState(false);
  const [tipsOpen, setTipsOpen] = useState(false);
  const [tipIndex, setTipIndex] = useState(0);
  // A tip is offered once per start, and never while another dialog has the
  // reader's attention.
  const startupTipAsked = useRef(false);
  // A release the startup check found and the reader has not answered yet.
  // It becomes the small notice, never a window that takes the keyboard.
  const [offeredUpdate, setOfferedUpdate] = useState<UpdateFound | null>(null);
  // The count of downloads the backend would interrupt if this window exited.
  // Null when the close button has not asked anything.
  const [closeRequest, setCloseRequest] = useState<number | null>(null);
  // The bar is a pack plus a layout; the hook owns both and the dialogs that
  // edit them, so this file only routes the menu to it.
  const toolbars = useToolbars();
  // The tray choices belong to the backend, which owns the icon and reads them
  // before this window has drawn anything. The menu shows what it saved.
  const [tray, setTray] = useState<TrayPreferences>(DEFAULT_TRAY_PREFERENCES);
  // The floating panel is a window of its own, so the menu follows the
  // backend rather than a local switch: closing it from its own title bar has
  // to uncheck this row too.
  const [miniPanelOpen, setMiniPanelOpen] = useState(false);
  const [urlListOpen, setUrlListOpen] = useState(false);

  // A version's notes are offered once, after the list has loaded and every
  // transfer has stopped. A busy window never loses focus to a popup.
  const activeDownloads = useMemo(
    () => downloads.downloads.filter((item) => item.status === "downloading").length,
    [downloads.downloads],
  );  // A window that is already asking something keeps the corner quiet: the
  // notes go under it, not over it.
  const dialogOpen =
    addDownloadOpen ||
    torrent.open ||
    settingsOpen ||
    schedulerOpen ||
    rulesOpen ||
    aboutOpen ||
    tipsOpen ||
    updateOpen ||
    closeRequest !== null ||
    toolbars.customizeOpen ||
    toolbars.managerOpen ||
    urlListOpen ||
    downloads.conflict !== null ||
    downloads.pendingDelete !== null ||
    Boolean(downloads.browserRequest);
  const whatsNew = useWhatsNew({
    loading: downloads.loading,
    activeDownloads,
    blocked: dialogOpen,
  });

  const toolbarChecks = useMemo<Partial<Record<ShellCommand, boolean>>>(
    () => ({
      "toolbar-large": toolbars.size === "large",
      "toolbar-small": toolbars.size === "small",
      [`toolbar-pack:${toolbars.active.id}`]: true,
      "tray-hidden": tray.hidden,
      "tray-dark-mode": tray.darkMode,
      queue: queueVisible,
      "mini-panel": miniPanelOpen,
    }),
    [toolbars.size, toolbars.active.id, tray, queueVisible, miniPanelOpen],
  );
  // The clipboard listener is subscribed once; the ref carries the current
  // dialog state so a link that arrives mid-edit cannot overwrite the field.
  const addOpenRef = useRef(addDownloadOpen);
  addOpenRef.current = addDownloadOpen;
  // The list a copied link is checked against is the one showing when it
  // arrives, not the one there when the listener was made.
  const listRef = useRef(downloads.downloads);
  listRef.current = downloads.downloads;

  // The keys come from the shortcut registry, so a rebind in Settings takes
  // effect on the next press. They work anywhere in the shell, but not while
  // a menu or a window of its own has the keyboard.
  useShellShortcuts({
    "add-download": () => setAddDownloadOpen(true),
    find: downloads.openFind,
    "find-next": () => downloads.findNext(1),
    "find-previous": () => downloads.findNext(-1),
    "open-downloads-folder": openDownloadsFolder,
    "pause-all": downloads.pauseAll,
    "resume-all": downloads.resumeAll,
    "stop-all": downloads.stopAll,
    "pause-selected": () => downloads.applyToSelection("pause"),
    "resume-selected": () => downloads.applyToSelection("resume"),
    "cancel-selected": () => downloads.applyToSelection("stop"),
    "remove-selected": () => downloads.applyToSelection("delete"),
    "select-all": downloads.selectAll,
    "clear-selection": downloads.clearSelection,
    "start-queue": downloads.startQueue,
    "stop-queue": downloads.stopQueue,
    "open-settings": () => setSettingsOpen(true),
    "cycle-sections": () => cycleSectionFocus(1),
    "cycle-sections-back": () => cycleSectionFocus(-1),
  });

  useEngineSync();

  /** Show the folder new downloads land in, the way Explorer would open it. */
  function openDownloadsFolder() {
    if (!isDesktop()) {
      return;
    }
    void defaultDestination()
      .then((folder) => openPath(folder))
      .catch((failure: unknown) => downloads.reportError(describeError(failure)));
  }

  // The tray choices are kept with the close button's, in the backend's own
  // file: the icon has to be right from the first second, before this page has
  // read anything. The menu opens on what it actually holds.
  useEffect(() => {
    if (!isDesktop()) {
      return;
    }
    void desktopPreferences()
      .then((saved) => setTray(trayPreferencesFrom(saved)))
      .catch(() => {
        // The defaults are what the icon was built with, so showing them while
        // the backend is not answering is not a lie.
      });
  }, []);

  // The panel can be opened from the menu, from Settings, or by the backend
  // restoring it at startup. The backend's event is the one account of what is
  // actually open; the saved setting and the menu both follow it.
  useEffect(() => {
    if (!isDesktop()) {
      return;
    }
    let active = true;
    let unlisten: (() => void) | undefined;
    void miniPanelVisible()
      .then((open) => {
        if (active) setMiniPanelOpen(open);
      })
      .catch(() => {});
    void onMiniPanelVisibility((open) => {
      setMiniPanelOpen(open);
      const current = loadSettings();
      if (current.miniPanel !== open) {
        saveSettings({ ...current, miniPanel: open });
      }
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

  // The one question the reader agreed to on the About page. It runs once the
  // window is up: only a newer release earns the small notice; an answer that
  // is the current version, or one that did not arrive at all, is written
  // down and left quietly there. A release the reader already put off is not
  // offered again; a launch that is introducing this version holds the check
  // back, so two offers cannot open one after the other.
  useEffect(() => {
    if (!isDesktop() || !whatsNew.ready || whatsNew.freshNotes) {
      return;
    }
    const settings = loadSettings();
    if (!settings.updateAutoCheck) {
      return;
    }
    void runCheck().then((outcome) => {
      saveSettings({ ...loadSettings(), lastUpdateCheck: Date.now() });
      if (
        outcome.kind === "found" &&
        outcome.update.version !== settings.dismissedUpdateVersion
      ) {
        setOfferedUpdate(outcome.update);
      }
    });
  }, [whatsNew.ready, whatsNew.freshNotes]);

  // A tip is offered once per start, and never over the add dialog the browser
  // just asked for, or over the notes that explain an update.
  useEffect(() => {
    if (
      !isDesktop() ||
      !whatsNew.ready ||
      whatsNew.freshNotes ||
      startupTipAsked.current
    ) {
      return;
    }
    startupTipAsked.current = true;
    if (!loadSettings().tipsOnStartup || addOpenRef.current) {
      return;
    }
    openTips();
  }, [whatsNew.ready, whatsNew.freshNotes]);

  // A link that the browser extension handed over opens the add dialog with
  // its address already in it.
  useEffect(() => {
    if (downloads.browserRequest) {
      setAddDownloadOpen(true);
      // The reader is already looking at a download; the tip can wait.
      setTipsOpen(false);
    }
  }, [downloads.browserRequest]);

  // The close button asks instead of leaving when downloads are active. The
  // backend has already prevented the native close; this window answers the
  // question, and nothing is stopped until one of the buttons is pressed.
  useEffect(() => {
    if (!isDesktop()) {
      return;
    }
    let dispose: (() => void) | undefined;
    let closed = false;
    void onCloseRequested((active) => setCloseRequest(active)).then((unlisten) => {
      if (closed) {
        unlisten();
      } else {
        dispose = unlisten;
      }
    });
    return () => {
      closed = true;
      dispose?.();
    };
  }, []);

  function keepRunning() {
    setCloseRequest(null);
    void hideMainWindow().catch(() => {
      // The window stays where it is; the close button can ask again.
    });
  }

  function exitAnyway() {
    setCloseRequest(null);
    // The backend pauses the running downloads and writes their resumes
    // before the process ends, so this is not a loss of progress.
    void quitApp();
  }

  // A copied link is offered in the corner, and Add download is what opens the
  // add dialog with its address in it: nothing starts on its own, a link that
  // arrives while the dialog is being filled in does not overwrite the field,
  // and one the list already holds is never offered a second time.
  useEffect(() => {
    if (!isDesktop()) {
      return;
    }
    let dispose: (() => void) | undefined;
    let closed = false;
    void onClipboardLink((url) => {
      if (addOpenRef.current) {
        return;
      }
      if (!isWatchableLink(url) || alreadyInList(listRef.current, url)) {
        return;
      }
      setClipboardOffer(url);
    }).then((unlisten) => {
      if (closed) {
        unlisten();
      } else {
        dispose = unlisten;
      }
    });
    return () => {
      closed = true;
      dispose?.();
    };
  }, []);

  /**
   * Move one tray choice. The backend owns the icon, so the request goes
   * there; the menu shows the choice the row was given.
   */
  function changeTray(next: TrayPreferences, request: () => Promise<unknown>) {
    setTray(next);
    if (!isDesktop()) {
      return;
    }
    void request().catch(() => {
      // The same fall-back every other backend setting uses: the choice stands
      // for this run and the next open reads what is on disk.
    });
  }

  // With no icon there is no way back from a hidden window, so closing the
  // window quits instead. `lifecycle::close_action` already decides that from
  // whether the icon is there.
  function chooseTrayHidden(hidden: boolean) {
    changeTray({ ...tray, hidden }, () => setTrayHidden(hidden));
  }

  function chooseTrayDarkMode(darkMode: boolean) {
    changeTray({ ...tray, darkMode }, () => setTrayDarkMode(darkMode));
  }

  /** The protocols the clipboard watch offers a copied address for. */
  function saveUrlProtocols(protocols: string[]) {
    changeTray(
      { ...tray, urlProtocols: normalizeUrlProtocols(protocols) },
      () => setUrlProtocols(protocols),
    );
  }

  // A copied link seeds one add dialog; closing it must not seed the next one.
  function closeAddDownload() {
    setAddDownloadOpen(false);
    setClipboardLink(null);
  }

  /** Take the offered link into the add dialog, the way Add URL opens. */
  function offerDownload(link: string) {
    setClipboardOffer(null);
    setClipboardLink(link);
    setAddDownloadOpen(true);
  }

  /** Put the offer away; the same address is offered again only when copied. */
  function dismissOffer() {
    setClipboardOffer(null);
  }

  /**
   * Turn the watch off where the link was offered. The saved choice is what the
   * next start reads, so the notice does not come back for it either.
   */
  function stopWatchingClipboard() {
    setClipboardOffer(null);
    saveSettings({ ...loadSettings(), clipboardCapture: false });
    void setClipboardCapture(false).catch(() => {
      // The backend flag is written again from the saved choice on the next
      // start, which is the same fall-back the other desk-side settings use.
    });
  }

  // The face lands at once; the root variable is what every component reads.
  function chooseFont(font: string) {
    saveSettings({ ...loadSettings(), uiFont: font });
    applyFont(font);
  }

  // Browsing from Help also moves the run on, so an open never repeats the
  // tip the reader just closed. The startup tip uses the same step.
  function openTips() {
    setTipIndex(nextTipIndex());
    setTipsOpen(true);
  }

  function changeTip(index: number) {
    setTipIndex(index);
    saveTipCursor(index);
  }

  // Permanent, unlike closing the popup. Settings > Tips turns it back on.
  function disableStartupTips() {
    saveSettings({ ...loadSettings(), tipsOnStartup: false });
    setTipsOpen(false);
  }

  // "Later" is remembered for this release only: a newer version is a new
  // question and earns a new notice.
  function offerLater(version: string) {
    if (!version) {
      return;
    }
    saveSettings({ ...loadSettings(), dismissedUpdateVersion: version });
    setOfferedUpdate(null);
  }

  function handleCommand(command: ShellCommand) {
    if (command.startsWith("font:")) {
      chooseFont(command.slice("font:".length));
      return;
    }

    if (command.startsWith("language:")) {
      const language = command.slice("language:".length);
      if (
        language === "en" ||
        language === "fr" ||
        language === "de" ||
        language === "ar"
      ) {
        setLanguage(language);
      }
      return;
    }

    if (command.startsWith("toolbar-pack:")) {
      toolbars.selectPack(command.slice("toolbar-pack:".length));
      return;
    }

    // The eight Arrange files rows are one question: which order.
    const order = arrangeKey(command);
    if (order) {
      downloads.sortBy(order);
      return;
    }

    switch (command) {
      case "exit":
        void quitApp();
        break;
      case "categories":
        setCategoriesVisible((visible) => !visible);
        break;
      case "queue":
        setQueueVisible((visible) => !visible);
        break;
      case "mini-panel":
        void (miniPanelOpen ? hideMiniPanel() : showMiniPanel()).catch(
          (failure: unknown) => downloads.reportError(describeError(failure)),
        );
        break;
      case "add-download":
        setAddDownloadOpen(true);
        break;
      case "add-torrent":
        torrent.openBlank();
        break;
      case "add-batch":
        batch.openBlank();
        break;
      case "add-batch-clipboard":
        batch.openFromClipboard();
        break;
      case "torrents":
        // Any failure is a bug to see: the menu looks broken otherwise.
        void showTorrentWindow().catch((failure) => console.error(failure));
        break;
      case "options":
        setSettingsAnchor(null);
        setSettingsOpen(true);
        break;
      case "scheduler":
        setSchedulerOpen(true);
        break;
      case "smart-rules":
        setRulesOpen(true);
        break;
      case "help-scheduler-queues":
        // The rule lives on the Downloads page, beside the connections and the
        // completion choices it acts with.
        setSettingsPage("downloads");
        setSettingsAnchor("setting-queue-schedule");
        setSettingsOpen(true);
        break;
      case "run-grabber":
        // The window opens beside this one, so a crawl does not block the
        // download list. A refusal is only possible if the window toolkit
        // cannot build a window, which the log records.
        void openGrabberWindow().catch(() => {});
        break;
      case "about":
        setAboutOpen(true);
        break;
      case "tell-friend":
        tellFriend((message) => downloads.reportError(message));
        break;
      case "tip-of-the-day":
        openTips();
        break;
      case "whats-new":
        whatsNew.openManually();
        break;
      case "website":
        // The window is a webview, so the address goes to the browser instead
        // of replacing the page that is running.
        if (isDesktop()) {
          void openUrl(APP_HOME_PAGE).catch((failure: unknown) =>
            downloads.reportError(describeError(failure)),
          );
        } else {
          window.open(APP_HOME_PAGE, "_blank", "noopener");
        }
        break;
      case "check-updates":
        // A request from the menu is a fresh question, whatever a startup
        // check may have found on the way in.
        setUpdateOpen(true);
        break;
      case "resume":
        downloads.applyToSelection("resume");
        break;
      case "stop":
        downloads.applyToSelection("stop");
        break;
      case "delete":
        downloads.applyToSelection("delete");
        break;
      case "redownload":
        downloads.redownloadSelected();
        break;
      case "pause-all":
        downloads.pauseAll();
        break;
      case "stop-all":
        downloads.stopAll();
        break;
      case "delete-completed":
        downloads.deleteCompleted();
        break;
      case "find":
        downloads.openFind();
        break;
      case "find-next":
        downloads.findNext(1);
        break;
      case "start-queue":
        downloads.startQueue();
        break;
      case "stop-queue":
        downloads.stopQueue();
        break;
      case "toolbar-large":
        toolbars.setSize("large");
        break;
      case "toolbar-small":
        toolbars.setSize("small");
        break;
      case "toolbar-customize":
        toolbars.openCustomize();
        break;
      case "toolbar-new":
        toolbars.openManager();
        break;
      case "tray-hidden":
        chooseTrayHidden(!tray.hidden);
        break;
      case "tray-dark-mode":
        chooseTrayDarkMode(!tray.darkMode);
        break;
      case "tray-customize-list":
        setUrlListOpen(true);
        break;
      case "font-reset":
        chooseFont("googlesans");
        break;
    }
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-chrome-canvas text-chrome-toolbar-text">
      <TopBar
        onCommand={handleCommand}
        menuLabels={{
          categories: categoriesVisible ? "Hide categories" : "Show categories",
        }}
        menuChecks={toolbarChecks}
        toolbarSize={toolbars.size}
        toolbarLayout={toolbars.layout}
        toolbarPack={toolbars.active}
        toolbarShowLabels={toolbars.showLabels}
        toolbars={toolbars.menu}
        toolbarDisabled={toolbarDisabled}
      />
      <Workspace
        categoriesVisible={categoriesVisible}
        queueVisible={queueVisible}
        onAddDownload={() => setAddDownloadOpen(true)}
        onOpenSchedule={() => setSchedulerOpen(true)}
      />
      <AddDownloadDialog
        open={addDownloadOpen}
        seedUrl={clipboardLink}
        onClose={closeAddDownload}
        onTorrent={(source) => { closeAddDownload(); torrent.openWith(source); }}
      />
      <AddTorrentDialog open={torrent.open} initialSource={torrent.seed} onClose={torrent.close} />
      <AddBatchDialog open={batch.open} seed={batch.seed} onClose={batch.close} />
      <SettingsDialog
        open={settingsOpen}
        onClose={() => {
          setSettingsOpen(false);
          setSettingsAnchor(null);
        }}
        page={settingsPage}
        onPageChange={setSettingsPage}
        anchor={settingsAnchor}
        onWhatsNew={whatsNew.openManually}
        toolbar={{
          pack: toolbars.active,
          packs: toolbars.all,
          layout: toolbars.layout,
          size: toolbars.size,
          showLabels: toolbars.showLabels,
          onSelectPack: toolbars.selectPack,
          onSize: toolbars.setSize,
          onShowLabels: toolbars.setLabels,
          onCustomize: toolbars.openCustomize,
          onManage: toolbars.openManager,
          onRemovePack: toolbars.remove,
        }}
        tray={{
          preferences: tray,
          onHidden: chooseTrayHidden,
          onDarkMode: chooseTrayDarkMode,
          onCustomizeUrlList: () => setUrlListOpen(true),
        }}
      />
      {schedulerOpen ? (
        <ScheduleDialog onClose={() => setSchedulerOpen(false)} />
      ) : null}
      {rulesOpen ? (
        <RulesDialog open onClose={() => setRulesOpen(false)} />
      ) : null}
      <AboutDialog
        open={aboutOpen}
        onClose={() => setAboutOpen(false)}
        onWhatsNew={whatsNew.openManually}
      />
      <WhatsNewDialog
        open={whatsNew.open}
        release={whatsNew.release}
        manual={whatsNew.manual}
        onClose={whatsNew.dismiss}
      />
      <TipOfTheDayDialog
        open={tipsOpen}
        index={tipIndex}
        onIndexChange={changeTip}
        onClose={() => setTipsOpen(false)}
        onDisable={disableStartupTips}
      />
      <UpdateDialog
        open={updateOpen && !tipsOpen}
        onClose={() => setUpdateOpen(false)}
      />
      <UpdateNotice
        offered={offeredUpdate}
        onLater={offerLater}
        onAccepted={() => setOfferedUpdate(null)}
      />
      <ClipboardNotice
        link={dialogOpen ? null : clipboardOffer}
        onAdd={offerDownload}
        onDismiss={dismissOffer}
        onTurnOff={stopWatchingClipboard}
      />
      {closeRequest !== null ? (
        <CloseConfirmDialog
          active={closeRequest}
          onKeepRunning={keepRunning}
          onExit={exitAnyway}
          onCancel={() => setCloseRequest(null)}
        />
      ) : null}
      {toolbars.customizeOpen ? (
        <CustomizeToolbarDialog
          pack={toolbars.active}
          layout={toolbars.layout}
          defaultLayout={defaultToolbarLayoutFor(toolbars.active)}
          onSave={toolbars.saveLayout}
          onClose={toolbars.closeCustomize}
        />
      ) : null}
      {toolbars.managerOpen ? (
        <ToolbarsDialog
          snapshot={toolbars.packs}
          activeId={toolbars.active.id}
          onRefresh={toolbars.refresh}
          onPackRemoved={toolbars.forgetPack}
          onClose={toolbars.closeManager}
        />
      ) : null}
      {urlListOpen ? (
        <UrlListDialog
          protocols={tray.urlProtocols}
          onSave={saveUrlProtocols}
          onClose={() => setUrlListOpen(false)}
        />
      ) : null}
    </div>
  );
}
