import { useState } from "react";

import { Tooltip } from "@/components/ui/tooltip";
import { formatSpeed } from "@/lib/downloads";
import type { TorrentPeer } from "@/lib/ipc-torrent";
import { cn } from "@/lib/utils";

interface PeersTableProps {
  /** The peers to show, in the order they are given. */
  peers: readonly TorrentPeer[];
  /** Draw the table for the summary page: one line a peer, no sticky head,
   * no zebra, so it sits quietly under the piece map. */
  compact?: boolean;
}

/** The column the table is in, and which way it runs. */
type PeerSort =
  | { key: "peer" | "client" | "have" | "down" | "up"; desc: boolean }
  | null;

/** The head of a table of the window: small, quiet and sticky. */
const HEAD =
  "sticky top-0 z-10 bg-chrome-row-alt py-1.5 text-chrome-micro font-normal text-chrome-muted";
const COMPACT_HEAD = "py-1 text-chrome-caption font-normal text-chrome-muted";

const COLUMNS: readonly {
  key: NonNullable<PeerSort>["key"];
  label: string;
  className: string;
}[] = [
  { key: "peer", label: "Peer", className: "" },
  { key: "client", label: "Client", className: "w-32" },
  { key: "have", label: "Have", className: "w-14 text-right" },
  { key: "down", label: "Down", className: "w-20 text-right" },
  { key: "up", label: "Up", className: "w-20 pr-2 text-right" },
];

/** The peers in the order the reader asked for. */
function ordered(
  peers: readonly TorrentPeer[],
  sort: PeerSort,
): readonly TorrentPeer[] {
  if (!sort) {
    return peers;
  }
  const direction = sort.desc ? -1 : 1;
  return [...peers].sort((a, b) => {
    switch (sort.key) {
      case "peer":
        return a.address.localeCompare(b.address) * direction;
      case "client":
        return a.client.localeCompare(b.client) * direction;
      case "have":
        return (a.progress - b.progress) * direction;
      case "down":
        return (a.downSpeed - b.downSpeed) * direction;
      case "up":
        return (a.upSpeed - b.upSpeed) * direction;
    }
  });
}

/**
 * The peers of a job: the computers that share it.
 *
 * A peer that is connected carries the accent dot; one that is only known is
 * grey and waiting for its turn. A peer that sends nothing says so with a
 * dash instead of a zero, because a zero speed is a number and no traffic is
 * the absence of one.
 *
 * Every column sorts. The given order — connected first, then the fastest —
 * is what the table shows until the reader picks a column, and a column is
 * let go by picking it a third time.
 */
export function PeersTable({ peers, compact = false }: PeersTableProps) {
  const [sort, setSort] = useState<PeerSort>(null);

  const head = compact ? COMPACT_HEAD : HEAD;
  const row = compact ? "py-1" : "py-1.5";
  const note = compact
    ? "text-chrome-caption text-chrome-muted"
    : "text-chrome-micro text-chrome-muted";

  function pick(key: NonNullable<PeerSort>["key"]) {
    setSort((current) =>
      current?.key === key
        ? current.desc
          ? null
          : { key, desc: true }
        : { key, desc: false },
    );
  }

  return (
    <table
      className={`w-full table-fixed border-collapse ${compact ? "text-chrome-micro" : "text-xs"}`}
    >
      <thead>
        <tr className="text-left">
          {COLUMNS.map((column) => {
            const active = sort?.key === column.key;
            return (
              <th
                key={column.key}
                scope="col"
                aria-sort={
                  active ? (sort?.desc ? "descending" : "ascending") : "none"
                }
                className={cn(head, column.className, column.key === "peer" && "pl-1")}
              >
                <button
                  type="button"
                  onClick={() => pick(column.key)}
                  className={cn(
                    "flex w-full items-center gap-1 font-normal transition-colors hover:text-chrome-menu-text focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none",
                    column.className.includes("text-right") && "justify-end",
                    active ? "text-chrome-menu-text" : "text-chrome-muted",
                  )}
                >
                  {column.label}
                  {active ? (
                    <span aria-hidden="true" className="text-chrome-caption">
                      {sort?.desc ? "↓" : "↑"}
                    </span>
                  ) : null}
                </button>
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {ordered(peers, sort).map((peer) => (
          <tr
            key={peer.address}
            className={
              compact
                ? "hover:bg-chrome-menu-hover"
                : "odd:hover:bg-chrome-popup-hover even:bg-chrome-row-alt even:hover:bg-chrome-popup-hover"
            }
          >
            <td className={`${row} pr-3 pl-1`}>
              <span className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`size-1.5 shrink-0 rounded-full ${peer.connected ? "bg-chrome-focus" : "bg-chrome-line"}`}
                />
                <span className="sr-only">
                  {peer.connected ? "Connected:" : "Known:"}
                </span>
                <Tooltip content={peer.address} className="min-w-0 flex-1">
                  <span className="block truncate tabular-nums text-chrome-menu-text">
                    {peer.address}
                  </span>
                </Tooltip>
              </span>
            </td>
            <td className={`${row} w-32 pr-3`}>
              {peer.client ? (
                <Tooltip content={peer.client} className="w-full">
                  <span
                    className={`block truncate ${compact ? "text-chrome-caption text-chrome-muted" : "text-chrome-micro text-chrome-muted"}`}
                  >
                    {peer.client}
                  </span>
                </Tooltip>
              ) : (
                <span className={note}>—</span>
              )}
            </td>
            <td className={`${row} w-14 text-right tabular-nums ${note}`}>
              {Math.round(peer.progress * 100)}%
            </td>
            <td className={`${row} w-20 text-right tabular-nums ${note}`}>
              {peer.downSpeed > 0 ? formatSpeed(peer.downSpeed) : "—"}
            </td>
            <td className={`${row} w-20 pr-2 text-right tabular-nums ${note}`}>
              {peer.upSpeed > 0 ? formatSpeed(peer.upSpeed) : "—"}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
