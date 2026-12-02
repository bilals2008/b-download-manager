import { useEffect, useMemo, useRef, useState } from "react";

import { listDownloads, onDownloadUpdate } from "@/lib/ipc";
import { miniDownloads, miniSummary } from "@/lib/mini";
import { nextSpeedSample, type SpeedSample } from "@/lib/speed";
import { ACTIVE_STATUSES, type DownloadInfo } from "@/types";

/**
 * The panel's live view of the engine.
 *
 * The list is loaded once, then follows the same `download://update` event the
 * main window reads. A row that finishes leaves the panel: it is a window for
 * transfers in flight, not a second history. Rates are measured from the byte
 * counts the engine reports, with a one-second tick so a stalled transfer
 * coasts down instead of showing its last speed forever.
 */
export function useMiniDownloads() {
  const [downloads, setDownloads] = useState<DownloadInfo[]>([]);
  const [speeds, setSpeeds] = useState<Record<number, number>>({});
  const samples = useRef(new Map<number, SpeedSample>());

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;

    const drop = (id: number) => {
      samples.current.delete(id);
      setSpeeds((current) => {
        if (!(id in current)) return current;
        const next = { ...current };
        delete next[id];
        return next;
      });
    };

    void listDownloads()
      .then((list) => {
        if (!active) return;
        const now = Date.now();
        for (const info of list) {
          samples.current.set(info.id, {
            downloaded: info.downloaded,
            at: now,
            speed: 0,
            running: info.status === "running",
          });
        }
        setDownloads(list);
      })
      .catch(() => {
        // An engine that does not answer leaves the panel empty; the next
        // event or the next open fills it in.
      });

    void onDownloadUpdate((info) => {
      if (!active) return;
      const sample = nextSpeedSample(
        samples.current.get(info.id),
        info.downloaded,
        info.status === "running",
        Date.now(),
      );
      samples.current.set(info.id, sample);
      setSpeeds((current) => ({ ...current, [info.id]: sample.speed }));
      setDownloads((current) => {
        const index = current.findIndex((item) => item.id === info.id);
        if (ACTIVE_STATUSES.includes(info.status)) {
          if (index < 0) return [...current, info];
          const next = current.slice();
          next[index] = info;
          return next;
        }
        if (index < 0) return current;
        return current.filter((item) => item.id !== info.id);
      });
      if (!ACTIVE_STATUSES.includes(info.status)) {
        drop(info.id);
      }
    })
      .then((stop) => {
        if (active) {
          unlisten = stop;
        } else {
          stop();
        }
      })
      .catch(() => {
        // The panel still shows what was loaded when it opened.
      });

    const timer = window.setInterval(() => {
      const now = Date.now();
      setSpeeds((current) => {
        let changed = false;
        const next = { ...current };
        for (const [id, sample] of samples.current) {
          if (!sample.running) continue;
          const folded = nextSpeedSample(sample, sample.downloaded, true, now);
          samples.current.set(id, folded);
          if (Math.abs((next[id] ?? 0) - folded.speed) >= 1) {
            next[id] = folded.speed;
            changed = true;
          }
        }
        return changed ? next : current;
      });
    }, 1000);

    return () => {
      active = false;
      window.clearInterval(timer);
      unlisten?.();
    };
  }, []);

  const rows = useMemo(() => miniDownloads(downloads), [downloads]);
  const summary = useMemo(() => miniSummary(rows, speeds), [rows, speeds]);

  return { rows, speeds, summary };
}
