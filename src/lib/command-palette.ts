import type { ShellCommand } from "@/components/shell/commands";
import { displayFileName, STATUS_LABELS, type DownloadStatus } from "@/lib/downloads";

/** One command the palette can run. */
export interface PaletteCommand {
  command: ShellCommand;
  label: string;
  hint: string;
  group: string;
  keywords?: readonly string[];
}

/** The download fields the palette reads. */
export interface PaletteDownload {
  id: number;
  fileName: string;
  url: string;
  category: string;
  status: DownloadStatus;
}

export type PaletteItem =
  | {
      kind: "command";
      key: string;
      label: string;
      hint: string;
      command: ShellCommand;
    }
  | {
      kind: "download";
      key: string;
      label: string;
      hint: string;
      downloadId: number;
    };

/** The commands the palette offers, in the order they show on an empty box. */
export const PALETTE_COMMANDS: readonly PaletteCommand[] = [
  {
    command: "add-download",
    label: "Add new download…",
    hint: "Open the Add URL dialog.",
    group: "Tasks",
    keywords: ["new", "url", "link", "paste"],
  },
  {
    command: "add-torrent",
    label: "Add torrent…",
    hint: "Start a magnet link or a .torrent file.",
    group: "Tasks",
    keywords: ["magnet", "torrent"],
  },
  {
    command: "add-batch",
    label: "Add batch download…",
    hint: "Add several links at once.",
    group: "Tasks",
    keywords: ["bulk", "multiple", "links"],
  },
  {
    command: "add-batch-clipboard",
    label: "Add batch from clipboard",
    hint: "Read every link on the clipboard.",
    group: "Tasks",
    keywords: ["paste", "multiple", "links"],
  },
  {
    command: "run-grabber",
    label: "Run site grabber",
    hint: "Collect files from a page.",
    group: "Tasks",
    keywords: ["crawl", "page", "site"],
  },
  {
    command: "torrents",
    label: "Open torrent window",
    hint: "See torrent jobs, peers and pieces.",
    group: "Tasks",
    keywords: ["magnet", "peer", "seeding"],
  },
  {
    command: "insights",
    label: "Open download insights",
    hint: "Charts, top sites and duplicate files.",
    group: "Downloads",
    keywords: ["stats", "statistics", "charts", "analytics", "duplicates", "report"],
  },
  {
    command: "pause-all",
    label: "Pause all downloads",
    hint: "Hold every running transfer.",
    group: "Downloads",
    keywords: ["stop", "hold"],
  },
  {
    command: "resume-all",
    label: "Resume all downloads",
    hint: "Start every paused, stopped or failed transfer.",
    group: "Downloads",
    keywords: ["continue", "start"],
  },
  {
    command: "stop-all",
    label: "Stop all downloads",
    hint: "Cancel every running transfer.",
    group: "Downloads",
    keywords: ["cancel"],
  },
  {
    command: "delete-completed",
    label: "Delete all completed",
    hint: "Remove finished downloads from the list.",
    group: "Downloads",
    keywords: ["clear", "finished", "clean"],
  },
  {
    command: "find",
    label: "Find downloads",
    hint: "Search file names and addresses.",
    group: "Downloads",
    keywords: ["search", "filter"],
  },
  {
    command: "open-downloads-folder",
    label: "Open Downloads folder",
    hint: "Show the folder new downloads land in.",
    group: "Downloads",
    keywords: ["explorer", "save", "folder", "directory"],
  },
  {
    command: "start-queue",
    label: "Start the queue",
    hint: "Run queued downloads in order.",
    group: "Queue",
    keywords: ["queue", "run", "scheduler"],
  },
  {
    command: "stop-queue",
    label: "Stop the queue",
    hint: "Hold the queue until it is started again.",
    group: "Queue",
    keywords: ["queue", "pause", "scheduler"],
  },
  {
    command: "scheduler",
    label: "Open scheduler…",
    hint: "Set the days and hours the queue runs.",
    group: "Queue",
    keywords: ["schedule", "timer", "night", "hours"],
  },
  {
    command: "smart-rules",
    label: "Open smart rules…",
    hint: "File new downloads by type, site or size.",
    group: "Queue",
    keywords: ["rules", "automatic", "category"],
  },
  {
    command: "queue",
    label: "Show or hide the queue panel",
    hint: "Toggle the queue pane beside the list.",
    group: "View",
    keywords: ["queue", "panel", "pane"],
  },
  {
    command: "categories",
    label: "Show or hide categories",
    hint: "Toggle the categories pane.",
    group: "View",
    keywords: ["sidebar", "categories", "pane"],
  },
  {
    command: "mini-panel",
    label: "Show or hide the floating panel",
    hint: "Toggle the small always-on-top downloads window.",
    group: "View",
    keywords: ["mini", "overlay", "panel", "compact"],
  },
  {
    command: "options",
    label: "Open settings",
    hint: "Change downloads, appearance and more.",
    group: "View",
    keywords: ["options", "preferences", "config"],
  },
  {
    command: "whats-new",
    label: "What's new",
    hint: "Read the notes for this version.",
    group: "Help",
    keywords: ["release", "notes", "changes", "update"],
  },
  {
    command: "tip-of-the-day",
    label: "Tip of the day",
    hint: "See a short tip for the app.",
    group: "Help",
    keywords: ["tip", "help", "hint"],
  },
  {
    command: "check-updates",
    label: "Check for updates…",
    hint: "Ask whether a newer version is out.",
    group: "Help",
    keywords: ["update", "upgrade", "version"],
  },
  {
    command: "about",
    label: "About B Download Manager…",
    hint: "Version and project details.",
    group: "Help",
    keywords: ["version", "info", "credits"],
  },
  {
    command: "tell-friend",
    label: "Tell a friend",
    hint: "Open the system share window.",
    group: "Help",
    keywords: ["share", "invite"],
  },
  {
    command: "website",
    label: "Open the website",
    hint: "Open the home page in your browser.",
    group: "Help",
    keywords: ["home", "web", "site"],
  },
];

