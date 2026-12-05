import {
  CopyGlyph,
  FolderGlyph,
  InfoGlyph,
  OpenFileGlyph,
  PauseGlyph,
  PlayGlyph,
  RefreshGlyph,
  StopGlyph,
  TrashGlyph,
} from "@/components/icons/action-icons";
import { WarningMark, CategoryFolderIcon } from "@/components/icons/desktop-icons";
import { CheckGlyph, CloseGlyph, DownloadGlyph, PlusGlyph } from "@/components/icons/ui-icons";
import { MenuPopup, type MenuRow } from "@/components/shell/menu-popup";
import { copyText } from "@/lib/clipboard";
import {
  canDeleteFile,
  canStartVideo,
  splitPath,
  type CategoryDefinition,
  type Download,
} from "@/lib/downloads";
import { describeError } from "@/lib/errors";
import { showTorrentWindow } from "@/lib/ipc-torrent";
import { openMediaProgress } from "@/lib/media";
import { openPath, openProgressWindow, extractDownload } from "@/lib/ipc";
import { verifyOpenWindow } from "@/lib/ipc-verify";
import { useDownloads } from "@/state/download-store";

/** What the menu of a download can do. */
type RowCommand =
  | "resume"
  | "pause"
  | "stop"
  | "queue"
  | "dequeue"
  | "recover"
  | "redownload"
  | "remove"
  | "delete-file"
  | "open-file"
  | "open-folder"
  | "open-window"
  | "extract"
  | "verify"
  | "copy-address"
  | "copy-path"
  | "category"
  | `category:${string}`
  | "properties";

interface DownloadContextMenuProps {
  item: Download;
  /** Where the pointer was, in window coordinates. */
  at: { x: number; y: number };
  /** Open the properties window of the row the menu was opened on. */
  onShowProperties: (item: Download) => void;
  /** Open the failure window of a row that could not finish. */
  onShowFailure: (item: Download) => void;
  /** Ask before deleting the file of a finished row from the disk. */
  onDeleteFile: (item: Download) => void;
  onClose: () => void;
}

/**
 * The menu of a download row, opened on a right click.
 *
 * The commands work on the selection, and a right click puts the row under
 * the pointer into the selection first, so the menu always acts on what the
 * user sees. Entries that cannot do anything to the current status are drawn
 * but inert, which is how a menu teaches what a row can do.
 */
export function DownloadContextMenu({
  item,
  at,
  onShowProperties,
  onShowFailure,
  onDeleteFile,
  onClose,
}: DownloadContextMenuProps) {
  const {
    downloads,
    categories,
    selected,
    applyToSelection,
    assignCategory,
    dequeue,
    queue,
    redownloadSelected,
    reportError,
  } = useDownloads();
  // A right click adds its row to the selection first, so the menu acts on
  // every row the user sees picked.
  const targets = downloads.filter((download) =>
    selected.includes(download.id),
  );
  const items = targets.length > 0 ? targets : [item];
  const count = items.length;
  // The category the whole selection shares, or null when it is mixed.
  const sharedCategory =
    items.every((download) => download.category === items[0].category)
      ? items[0].category
      : null;

  function open(target: string) {
    openPath(target).catch((failure: unknown) => {
      reportError(describeError(failure));
    });
  }

  async function copyAddress() {
    const addresses = items.map((download) => download.url).join("\n");
    if (!(await copyText(addresses))) {
      reportError("The address could not be copied to the clipboard.");
    }
  }

  async function copyPath() {
    const paths = items.map((download) => download.dest).join("\n");
    if (!(await copyText(paths))) {
      reportError("The file path could not be copied to the clipboard.");
    }
  }

  /**
   * Unpack a finished archive into a folder of its own name and show it. The
   * backend refuses anything that is not finished, and 7z or RAR without
   * 7-Zip installed says so in its own words.
   */
  async function extract(archive: Download) {
    try {
      const report = await extractDownload(archive.id);
      open(report.folder);
    } catch (failure) {
      reportError(describeError(failure));
    }
  }

  function choose(command: RowCommand) {
    if (command.startsWith("category:")) {
      assignCategory(
        items.map((download) => download.id),
        command.slice("category:".length),
      );
      onClose();
      return;
    }
    switch (command) {
      case "resume":
        applyToSelection("resume");
        break;
      case "pause":
        applyToSelection("pause");
        break;
      case "stop":
        applyToSelection("stop");
        break;
      case "queue":
        queue(items.map((download) => download.id));
        break;
      case "dequeue":
        dequeue(items.map((download) => download.id));
        break;
      case "recover":
        if (item.torrent !== undefined) {
          showTorrentWindow().catch((failure: unknown) => {
            reportError(describeError(failure));
          });
        } else if (item.mediaJob !== undefined) {
          openMediaProgress(item.mediaJob).catch((failure: unknown) => {
            reportError(describeError(failure));
          });
        } else {
          onShowFailure(item);
        }
        break;
      case "redownload":
        redownloadSelected();
        break;
      case "remove":
        applyToSelection("delete");
        break;
      case "delete-file":
        onDeleteFile(item);
        break;
      case "open-file":
        open(item.dest);
        break;
      case "open-folder":
        // A torrent row's path is the folder the files are written into.
        open(item.torrent ? item.savePath : splitPath(item.dest).dir);
        break;
      case "open-window":
        if (item.torrent !== undefined) {
          showTorrentWindow().catch((failure: unknown) => {
            reportError(describeError(failure));
          });
        } else if (item.mediaJob !== undefined) {
          openMediaProgress(item.mediaJob).catch((failure: unknown) => {
            reportError(describeError(failure));
          });
        } else {
          openProgressWindow(item.id).catch((failure: unknown) => {
            reportError(describeError(failure));
          });
        }
        break;
      case "extract":
        void extract(item);
        break;
      case "verify":
        // The window opens on this file, with the hash the reader saved for
        // it, if they saved one.
        verifyOpenWindow({
          path: item.dest,
          expected: item.expectedChecksum ?? null,
          downloadId: item.id,
        }).catch((failure: unknown) => {
          reportError(describeError(failure));
        });
        break;
      case "copy-address":
        void copyAddress();
        break;
      case "copy-path":
        void copyPath();
        break;
      case "properties":
        onShowProperties(item);
        break;
    }
    onClose();
  }

  return (
    <MenuPopup
      id="download-context-menu"
      label={`Actions for ${item.fileName}`}
      rows={rowsFor(items, categories, sharedCategory)}
      menuLabels={labelsFor(count)}
      checked={
        sharedCategory ? { [`category:${sharedCategory}`]: true } : undefined
      }
      level={0}
      focus="first"
      at={at}
      onChoose={(row) => choose(row.command)}
      onClose={onClose}
    />
  );
}

