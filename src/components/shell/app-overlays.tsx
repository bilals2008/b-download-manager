import { CommandPalette } from "@/components/shell/command-palette";
import type { ShellCommand } from "@/components/shell/commands";
import { InsightsDialog } from "@/components/insights/insights-dialog";
import type { DownloadStore } from "@/state/download-store/types";

interface AppOverlaysProps {
  paletteOpen: boolean;
  insightsOpen: boolean;
  downloads: DownloadStore;
  onCommand: (command: ShellCommand) => void;
  onClosePalette: () => void;
  onCloseInsights: () => void;
}

/**
 * The command palette and the insights window, mounted only while open. They
 * live outside `App` so the shell file stays under the size limit.
 */
export function AppOverlays({
  paletteOpen,
  insightsOpen,
  downloads,
  onCommand,
  onClosePalette,
  onCloseInsights,
}: AppOverlaysProps) {
  function openDownload(id: number) {
    onClosePalette();
    downloads.setFilter("all");
    downloads.setStatusFilter("all");
    downloads.selectRow(id, "replace");
  }

  function selectInsightRows(ids: number[]) {
    onCloseInsights();
    downloads.setFilter("all");
    downloads.setStatusFilter("all");
    downloads.selectIds(ids);
  }

  return (
    <>
      {insightsOpen ? (
        <InsightsDialog
          downloads={downloads.downloads}
          onSelectIds={selectInsightRows}
          onClose={onCloseInsights}
        />
      ) : null}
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
