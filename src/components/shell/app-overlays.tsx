import { CommandPalette } from "@/components/shell/command-palette";
import type { ShellCommand } from "@/components/shell/commands";
import { RssDialog } from "@/components/rss/rss-dialog";
import type { DownloadStore } from "@/state/download-store/types";

interface AppOverlaysProps {
  paletteOpen: boolean;
  rssOpen: boolean;
  downloads: DownloadStore;
  onCommand: (command: ShellCommand) => void;
  onClosePalette: () => void;
  onCloseRss: () => void;
}

/**
 * The command palette and the RSS window, mounted only while open. They live
 * outside `App` so the shell file stays under the size limit.
 */
export function AppOverlays({
  paletteOpen,
  rssOpen,
  downloads,
  onCommand,
  onClosePalette,
  onCloseRss,
}: AppOverlaysProps) {
  function openDownload(id: number) {
    onClosePalette();
    downloads.setFilter("all");
    downloads.setStatusFilter("all");
    downloads.selectRow(id, "replace");
  }

  return (
    <>
      {rssOpen ? <RssDialog onClose={onCloseRss} /> : null}
      {paletteOpen ? (
        <CommandPalette
          downloads={downloads.downloads}
          onCommand={(command) => {
            onClosePalette();
            onCommand(command);
          }}
          onOpenDownload={openDownload}
          onClose={onClosePalette}
        />
      ) : null}
    </>
  );
}