/** The entries of the menu, in the order they appear. */
function rowsFor(
  items: Download[],
  categories: CategoryDefinition[],
  sharedCategory: string | null,
): MenuRow<RowCommand>[] {
  // One row can be opened or shown in its folder; a handful of them cannot.
  const single = items.length === 1 ? items[0] : null;
  const anyDownloading = items.some(
    (item) => item.status === "downloading" && item.mediaJob === undefined,
  );
  const anyStoppable = items.some(
    (item) =>
      item.status === "downloading" ||
      item.status === "queued" ||
      item.status === "paused",
  );
  // A queued row is waiting already; a finished one has nothing to wait for.
  const canQueue = items.some(
    (item) =>
      item.mediaJob === undefined &&
      item.torrent === undefined &&
      item.status !== "completed" &&
      item.status !== "queued",
  );
  const canDequeue = items.some(
    (item) =>
      item.mediaJob === undefined &&
      item.torrent === undefined &&
      item.status === "queued",
  );
  // A queued video has no bytes to continue, but Resume still starts it:
  // the menu greyed it out, which is the click that did nothing.
  const canResume = items.some((item) =>
    item.mediaJob !== undefined
      ? canStartVideo(item)
      : item.status === "paused" ||
        item.status === "stopped" ||
        item.status === "error",
  );
  // Deleting the file is the one command that loses something on the disk, so
  // it is offered for one finished row and never for a batch.
  // The engine deletes the file of a row it wrote; a torrent's files belong
  // to its own window.
  const canDelete =
    single !== null &&
    single.torrent === undefined &&
    canDeleteFile(single);

  const rows: MenuRow<RowCommand>[] = [
    {
      command: "resume",
      label: "Resume",
      icon: <PlayGlyph className="size-3.5" />,
      disabled: !canResume,
    },
    {
      command: "pause",
      label: "Pause",
      icon: <PauseGlyph className="size-3.5" />,
      disabled: !anyDownloading,
    },
    {
      command: "stop",
      label: "Stop",
      icon: <StopGlyph className="size-3.5" />,
      disabled: !anyStoppable,
    },
    {
      command: "queue",
      label: "Add to queue",
      icon: <PlusGlyph className="size-3.5" />,
      disabled: !canQueue,
    },
    {
      command: "dequeue",
      label: "Remove from queue",
      icon: <PauseGlyph className="size-3.5" />,
      disabled: !canDequeue,
    },
    {
      command: "recover",
      label:
        single?.torrent !== undefined
          ? "Open torrent window"
          : single?.mediaJob !== undefined
            ? "Open video window"
            : "Show error and retry...",
      icon: <WarningMark tone="red" className="size-3.5" />,
      disabled: single?.status !== "error",
    },
    {
      command: "redownload",
      label: "Redownload",
      icon: <RefreshGlyph className="size-3.5" />,
      // A running row has to be stopped first; the engine refuses to replace
      // a row it is still writing. A media row is started from its window.
      disabled:
        single?.mediaJob !== undefined ||
        single?.torrent !== undefined ||
        items.some(
          (item) => item.status === "downloading" || item.status === "queued",
        ),
    },
    "separator",
    {
      command: "open-file",
      label: "Open file",
      icon: <OpenFileGlyph className="size-3.5" />,
      // A torrent row names a folder, not a file to open.
      disabled:
        single?.status !== "completed" || single?.torrent !== undefined,
    },
    {
      command: "open-folder",
      label: "Open containing folder",
      icon: <FolderGlyph className="size-3.5" />,
      disabled: single === null,
    },
    {
      command: "open-window",
      label:
        single?.torrent !== undefined
          ? "Torrent window"
          : "Download progress window",
      icon: <DownloadGlyph className="size-3.5" />,
      disabled: single === null,
    },
    {
      command: "extract",
      label: "Extract here",
      icon: <FolderGlyph className="size-3.5" />,
      // Only a finished archive: a running file has no last byte yet, and a
      // video is not something to unpack.
      disabled:
        single === null ||
        single.torrent !== undefined ||
        single.status !== "completed" ||
        !isArchive(single.fileName),
    },
    {
      command: "verify",
      label: "Verify file…",
      icon: <CheckGlyph className="size-3.5" />,
      // A finished file is on disk and can be read; a torrent row names a
      // folder, and a running file has no last byte yet.
      disabled:
        single === null ||
        single.torrent !== undefined ||
        single.status !== "completed",
    },
    "separator",
    {
      command: "copy-address",
      label: "Copy address",
      icon: <CopyGlyph className="size-3.5" />,
    },
    {
      command: "copy-path",
      label: "Copy file path",
      icon: <CopyGlyph className="size-3.5" />,
    },
    "separator",
    {
      command: "category",
      label: "Category",
      icon: (
        <CategoryFolderIcon
          category={sharedCategory ?? "Other"}
          icon={
            categories.find((entry) => entry.name === sharedCategory)?.icon
          }
          className="size-3.5"
        />
      ),
      submenu: categories.map((category) => ({
        command: `category:${category.name}`,
        label: category.name,
        radio: true,
        icon: (
          <CategoryFolderIcon
            category={category.name}
            icon={category.icon}
            className="size-3.5"
          />
        ),
      })),
    },
    {
      command: "properties",
      label: "Properties...",
      icon: <InfoGlyph className="size-3.5" />,
      // A media row's file is placed by its video window, and a torrent's by
      // its own window, not by the engine's name and destination commands.
      disabled:
        single?.mediaJob !== undefined || single?.torrent !== undefined,
    },
    "separator",
    {
      command: "remove",
      label: "Remove from list",
      icon: <CloseGlyph className="size-3.5" />,
    },
    {
      command: "delete-file",
      label: "Delete file...",
      icon: <TrashGlyph className="size-3.5" />,
      danger: true,
      disabled: !canDelete,
    },
  ];

  // A media row has no progress window of its own: its window is the quality
  // panel, and that panel opens on its own when the download starts. Offering
  // it here only ever reopened a window that was already there.
  if (single?.mediaJob !== undefined) {
    const without = rows.filter(
      (row) => row !== "separator" && row.command !== "open-window",
    );
    // A separator with nothing on one side of it would be a rule drawn in
    // the air, so the ones left without a neighbour go too.
    return without.filter((row, index) => {
      if (row !== "separator") {
        return true;
      }
      const before = without[index - 1];
      const after = without[index + 1];
      return (
        before !== undefined &&
        before !== "separator" &&
        after !== undefined &&
        after !== "separator"
      );
    });
  }
  return rows;
}

/**
 * The suffixes the archive crate unpacks by itself or through 7-Zip. The name
 * is what the menu can see; whether the bytes really are an archive is the
 * backend's question, and it answers with a reason when they are not.
 */
const ARCHIVE_SUFFIXES = [
  ".zip",
  ".7z",
  ".rar",
  ".tar",
  ".tar.gz",
  ".tgz",
  ".tar.xz",
  ".txz",
  ".gz",
  ".xz",
];

/** Whether a finished file is an archive this build can unpack. */
function isArchive(name: string): boolean {
  const lower = name.toLowerCase();
  return ARCHIVE_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}

/** The entries that name how many rows they act on. */
function labelsFor(count: number): Partial<Record<RowCommand, string>> {  if (count < 2) {
    return {};
  }
  return {
    resume: `Resume ${count} downloads`,
    pause: `Pause ${count} downloads`,
    stop: `Stop ${count} downloads`,
    queue: `Add ${count} to queue`,
    dequeue: `Remove ${count} from queue`,
    redownload: `Redownload ${count} downloads`,
    remove: `Remove ${count} from list`,
    "copy-address": `Copy ${count} addresses`,
    "copy-path": `Copy ${count} file paths`,
  };
}
