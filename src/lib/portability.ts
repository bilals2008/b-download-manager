import { open, save } from "@tauri-apps/plugin-dialog";

import {
  backupExport,
  backupImport,
  linksExport,
  linksImport,
  readTextFile,
  writeTextFile,
} from "@/lib/ipc-tools";

/**
 * Save a backup of the settings, smart rules and RSS feeds.
 *
 * Returns a short notice for the shell, or null when the save dialog was
 * cancelled.
 */
export async function exportBackup(): Promise<string | null> {
  const path = await save({
    defaultPath: "b-download-manager-backup.json",
    filters: [{ name: "B Download Manager backup", extensions: ["json"] }],
  });
  if (!path) {
    return null;
  }
  const data = await backupExport();
  await writeTextFile(path, data);
  return "Backup saved.";
}

/** Open a backup file, apply it and ask the shell to reload. */
export async function importBackup(): Promise<string | null> {
  const picked = await open({
    multiple: false,
    directory: false,
    filters: [{ name: "B Download Manager backup", extensions: ["json"] }],
  });
  if (typeof picked !== "string") {
    return null;
  }
  const data = await readTextFile(picked);
  const report = await backupImport(data);
  window.setTimeout(() => window.location.reload(), 500);
  return `Restored ${report.smartRules} smart rule(s) and ${report.feeds} feed(s). Reloading the window…`;
}

/** Save every download address to a text file, one per line. */
export async function exportLinks(): Promise<string | null> {
  const path = await save({
    defaultPath: "b-download-manager-links.txt",
    filters: [{ name: "Text file", extensions: ["txt"] }],
  });
  if (!path) {
    return null;
  }
  const text = await linksExport();
  await writeTextFile(path, text);
  return "Link list saved.";
}

/** Read a text file of links and add its new links to the queue. */
export async function importLinks(): Promise<string | null> {
  const picked = await open({
    multiple: false,
    directory: false,
    filters: [{ name: "Text file", extensions: ["txt", "list"] }],
  });
  if (typeof picked !== "string") {
    return null;
  }
  const text = await readTextFile(picked);
  const report = await linksImport(text);
  return `Added ${report.added} link(s) to the queue${
    report.skipped ? `; skipped ${report.skipped}` : ""
  }.`;
}
