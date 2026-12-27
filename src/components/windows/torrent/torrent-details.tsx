import { useState } from "react";

import { SpinnerGlyph, TorrentGlyph } from "@/components/icons/ui-icons";
import { DialogAction } from "@/components/ui/dialog-action";
import { openPath } from "@/lib/ipc";
import {
  torrentPause,
  torrentRecheck,
  torrentRemove,
  torrentResume,
  torrentSetFiles,
  torrentSetSeeding,
  type TorrentJob,
} from "@/lib/ipc-torrent";

import { TorrentFiles } from "./torrent-files";
import { TorrentHero } from "./torrent-hero";
import { TorrentOverview } from "./torrent-overview";
import { TorrentPeers } from "./torrent-peers";
import { TorrentPieces } from "./torrent-pieces";
import { TorrentPriority } from "./torrent-priority";
import { TorrentTabs, type TorrentTabId } from "./torrent-tabs";
import { TorrentTrackers } from "./torrent-trackers";
import { isDone } from "./torrent-status";

interface TorrentDetailsProps {
  /** The job the reader is looking at. */
  job: TorrentJob | null;
  /** Whether something is being done right now. */
  busy: boolean;
  /** Do something to the job and read the jobs again. */
  run: (
    action: () => Promise<unknown>,
    patch?: (jobs: TorrentJob[]) => TorrentJob[],
  ) => Promise<void>;
}

/**
 * The same jobs with one of them held or let go, drawn the moment the button
 * is pressed. The engine answers a fraction of a second later, and a button
 * that waits for it reads as a button that did not hear the click.
 */
function shown(
  jobs: TorrentJob[],
  id: string,
  state: "paused" | "downloading",
): TorrentJob[] {
  return jobs.map((entry) =>
    entry.infoHash === id
      ? {
          ...entry,
          downSpeed: state === "paused" ? 0 : entry.downSpeed,
          upSpeed: state === "paused" ? 0 : entry.upSpeed,
          eta: state === "paused" ? null : entry.eta,
          status: { state } as TorrentJob["status"],
        }
      : entry,
  );
}

/** The pane with nothing in it: what the window is for, and how to start. */
function Empty() {
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center justify-center px-8 text-center">
      <TorrentGlyph className="size-7 text-chrome-muted" />
      <p className="mt-3 text-xs text-chrome-menu-text">No torrents yet</p>
      <p className="mt-1 max-w-56 text-chrome-micro text-chrome-muted">
        Add a magnet link or a .torrent file from Tasks › Add torrent.
      </p>
    </div>
  );
}

/**
 * What one job is: its progress, its files and its swarm.
 *
 * The hero stays above the pages, so the answer to "how is it going" never
 * scrolls away. The commands sit below the pages at one weight, and removing
 * a job asks once, in place, instead of opening a second window.
 */
export function TorrentDetails({ job, busy, run }: TorrentDetailsProps) {
  const [tab, setTab] = useState<TorrentTabId>("overview");
  const [removing, setRemoving] = useState(false);
  // The command that is on its way, so its own button shows it.
  const [working, setWorking] = useState<string | null>(null);

  if (!job) {
    return <Empty />;
  }

  const paused = job.status.state === "paused";
  const done = isDone(job);
  const seeding = job.status.state === "seeding";

  /** Run one command with its button marked until it answers. */
  function act(
    label: string,
    action: () => Promise<unknown>,
    patch?: (jobs: TorrentJob[]) => TorrentJob[],
  ) {
    setWorking(label);
    void run(action, patch).finally(() => setWorking(null));
  }

  /** The spinner of a button, when that button is the one waiting. */
  function wheel(label: string) {
    return working === label ? (
      <SpinnerGlyph className="size-3.5 shrink-0 motion-safe:animate-spin motion-reduce:animate-none" />
    ) : undefined;
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <TorrentHero job={job} />

      <div className="shrink-0 px-3">
        <TorrentTabs active={tab} onChange={setTab} />
      </div>

      {/* The gutter is reserved even when a page does not scroll, so a table
          never jumps sideways and the bar never sits on the last column. The
          page rises the last few pixels as it replaces the one before it. */}
      <div
        key={tab}
        role="tabpanel"
        id={`torrent-panel-${tab}`}
        aria-labelledby={`torrent-tab-${tab}`}
        className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-4 pt-3 scrollbar-thin [scrollbar-gutter:stable] motion-safe:animate-page-in motion-reduce:animate-none"
      >
        {tab === "overview" ? <TorrentOverview job={job} /> : null}
        {tab === "files" ? (
          <TorrentFiles
            job={job}
            busy={busy}
            onWanted={(wanted) => {
              void run(() => torrentSetFiles(job.infoHash, wanted));
            }}
          />
        ) : null}
        {tab === "pieces" ? <TorrentPieces job={job} /> : null}
        {tab === "peers" ? <TorrentPeers job={job} /> : null}
        {tab === "trackers" ? <TorrentTrackers job={job} run={run} /> : null}
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-1 pt-2 pb-3 px-4">
        {paused ? (
          <DialogAction
            tone="primary"
            icon={wheel("resume")}
            disabled={busy}
            onClick={() =>
              act("resume", () => torrentResume(job.infoHash), (jobs) =>
                shown(jobs, job.infoHash, "downloading"),
              )
            }
          >
            Resume
          </DialogAction>
        ) : (
          <DialogAction
            tone="primary"
            icon={wheel("pause")}
            disabled={busy || done}
            onClick={() =>
              act("pause", () => torrentPause(job.infoHash), (jobs) =>
                shown(jobs, job.infoHash, "paused"),
              )
            }
          >
            Pause
          </DialogAction>
        )}
        {done ? (
          <DialogAction
            tone="quiet"
            icon={wheel("seeding")}
            disabled={busy}
            onClick={() =>
              act("seeding", () =>
                torrentSetSeeding(job.infoHash, !job.seeding),
              )
            }
          >
            {seeding ? "Stop seeding" : "Seed"}
          </DialogAction>
        ) : null}
        <TorrentPriority job={job} busy={busy} run={run} />
        <DialogAction
          tone="quiet"
          icon={wheel("recheck")}
          disabled={busy || job.recheck !== null}
          onClick={() => act("recheck", () => torrentRecheck(job.infoHash))}
        >
          {job.recheck
            ? `Checking ${job.recheck.done}/${job.recheck.total}`
            : "Recheck"}
        </DialogAction>
        <DialogAction
          tone="quiet"
          onClick={() => {
            void openPath(job.directory).catch(() => undefined);
          }}
        >
          Open folder
        </DialogAction>

        {removing ? (
          <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
            <span className="mr-1 text-chrome-micro text-chrome-muted">
              Remove?
            </span>
            <DialogAction
              tone="quiet"
              disabled={busy}
              onClick={() => setRemoving(false)}
            >
              Cancel
            </DialogAction>
            <DialogAction
              tone="danger"
              icon={wheel("remove")}
              disabled={busy}
              onClick={() => {
                setRemoving(false);
                act("remove", () => torrentRemove(job.infoHash, false));
              }}
            >
              Keep files
            </DialogAction>
            <DialogAction
              tone="danger"
              icon={wheel("remove-files")}
              disabled={busy}
              onClick={() => {
                setRemoving(false);
                act("remove-files", () => torrentRemove(job.infoHash, true));
              }}
            >
              Delete files
            </DialogAction>
          </div>
        ) : (
          <DialogAction
            tone="quiet"
            className="ml-auto"
            disabled={busy}
            onClick={() => setRemoving(true)}
          >
            Remove…
          </DialogAction>
        )}
      </div>
    </div>
  );
}
