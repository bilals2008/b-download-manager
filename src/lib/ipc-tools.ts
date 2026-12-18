import { invoke } from "@/lib/ipc";

/** One RSS or Atom feed the application follows. */
export interface Feed {
  id: string;
  url: string;
  title: string;
  folder: string;
  include: string;
  exclude: string;
  queue: boolean;
  enabled: boolean;
  lastChecked: number;
  lastError: string;
  lastNew: number;
  seen: string[];
}

export function rssFeeds(): Promise<Feed[]> {
  return invoke<Feed[]>("rss_feeds");
}

export function rssAddFeed(input: {
  url: string;
  folder: string;
  include: string;
  exclude: string;
  queue: boolean;
}): Promise<Feed[]> {
  return invoke<Feed[]>("rss_add_feed", input);
}

export function rssRemoveFeed(id: string): Promise<Feed[]> {
  return invoke<Feed[]>("rss_remove_feed", { id });
}

export function rssSetEnabled(id: string, enabled: boolean): Promise<Feed[]> {
  return invoke<Feed[]>("rss_set_enabled", { id, enabled });
}

export function rssCheckFeeds(id: string | null): Promise<Feed[]> {
  return invoke<Feed[]>("rss_check_feeds", { id });
}

/** What happens when the last active download finishes. */
export interface FinishSettings {
  action: "none" | "exit" | "sleep" | "hibernate" | "shutdown" | "run";
  command: string;
}

export function finishSettings(): Promise<FinishSettings> {
  return invoke<FinishSettings>("finish_settings");
}

export function setFinishSettings(
  action: FinishSettings["action"],
  command: string,
): Promise<FinishSettings> {
  return invoke<FinishSettings>("set_finish_settings", { action, command });
}

/** What the phone remote page is doing. */
export interface RemoteInfo {
  enabled: boolean;
  running: boolean;
  port: number;
  token: string;
  sessions: number;
  urls: string[];
}

export function remoteInfo(): Promise<RemoteInfo> {
  return invoke<RemoteInfo>("remote_info");
}

export function setRemoteAccess(
  enabled: boolean,
  port?: number,
): Promise<RemoteInfo> {
  return invoke<RemoteInfo>("set_remote_access", {
    enabled,
    port: port ?? null,
  });
}

export function remoteNewToken(): Promise<RemoteInfo> {
  return invoke<RemoteInfo>("remote_new_token");
}

export interface BackupReport {
  feeds: number;
  smartRules: number;
  categories: number;
}

export interface LinkImportReport {
  added: number;
  skipped: number;
}

export function backupExport(): Promise<string> {
  return invoke<string>("backup_export");
}

export function backupImport(data: string): Promise<BackupReport> {
  return invoke<BackupReport>("backup_import", { data });
}

export function linksExport(): Promise<string> {
  return invoke<string>("links_export");
}

export function linksImport(text: string): Promise<LinkImportReport> {
  return invoke<LinkImportReport>("links_import", { text });
}

export function writeTextFile(path: string, text: string): Promise<void> {
  return invoke<void>("write_text_file", { path, text });
}

export function readTextFile(path: string): Promise<string> {
  return invoke<string>("read_text_file", { path });
}
