import { cn } from "@/lib/utils";

interface LoaderMarkProps {
  /** The size of the tile; the arrow and the sweep follow it. */
  className?: string;
  /** What is being waited for, for a reader who cannot see the mark. */
  label: string;
}

/**
 * The application's own loading mark.
 *
 * The window's icon is a dark rounded square with a green leaf and a download
 * arrow. The loader is that square: the same arrow, in a tile the size of an
 * icon, with a light band crossing it while work is going. A ring that spins
 * forever says nothing about what is happening; this one reads as the
 * application itself waiting, and its band stops moving when the work is
 * there. The tile keeps its corner and its arrow at every size, so the
 * dialog, the list and the window all show the same mark.
 */
export function LoaderMark({ className, label }: LoaderMarkProps) {
  return (
    <span
      role="img"
      aria-label={label}
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[28%] bg-chrome-row-alt ring-1 ring-chrome-line ring-inset",
        className,
      )}
    >
      <DownloadArrow />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-chrome-title-text/25 to-transparent motion-safe:animate-indeterminate motion-reduce:hidden"
      />
    </span>
  );
}

/** The arrow of the application icon, at the mark's own weight. */
function DownloadArrow() {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
      className="size-[58%] text-chrome-menu-text"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M8 2.6v7.2" />
      <path d="m4.7 6.6 3.3 3.3 3.3-3.3" />
      <path d="M3.6 12.6h8.8" />
    </svg>
  );
}