/** Points one token earns against one field. */
function tokenScore(query: string, text: string): number {
  const value = text.toLowerCase();
  if (!value) {
    return 0;
  }
  if (value === query) {
    return 120;
  }
  if (value.startsWith(query)) {
    return 90;
  }
  if (value.split(/[^a-z0-9]+/).some((word) => word.startsWith(query))) {
    return 70;
  }
  return value.includes(query) ? 45 : 0;
}

/** The best score for the whole query against a set of weighted fields. */
function matchScore(
  query: string,
  fields: readonly (readonly [string, number])[],
): number {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) {
    return 1;
  }
  let total = 0;
  for (const token of tokens) {
    let best = 0;
    for (const [text, weight] of fields) {
      best = Math.max(best, tokenScore(token, text) * weight);
    }
    if (best === 0) {
      return 0;
    }
    total += best;
  }
  return total;
}

/**
 * The palette rows for a query: matching commands first when scores tie, then
 * matching downloads. An empty query lists every command and the newest
 * downloads, so the palette is useful before a key is typed.
 */
export function searchPalette(
  query: string,
  downloads: readonly PaletteDownload[],
  commands: readonly PaletteCommand[] = PALETTE_COMMANDS,
): PaletteItem[] {
  const trimmed = query.trim();
  if (!trimmed) {
    const commandItems: PaletteItem[] = commands.map((entry) => ({
      kind: "command",
      key: `command:${entry.command}`,
      label: entry.label,
      hint: entry.hint,
      command: entry.command,
    }));
    const downloadItems: PaletteItem[] = downloads
      .slice(-8)
      .reverse()
      .map((item) => downloadItem(item));
    return [...commandItems, ...downloadItems];
  }

  const scored: { item: PaletteItem; score: number; order: number }[] = [];
  commands.forEach((entry, order) => {
    const score = matchScore(trimmed, [
      [entry.label, 1.4],
      [entry.group, 0.8],
      [entry.hint, 0.6],
      [entry.keywords?.join(" ") ?? "", 0.9],
      [entry.command.replace(/-/g, " "), 0.7],
    ]);
    if (score > 0) {
      scored.push({
        item: {
          kind: "command",
          key: `command:${entry.command}`,
          label: entry.label,
          hint: entry.hint,
          command: entry.command,
        },
        score,
        order,
      });
    }
  });
  downloads.forEach((item, order) => {
    const fileName = displayFileName(item.fileName);
    const score = matchScore(trimmed, [
      [fileName, 1.3],
      [item.category, 0.8],
      [STATUS_LABELS[item.status] ?? item.status, 0.8],
      [item.url, 0.5],
    ]);
    if (score > 0) {
      scored.push({ item: downloadItem(item), score, order: order + 1000 });
    }
  });

  return scored
    .sort(
      (left, right) =>
        right.score - left.score ||
        (left.item.kind === right.item.kind
          ? 0
          : left.item.kind === "command"
            ? -1
            : 1) ||
        left.order - right.order,
    )
    .slice(0, 40)
    .map((entry) => entry.item);
}

function downloadItem(item: PaletteDownload): PaletteItem {
  return {
    kind: "download",
    key: `download:${item.id}`,
    label: displayFileName(item.fileName),
    hint: `${STATUS_LABELS[item.status] ?? item.status} · ${item.category}`,
    downloadId: item.id,
  };
}
