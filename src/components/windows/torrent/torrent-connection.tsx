import { useEffect, useState } from "react";

import {
  torrentPortMapping,
  torrentSettings,
  type PortMappingStatus,
  type TorrentSettings,
} from "@/lib/ipc-torrent";

/** The words for what the router is doing with the torrent port. */
function portWords(mapping: PortMappingStatus | null): string {
  if (!mapping) {
    return "—";
  }
  switch (mapping.state) {
    case "mapped":
      return `Open · ${mapping.externalPort}`;
    case "searching":
      return "Opening…";
    case "noGateway":
      return "No router found";
    case "refused":
      return "Refused";
    case "off":
      return "Off";
  }
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <span className="flex items-baseline gap-1">
      <span>{label}</span>
      <span className="font-medium tabular-nums text-chrome-menu-text">
        {value}
      </span>
    </span>
  );
}

/**
 * How the window reaches the swarm: the port, the router's answer, the
 * distributed table and the local network.
 *
 * A torrent that finds nobody is usually a connection question, not a torrent
 * one, and the answer lives in settings the job page never showed. The line
 * is read once when the page opens — the engine keeps these facts in the
 * settings, and they do not change while a job is looked at.
 */
export function TorrentConnection() {
  const [mapping, setMapping] = useState<PortMappingStatus | null>(null);
  const [settings, setSettings] = useState<TorrentSettings | null>(null);

  useEffect(() => {
    let live = true;
    void Promise.all([
      torrentPortMapping().catch(() => null),
      torrentSettings().catch(() => null),
    ]).then(([nextMapping, nextSettings]) => {
      if (!live) {
        return;
      }
      setMapping(nextMapping);
      setSettings(nextSettings);
    });
    return () => {
      live = false;
    };
  }, []);

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-chrome-caption text-chrome-muted">
      <Fact label="Port" value={settings ? `${settings.port}` : "—"} />
      <Fact label="Router" value={portWords(mapping)} />
      <Fact
        label="DHT"
        value={
          settings
            ? settings.dhtNodes.length > 0
              ? `${settings.dhtNodes.length} nodes`
              : "No nodes"
            : "—"
        }
      />
      <Fact
        label="Local network"
        value={settings ? (settings.lpd ? "On" : "Off") : "—"}
      />
    </div>
  );
}
