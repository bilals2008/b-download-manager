import { useEffect, useState } from "react";

import { FolderGlyph, RefreshGlyph } from "@/components/icons/action-icons";
import { TextInput } from "@/components/settings/fields";
import { SettingsButton } from "@/components/settings/settings-button";
import { Dialog } from "@/components/ui/dialog";
import { DialogAction } from "@/components/ui/dialog-action";
import { FIELD } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import { describeError, isDesktop } from "@/lib/errors";
import { chooseFolder } from "@/lib/ipc";
import {
  rssAddFeed,
  rssCheckFeeds,
  rssFeeds,
  rssRemoveFeed,
  rssSetEnabled,
  type Feed,
} from "@/lib/ipc-tools";
import { useDownloads } from "@/state/download-store";

const FOLDER_ROW =
  "group flex h-9 w-full min-w-0 items-center gap-2 rounded-chrome border border-chrome-line bg-chrome-canvas px-2.5 text-left transition-colors hover:border-chrome-muted focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none disabled:cursor-default disabled:opacity-60 disabled:hover:border-chrome-line";

/** When the feed was last checked, in the reader's own clock. */
function checkedLabel(feed: Feed): string {
  if (!feed.lastChecked) {
    return "Not checked yet";
  }
  const when = new Date(feed.lastChecked * 1000).toLocaleString();
  return feed.lastNew > 0
    ? `Checked ${when} · added ${feed.lastNew} new`
    : `Checked ${when} · no new items`;
}

/**
 * RSS auto-download: follow feeds and add new matching items to the download
 * list, or hold them in the queue until Start queue.
 */
