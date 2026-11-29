import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * The design system's own font sizes.
 *
 * tailwind-merge reads an unknown `text-*` class as a text colour, so before
 * these were declared it dropped `text-chrome-micro` or `text-chrome-caption`
 * whenever the same element also named a colour — leaving the browser's 16px
 * behind. Teaching it about the two tokens keeps size and colour independent.
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [{ text: ["chrome-micro", "chrome-caption"] }],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const UNITS = ["B", "KB", "MB", "GB", "TB"];

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = value < 10 && unit > 0 ? 1 : 0;
  return `${value.toFixed(digits)} ${UNITS[unit]}`;
}

export function formatPercent(downloaded: number, total: number): number {
  if (!total) {
    return 0;
  }
  return Math.min(100, Math.round((downloaded / total) * 100));
}
