import { save } from "@tauri-apps/plugin-dialog";

import { CopyGlyph, FolderGlyph, RefreshGlyph } from "@/components/icons/action-icons";
import {
  DownloadGlyph,
  PauseGlyph,
  PlayGlyph,
} from "@/components/icons/ui-icons";
import { MenuPopup, type MenuRow } from "@/components/shell/menu-popup";
import { copyText } from "@/lib/clipboard";
import {
  torrentExport,
  torrentPause,
  torrentRecheck,
  torrentRemove,
  torrentResume,
  type TorrentJob,
} from "@/lib/ipc-torrent";
import { openPath } from "@/lib/ipc";

import { magnetOf } from "./torrent-actions";
import { canPause, canResume } from "./torrent-status";

/** What the menu of a torrent row can do. */
type RowCommand =
  | "resume"
  | "pause"
  | "recheck"
  | "folder"
  | "copy-magnet"
  | "copy-hash"
  | "copy-path"
  | "export"
  | "remove";

interface TorrentContextMenuProps {
  /** The job the menu was opened on. */
  job: TorrentJob;
  /** Where the pointer was, in window coordinates. */
  at: { x: number; y: number };
  /** Whether a command is on its way. */
  busy: boolean;
  /** Do something to the job and read the jobs again. */
  run: (action: () => Promise<unknown>) => Promise<void>;
  onClose: () => void;
}

const SEPARATOR = "separator" as const;

/**
 * The menu of a torrent row, opened on a right click.
 *
 * It is the rail's way of reaching a job without opening it: hold it, check
 * it, show its folder, or take its address away to paste somewhere else.
 * Removing keeps the files — losing bytes is only offered on the page, where
 * the window asks first.
 */
export function TorrentContextMenu({
  job,
  at,
  busy,
  run,
  onClose,
}: TorrentContextMenuProps) {
  const rows: MenuRow<RowCommand>[] = [
    {
      command: "resume",
      label: "Resume",
      icon: <PlayGlyph className="size-3.5" />,
      disabled: busy || !canResume(job),
    },
    {
      command: "pause",
      label: "Pause",
      icon: <PauseGlyph className="size-3.5" />,
      disabled: busy || !canPause(job),
    },
    SEPARATOR,
    {
      command: "recheck",
      label: "Check files",
      icon: <RefreshGlyph className="size-3.5" />,
      disabled: busy,
    },
    {
      command: "folder",
      label: "Open folder",
      icon: <FolderGlyph className="size-3.5" />,
    },
    SEPARATOR,
    {
      command: "copy-magnet",
      label: "Copy magnet link",
      icon: <CopyGlyph className="size-3.5" />,
    },
    {
      command: "copy-hash",
      label: "Copy info hash",
      icon: <CopyGlyph className="size-3.5" />,
    },
    {
      command: "copy-path",
      label: "Copy save path",
      icon: <CopyGlyph className="size-3.5" />,
    },
    {
      command: "export",
      label: "Export .torrent…",
      icon: <DownloadGlyph className="size-3.5" />,
      disabled: busy,
    },
    SEPARATOR,
    {
      command: "remove",
      label: "Remove from list",
      disabled: busy,
    },
  ];

  /** Ask where the file goes, then write it there. */
  async function exportTorrent() {
    const path = await save({
      title: "Save torrent",
      defaultPath: `${job.name}.torrent`,
      filters: [{ name: "Torrent", extensions: ["torrent"] }],
    }).catch(() => null);
    if (!path) {
      return;
    }
    await run(() => torrentExport(job.infoHash, path));
  }

  function choose(command: RowCommand) {
    switch (command) {
      case "resume":
        void run(() => torrentResume(job.infoHash));
        break;
      case "pause":
        void run(() => torrentPause(job.infoHash));
        break;
      case "recheck":
        void run(() => torrentRecheck(job.infoHash));
        break;
      case "folder":
        void openPath(job.directory).catch(() => undefined);
        break;
      case "copy-magnet":
        void copyText(magnetOf(job));
        break;
      case "copy-hash":
        void copyText(job.infoHash);
        break;
      case "copy-path":
        void copyText(job.directory);
        break;
      case "export":
        void exportTorrent();
        break;
      case "remove":
        void run(() => torrentRemove(job.infoHash, false));
        break;
    }
    onClose();
  }

  return (
    <MenuPopup
      id="torrent-context-menu"
      label={`Actions for ${job.name}`}
      rows={rows}
      level={0}
      focus="first"
      at={at}
      onChoose={(row) => choose(row.command)}
      onClose={onClose}
    />
  );
}