export function RssDialog({ onClose }: { onClose: () => void }) {
  const { reload } = useDownloads();
  const [feeds, setFeeds] = useState<Feed[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [folder, setFolder] = useState("");
  const [include, setInclude] = useState("");
  const [exclude, setExclude] = useState("");
  const [queue, setQueue] = useState(false);

  useEffect(() => {
    let active = true;
    rssFeeds()
      .then((list) => {
        if (active) {
          setFeeds(list);
        }
      })
      .catch((failure: unknown) => {
        if (active) {
          setError(describeError(failure));
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  async function pickFolder() {
    if (!isDesktop()) {
      setError("Folders can only be chosen in the desktop app.");
      return;
    }
    try {
      const picked = await chooseFolder(folder);
      if (picked) {
        setFolder(picked);
      }
    } catch (failure) {
      setError(describeError(failure));
    }
  }

  async function addFeed(event: React.FormEvent) {
    event.preventDefault();
    if (busy !== null) {
      return;
    }
    setError(null);
    setNotice(null);
    setBusy("add");
    try {
      const before = new Set(feeds.map((feed) => feed.id));
      const added = await rssAddFeed({ url, folder, include, exclude, queue });
      const fresh = added.find((feed) => !before.has(feed.id));
      let next = added;
      if (fresh) {
        next = await rssCheckFeeds(fresh.id);
      }
      setFeeds(next);
      const checked = fresh ? next.find((feed) => feed.id === fresh.id) : null;
      setNotice(
        checked?.lastError
          ? `The feed was saved, but its first check failed: ${checked.lastError}`
          : `Feed added. ${checked?.lastNew ?? 0} new item(s) started.`,
      );
      setUrl("");
      setInclude("");
      setExclude("");
      reload();
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setBusy(null);
    }
  }

  async function check(id: string | null) {
    if (busy !== null) {
      return;
    }
    setError(null);
    setNotice(null);
    setBusy(id ?? "all");
    try {
      const next = await rssCheckFeeds(id);
      setFeeds(next);
      const added = next.reduce((sum, feed) => sum + feed.lastNew, 0);
      setNotice(`Checked ${id ? 1 : next.filter((feed) => feed.enabled).length} feed(s); ${added} new item(s) started.`);
      reload();
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setBusy(null);
    }
  }

  async function toggle(feed: Feed, enabled: boolean) {
    setFeeds((list) =>
      list.map((entry) => (entry.id === feed.id ? { ...entry, enabled } : entry)),
    );
    try {
      setFeeds(await rssSetEnabled(feed.id, enabled));
    } catch (failure) {
      setError(describeError(failure));
    }
  }

  async function remove(id: string) {
    setError(null);
    try {
      const next = await rssRemoveFeed(id);
      setFeeds(next);
      setNotice("Feed removed.");
    } catch (failure) {
      setError(describeError(failure));
    }
  }

  return (
    <Dialog
      open
      title="RSS auto-download"
      onClose={onClose}
      dismissible={busy === null}
      className="w-[min(44rem,calc(100vw-2rem))]"
      bodyClassName="max-h-[min(34rem,calc(100dvh-10rem))] overflow-y-auto scrollbar-thin"
      footer={
        <>
          <span
            role="status"
            className="mr-auto min-w-0 truncate text-chrome-micro text-chrome-muted"
          >
            {error ? (
              <span className="text-chrome-error">{error}</span>
            ) : (
              (notice ?? `${feeds.length} feed(s) followed`)
            )}
          </span>
          <DialogAction
            tone="quiet"
            icon={<RefreshGlyph className="size-3.5" />}
            disabled={busy !== null || feeds.length === 0}
            onClick={() => void check(null)}
          >
            {busy === "all" ? "Checking…" : "Check all feeds"}
          </DialogAction>
          <DialogAction tone="primary" onClick={onClose} disabled={busy !== null}>
            Close
          </DialogAction>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <form className="flex flex-col gap-3" onSubmit={(event) => void addFeed(event)}>
          <div>
            <label htmlFor="rss-url" className="mb-1.5 block text-xs text-chrome-muted">
              Feed address
            </label>
            <div className="flex items-center gap-2">
              <input
                id="rss-url"
                className={`${FIELD} h-9 min-w-0 flex-1 font-mono`}
                value={url}
                placeholder="https://example.org/feed.xml"
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => setUrl(event.target.value)}
              />
              <SettingsButton
                type="submit"
                disabled={busy !== null || !url.trim()}
              >
                {busy === "add" ? "Adding…" : "Add feed"}
              </SettingsButton>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="rss-include" className="mb-1.5 block text-xs text-chrome-muted">
                Only titles with <span className="text-chrome-muted">(optional)</span>
              </label>
              <TextInput
                id="rss-include"
                value={include}
                placeholder="ubuntu, debian"
                disabled={busy !== null}
                onChange={setInclude}
              />
            </div>
            <div>
              <label htmlFor="rss-exclude" className="mb-1.5 block text-xs text-chrome-muted">
                Skip titles with <span className="text-chrome-muted">(optional)</span>
              </label>
              <TextInput
                id="rss-exclude"
                value={exclude}
                placeholder="beta, trailer"
                disabled={busy !== null}
                onChange={setExclude}
              />
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0 flex-1">
              <span className="mb-1.5 block text-xs text-chrome-muted">
                Save to <span className="text-chrome-muted">(optional)</span>
              </span>
              <div className="flex items-center gap-2">
                <Tooltip content={folder || "Use the default save folder"} side="top" className="block min-w-0 flex-1">
                  <button
                    type="button"
                    className={FOLDER_ROW}
                    disabled={busy !== null}
                    onClick={() => void pickFolder()}
                  >
                    <FolderGlyph className="size-3.5 shrink-0 text-chrome-muted" />
                    <span className="min-w-0 flex-1 truncate font-mono text-chrome-micro text-chrome-menu-text">
                      {folder || "Default save folder"}
                    </span>
                    <span className="shrink-0 text-chrome-micro text-chrome-muted">Choose</span>
                  </button>
                </Tooltip>
                {folder ? (
                  <SettingsButton onClick={() => setFolder("")} disabled={busy !== null}>
                    Clear
                  </SettingsButton>
                ) : null}
              </div>
            </div>
            <div className="flex shrink-0 items-center justify-between gap-3 pb-2 sm:justify-start">
              <span className="text-xs text-chrome-menu-text">Add new items to the queue</span>
              <Switch
                label="Add new items to the queue"
                checked={queue}
                disabled={busy !== null}
                onChange={setQueue}
              />
            </div>
          </div>
          <p className="text-chrome-micro leading-4 text-chrome-muted">
            Keywords are separated by commas. An empty include list takes every item.
            New items are checked again every 10 minutes while the app runs.
          </p>
        </form>

        <div className="border-t border-chrome-line pt-1">
          {loading ? (
            <p className="py-6 text-center text-xs text-chrome-muted">Reading feeds…</p>
          ) : feeds.length === 0 ? (
            <p className="py-6 text-center text-xs text-chrome-muted">
              No feeds yet. Add an RSS or Atom address above.
            </p>
          ) : (
            feeds.map((feed) => (
              <div key={feed.id} className="border-b border-chrome-line py-3 last:border-b-0">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <Tooltip content={feed.title} side="top" className="block min-w-0">
                      <p className="truncate text-xs font-medium text-chrome-title-text">
                        {feed.title}
                      </p>
                    </Tooltip>
                    <Tooltip content={feed.url} side="top" className="block min-w-0">
                      <p className="truncate font-mono text-chrome-micro text-chrome-muted">
                        {feed.url}
                      </p>
                    </Tooltip>
                  </div>
                  <Switch
                    label={`Follow ${feed.title}`}
                    checked={feed.enabled}
                    onChange={(on) => void toggle(feed, on)}
                  />
                </div>
                <p className="mt-1.5 text-chrome-micro text-chrome-muted">
                  {feed.include.trim() ? `Only: ${feed.include.trim()}` : "All items"}
                  {feed.exclude.trim() ? ` · Skip: ${feed.exclude.trim()}` : ""}
                  {feed.folder.trim() ? ` · ${feed.folder.trim()}` : ""}
                  {feed.queue ? " · Queue" : ""}
                </p>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-chrome-micro text-chrome-muted">{checkedLabel(feed)}</p>
                    {feed.lastError ? (
                      <p role="alert" className="mt-0.5 break-words text-chrome-micro text-chrome-error">
                        {feed.lastError}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <SettingsButton
                      disabled={busy !== null}
                      onClick={() => void check(feed.id)}
                    >
                      {busy === feed.id ? "Checking…" : "Check now"}
                    </SettingsButton>
                    <SettingsButton
                      disabled={busy !== null}
                      onClick={() => void remove(feed.id)}
                    >
                      Remove
                    </SettingsButton>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </Dialog>
  );
}
