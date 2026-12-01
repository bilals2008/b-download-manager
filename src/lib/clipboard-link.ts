/**
 * A copied link, as the corner notice shows it.
 *
 * The watch itself is the backend's (`src-tauri/src/clipboard.rs`): it polls
 * the clipboard, keeps one address per copy on the reader's protocol list, and
 * drops anything with a second word in it. What is left is the window's own two
 * questions — is this address one the notice may offer, and does the list
 * already hold it — and the two lines that name it on the card.
 */

import { sameAddress } from "./downloads";

/** The longest address a link may be, the same cap the watch applies. */
const MAX_LINK = 4096;

/**
 * Whether a copied address is one the notice may offer.
 *
 * The protocol list is already applied where the clipboard is read; this is the
 * shape of the thing itself, so a line of a document that reached the window
 * some other way is still not offered as a download.
 */
export function isWatchableLink(url: string): boolean {
  const link = url.trim();
  if (!link || link.length > MAX_LINK || /\s/.test(link)) {
    return false;
  }
  try {
    new URL(link);
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether the list already holds this address, in any state.
 *
 * The two are compared the way every other address in the application is, so a
 * link saved with a trailing slash and offered without one is the same file
 * twice, not two downloads.
 */
export function alreadyInList(
  downloads: readonly { url: string }[],
  url: string,
): boolean {
  return downloads.some((item) => sameAddress(item.url, url));
}

/** The host the link points at, or nothing when it cannot be read. */
export function linkHost(url: string): string {
  try {
    return new URL(url.trim()).host;
  } catch {
    return "";
  }
}
