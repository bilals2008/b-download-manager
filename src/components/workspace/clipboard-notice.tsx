import { useEffect, useRef } from "react";

import { DownloadGlyph } from "@/components/icons/ui-icons";
import { DialogAction } from "@/components/ui/dialog-action";
import { linkHost } from "@/lib/clipboard-link";
import { fileNameFromUrl } from "@/lib/downloads";

interface ClipboardNoticeProps {
  /** A link the clipboard watch offered, before the reader answered. */
  link: string | null;
  /** Take the address into the add dialog. */
  onAdd: (link: string) => void;
  /** Not now: the address is not offered again until it is copied again. */
  onDismiss: () => void;
  /** Stop watching the clipboard, from where the link was offered. */
  onTurnOff: () => void;
}

/** How long the card waits for an answer before it puts itself away. */
const DWELL_MS = 20_000;

/**
 * The small surface a copied download link announces itself on.
 *
 * It is not a window: it never takes the keyboard, it never covers the list for
 * long, and it goes away on its own. The address is offered rather than started
 * — Add download opens the add dialog with it in place, which is the one path a
 * download is created by, so a link that needs a folder or a different name is
 * still one click from there.
 *
 * A link the list already holds and a line that is not an address never reach
 * this card: `App.tsx` drops them when the watch reports them (`alreadyInList`,
 * `isWatchableLink`).
 */
export function ClipboardNotice({
  link,
  onAdd,
  onDismiss,
  onTurnOff,
}: ClipboardNoticeProps) {
  // The timer is the only thing that outlives a render here, so the callback
  // it fires is read at that moment rather than captured with the effect.
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;

  useEffect(() => {
    if (!link) {
      return;
    }
    const timer = window.setTimeout(() => dismissRef.current(), DWELL_MS);
    return () => window.clearTimeout(timer);
  }, [link]);

  if (!link) {
    return null;
  }

  const name = fileNameFromUrl(link);
  const host = linkHost(link);

  return (
    <div
      role="region"
      aria-label="Copied download link"
      className="fixed top-16 right-4 z-50 w-[21rem] rounded-lg bg-chrome-popup p-3 text-chrome-menu-text shadow-float motion-safe:animate-details-in motion-reduce:animate-none"
    >
      <div className="flex items-start gap-2.5">
        <DownloadGlyph className="mt-0.5 size-5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-chrome-title-text">
            Download link copied
          </p>
          <p
            className="mt-0.5 truncate text-chrome-micro text-chrome-menu-text"
            title={link}
          >
            {name}
          </p>
          {host ? (
            <p className="truncate text-chrome-micro text-chrome-muted">
              {host}
            </p>
          ) : null}
          <div className="mt-2.5 flex flex-wrap gap-2">
            <DialogAction tone="primary" onClick={() => onAdd(link)}>
              Add download
            </DialogAction>
            <DialogAction tone="quiet" onClick={onDismiss}>
              Not now
            </DialogAction>
          </div>
          <button
            type="button"
            onClick={onTurnOff}
            className="mt-2 rounded-chrome text-chrome-micro text-chrome-muted underline-offset-2 transition-colors hover:text-chrome-menu-text hover:underline focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none"
          >
            Stop watching the clipboard
          </button>
        </div>
      </div>
    </div>
  );
}
