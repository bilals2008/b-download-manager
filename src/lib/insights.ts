import type { Download } from "@/lib/downloads";

/** One category row of the insights window. */
export interface CategorySlice {
  name: string;
  count: number;
  bytes: number;
  /** Share of the bytes every download adds up to, 0..1. */
  share: number;
}

/** One site row of the insights window. */
export interface HostSlice {
  host: string;
  count: number;
  bytes: number;
}

/** Downloads that name the same address, or the same file name and size. */
export interface DuplicateGroup {
  key: string;
  kind: "link" | "name";
  label: string;
  ids: number[];
  bytes: number;
}

/** One day of the recent activity strip. */
export interface DaySlice {
  /** Three-letter weekday of the day. */
  label: string;
  /** Local midnight of the day, in epoch milliseconds. */
  start: number;
  count: number;
  bytes: number;
}

export interface Insights {
  total: number;
  completed: number;
  active: number;
  failed: number;
  queued: number;
  paused: number;
  /** Bytes of every finished download. */
  completedBytes: number;
  /** Bytes of every download in the list. */
  totalBytes: number;
  /** Bytes per second of every download running now. */
  activeSpeed: number;
  /** Average size of a finished download, 0 when none finished. */
  averageSize: number;
  largest: Download | null;
  categories: CategorySlice[];
  hosts: HostSlice[];
  duplicates: DuplicateGroup[];
  activity: DaySlice[];
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/** Bytes a row stands for: its full size, or what is on disk when unknown. */
function bytesOf(item: Download): number {
  if (item.size > 0) {
    return item.size;
  }
  return Math.max(0, item.downloaded);
}

/** The site a link asks, without `www.`, or "Direct link" when it has none. */
export function hostOf(url: string): string {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    return host || "Direct link";
  } catch {
    return "Direct link";
  }
}

/** Start of the local day `offset` days before `now`. */
function dayStart(now: number, offset: number): number {
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - offset);
  return date.getTime();
}

/** The numbers behind the insights window, from the download list alone. */
export function buildInsights(
  downloads: readonly Download[],
  now = Date.now(),
): Insights {
  const total = downloads.length;
  let completed = 0;
  let active = 0;
  let failed = 0;
  let queued = 0;
  let paused = 0;
  let completedBytes = 0;
  let totalBytes = 0;
  let activeSpeed = 0;
  let largest: Download | null = null;
  let largestBytes = -1;

  const categoryMap = new Map<string, { count: number; bytes: number }>();
  const hostMap = new Map<string, { count: number; bytes: number }>();
  const linkMap = new Map<string, number[]>();
  const nameMap = new Map<string, number[]>();

  for (const item of downloads) {
    const bytes = bytesOf(item);
    totalBytes += bytes;
    if (item.status === "completed") {
      completed += 1;
      completedBytes += bytes;
    } else if (item.status === "downloading") {
      active += 1;
      activeSpeed += Math.max(0, item.speed);
    } else if (item.status === "error") {
      failed += 1;
    } else if (item.status === "queued") {
      queued += 1;
    } else if (item.status === "paused") {
      paused += 1;
    }

    if (bytes > largestBytes) {
      largestBytes = bytes;
      largest = item;
    }

    const category = categoryMap.get(item.category) ?? { count: 0, bytes: 0 };
    category.count += 1;
    category.bytes += bytes;
    categoryMap.set(item.category, category);

    const host = hostOf(item.url);
    const site = hostMap.get(host) ?? { count: 0, bytes: 0 };
    site.count += 1;
    site.bytes += bytes;
    hostMap.set(host, site);

    const link = item.url.trim();
    if (link) {
      linkMap.set(link, [...(linkMap.get(link) ?? []), item.id]);
    }
    const name = `${item.fileName.trim().toLowerCase()}:${item.size}`;
    if (item.fileName.trim()) {
      nameMap.set(name, [...(nameMap.get(name) ?? []), item.id]);
    }
  }

  const categories: CategorySlice[] = [...categoryMap.entries()]
    .map(([name, value]) => ({
      name,
      count: value.count,
      bytes: value.bytes,
      share: totalBytes > 0 ? value.bytes / totalBytes : 0,
    }))
    .sort(
      (left, right) =>
        right.bytes - left.bytes ||
        right.count - left.count ||
        left.name.localeCompare(right.name),
    );

  const hosts: HostSlice[] = [...hostMap.entries()]
    .map(([host, value]) => ({ host, count: value.count, bytes: value.bytes }))
    .sort(
      (left, right) =>
        right.bytes - left.bytes ||
        right.count - left.count ||
        left.host.localeCompare(right.host),
    );

  const duplicates: DuplicateGroup[] = [];
  const seen = new Set<string>();
  const addGroup = (
    kind: DuplicateGroup["kind"],
    label: string,
    ids: number[],
  ) => {
    if (ids.length < 2) {
      return;
    }
    const key = `${kind}:${label}`;
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    const bytes = downloads
      .filter((item) => ids.includes(item.id))
      .reduce((sum, item) => sum + bytesOf(item), 0);
    duplicates.push({ key, kind, label, ids, bytes });
  };
  for (const [url, ids] of linkMap) {
    addGroup("link", url, ids);
  }
  for (const [name, ids] of nameMap) {
    addGroup("name", name.split(":")[0], ids);
  }
  duplicates.sort(
    (left, right) =>
      right.ids.length - left.ids.length ||
      right.bytes - left.bytes ||
      left.label.localeCompare(right.label),
  );

  const activity: DaySlice[] = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const start = dayStart(now, offset);
    const end = dayStart(now, offset - 1);
    let count = 0;
    let bytes = 0;
    for (const item of downloads) {
      if (item.addedAt >= start && item.addedAt < end) {
        count += 1;
        bytes += bytesOf(item);
      }
    }
    activity.push({
      label: WEEKDAYS[new Date(start).getDay()],
      start,
      count,
      bytes,
    });
  }

  return {
    total,
    completed,
    active,
    failed,
    queued,
    paused,
    completedBytes,
    totalBytes,
    activeSpeed,
    averageSize: completed > 0 ? completedBytes / completed : 0,
    largest: largestBytes >= 0 ? largest : null,
    categories,
    hosts,
    duplicates,
    activity,
  };
}
