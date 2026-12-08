/*
  Reading the media out of a page.

  A media element can name its own file, but a player that streams through Media
  Source Extensions only holds a blob: URL, which means nothing outside the tab.
  Those players still fetch the real file, so the requests the page makes are
  read as well: an address with an itag, or a plain media file. A manifest for
  HLS or DASH is still not a file the engine can mux, so it is not offered. The
  content script decides when to call these; only the capture store is state,
  and that store belongs to one page: a site that navigates without reloading
  the document swaps the video in place, and the requests of the video that was
  left behind would otherwise be offered again with addresses that expired.
*/

/** How many direct addresses one video may offer. */
const BDM_SOURCES_PER_ELEMENT = 4;

/** How many media a popup lists. */
const BDM_PAGE_MEDIA_LIMIT = 24;

/** How many stream addresses a page remembers. */
const BDM_CAPTURED_LIMIT = 12;

/** Titles a site uses for its own frame rather than for the video. */
const BDM_GENERIC_TITLES = [
  /^facebook$/i,
  /^watch$/i,
  /log in or sign up/i,
  /^youtube$/i,
  /^video$/i,
];

/**
 * The page's own name for the video, or "" when it names nothing.
 *
 * A site appends its own name to a video title ("My clip | Facebook",
 * "My clip - YouTube"). What is left is the title, but only when it is the
 * video's: a feed, a watch frame or a sign-in page carries the site's name
 * instead, and saving a file under "Facebook" is how a download loses its
 * title.
 */
function bdmPageTitle() {
  let title = String(document.title || "");
  for (const suffix of [" | Facebook", " - Facebook", " - YouTube"]) {
    if (title.endsWith(suffix)) title = title.slice(0, -suffix.length);
  }
  title = title.replace(/\s+/g, " ").trim();
  return BDM_GENERIC_TITLES.some((pattern) => pattern.test(title)) ? "" : title;
}

/** The page title, as a name for a stream the URL cannot name. */
function bdmPageName() {
  const title = bdmPageTitle();
  return title ? title.slice(0, 90) : "Video";
}

/**
 * A video's own caption on a page that shows several videos at once.
 *
 * A feed names its videos in the post each one sits in, not in the document
 * title: the post's message is the video's title as the reader sees it.
 */
function bdmVideoCaption(video) {
  if (!video || typeof video.closest !== "function") return "";
  const article = video.closest('[role="article"]') || video.closest("article");
  const scope = article || video.parentElement;
  if (!scope || typeof scope.querySelector !== "function") return "";
  for (const selector of [
    '[data-ad-preview="message"]',
    '[data-testid="post_message"]',
    "h1",
    "h2",
  ]) {
    const node = scope.querySelector(selector);
    const text = String(node?.textContent || "").replace(/\s+/g, " ").trim();
    if (text) return text.slice(0, 90);
  }
  return "";
}

/**
 * The name of the video the pointer is on.
 *
 * The post it sits in answers first, because that is the video's own name on a
 * page with more than one; the page's title is the name of the only video on a
 * page that has just one.
 */
function bdmVideoTitle(video) {
  const caption = bdmVideoCaption(video);
  if (caption) return caption;
  return bdmPageName();
}

/** The addresses of one video or audio element that can be downloaded. */
function bdmSourcesFor(element) {
  const urls = [];
  if (!element || element.mediaKeys) {
    // A protected element has no address the application may read, and the
    // browser will not hand one over either.
    return urls;
  }

  const add = (value) => {
    if (!value) return;
    try {
      const url = new URL(value, location.href);
      // An element can name one byte range of the file it plays; the app
      // needs the whole-file address.
      const href = bdmFullMediaUrl(url.href);
      if (!bdmIsDownloadableSource(href)) return;
      if (!urls.includes(href)) urls.push(href);
    } catch {
      // A malformed address is not worth showing.
    }
  };

  add(element.currentSrc);
  add(element.src);
  for (const source of element.querySelectorAll("source")) add(source.src);

  return urls.slice(0, BDM_SOURCES_PER_ELEMENT);
}

/* ------------------------------------------------- the requests a player made */

/** Streams the page fetched, in the order they were seen, one per itag. */
const captured = [];
const capturedKeys = new Set();
/** The manifests the page fetched, so the app can list their qualities. */
const capturedManifests = [];
const capturedManifestKeys = new Set();
let watchingRequests = false;

/** The page the streams belong to, and the size the resource buffer takes. */
let capturedPage = "";
const BDM_RESOURCE_BUFFER = 2000;

/** The address of the page, without the fragment a player appends. */
function bdmCapturePage() {
  return String(location.href || "").split("#")[0];
}

/** Forget every stream the page offered. */
function bdmResetMediaCapture() {
  captured.length = 0;
  capturedKeys.clear();
  capturedManifests.length = 0;
  capturedManifestKeys.clear();
}

/**
 * Keep the capture to the page it belongs to.
 *
 * A player that navigates inside the document (YouTube's watch page is the
 * clearest example) changes the address before it loads the next video. The
 * streams of the previous one are dropped here, so the button never offers a
 * download that has already expired. Returns true when the list was reset.
 */
function bdmCaptureSyncPage() {
  const page = bdmCapturePage();
  if (page === capturedPage) return false;
  capturedPage = page;
  bdmResetMediaCapture();
  return true;
}

/** The complete files the player itself asked for. */
function bdmPlayedMediaUrls() {
  const files = [];
  for (const entry of captured) {
    const url = bdmFullMediaUrl(entry.url);
    if (url && !files.includes(url)) files.push(url);
  }
  return files;
}

/** The whole-file address of every stream the page asked for. */
function bdmCapturedSources() {
  const pageSources =
    typeof bdmPageSources === "function" ? bdmPageSources() : [];
  const fullFiles =
    typeof bdmPageHasFullFiles === "function" && bdmPageHasFullFiles();
  const files = captured
    .map((entry) => entry.url)
    // A player that fetched a hundred pieces of one video would otherwise
    // offer a hundred fragments. When the page names its complete files, only
    // those are offered.
    .filter(
      (url) =>
        !(
          fullFiles &&
          typeof bdmPageSourceIsFullFile === "function" &&
          bdmIsMediaLink(url) &&
          !bdmPageSourceIsFullFile(url)
        ),
    );
  return [
    ...new Set([
      ...files,
      ...capturedManifests.map((entry) => entry.url),
      ...pageSources.map((entry) => entry.url),
    ]),
  ];
}

function bdmRememberMediaRequest(url) {
  // A manifest is the one thing the extension reports rather than downloads:
  // the application parses it and offers the qualities inside.
  if (bdmIsManifestUrl(url)) {
    if (capturedManifestKeys.has(url)) return false;
    capturedManifestKeys.add(url);
    capturedManifests.push({ url });
    if (capturedManifests.length > BDM_CAPTURED_LIMIT) {
      const dropped = capturedManifests.shift();
      capturedManifestKeys.delete(dropped.url);
    }
    return true;
  }
  // A player asks for one file a range at a time. The whole-file address is
  // what the application can fetch, and it is also the key two ranges share.
  const full = bdmFullMediaUrl(url);
  if (!bdmIsCapturedMedia(full)) return false;
  if (
    typeof bdmPageHasFullFiles === "function" &&
    bdmPageHasFullFiles() &&
    bdmIsMediaLink(full) &&
    !(typeof bdmPageSourceIsFullFile === "function" && bdmPageSourceIsFullFile(full))
  ) {
    return false;
  }
  const key = bdmMediaKey(full);
  if (capturedKeys.has(key)) return false;

  capturedKeys.add(key);
  captured.push({ url: full, key });
  if (captured.length > BDM_CAPTURED_LIMIT) {
    capturedKeys.delete(captured.shift().key);
  }
  return true;
}

/**
 * Read what the page has already fetched, then follow it as it streams.
 *
 * A range request for a signed address becomes one entry per itag, so the panel
 * offers the file rather than a few megabytes of it.
 */
function bdmWatchMediaRequests(onFound) {
  // A page that moved on is reset before anything is read again, including
  // the call the popup makes after a navigation inside the document.
  bdmCaptureSyncPage();
  if (watchingRequests) return;
  watchingRequests = true;

  // A player is a heavy page: YouTube fills the 250 entry default between the
  // first stream and the next one, and a full buffer silently drops what comes
  // after it. Raising it keeps the streams of a long session readable.
  try {
    performance.setResourceTimingBufferSize?.(BDM_RESOURCE_BUFFER);
  } catch {
    // A browser that refuses the size keeps the default buffer.
  }

  for (const entry of performance.getEntriesByType("resource")) {
    if (bdmRememberMediaRequest(entry.name) && onFound) onFound();
  }

  if (typeof PerformanceObserver !== "function") return;
  try {
    new PerformanceObserver((list) => {
      // A player that navigated inside the document has already dropped the
      // streams of the page it left, and this request belongs to the new one.
      bdmCaptureSyncPage();
      let found = false;
      for (const entry of list.getEntries()) {
        if (bdmRememberMediaRequest(entry.name)) found = true;
      }
      if (found && onFound) onFound();
    }).observe({ entryTypes: ["resource"] });
  } catch {
    // A browser that cannot watch resources keeps what it seeded above.
  }
}

/* ------------------------------------------------------------- the page list */

/** Every downloadable media address on the page, for the popup list. */
function bdmPageMedia() {
  bdmCaptureSyncPage();
  const items = [];
  const seen = new Set();

  const add = (url, kind) => {
    const key = bdmMediaKey(url);
    if (!url || seen.has(key) || items.length >= BDM_PAGE_MEDIA_LIMIT) return;
    seen.add(key);
    const page = bdmPageName();
    items.push({
      url,
      kind,
      label: bdmMediaLabel(url),
      name: bdmMediaName(url, page),
      file: bdmMediaFileName(url, page),
    });
  };

  for (const element of document.querySelectorAll("video, audio")) {
    const kind = element.tagName === "AUDIO" ? "audio" : "video";
    for (const url of bdmSourcesFor(element)) add(url, kind);
  }

  // A player that streams through MSE names no file of its own; the requests
  // it made do.
  for (const url of bdmCapturedSources()) {
    add(url, bdmIsManifestUrl(url) ? "stream" : bdmMediaKind(url) === "audio" ? "audio" : "video");
  }
  // Media links are only read when the popup asks, never on every page
  // mutation, so a long page is not walked on its own.
  if (items.length < BDM_PAGE_MEDIA_LIMIT) {
    for (const link of document.querySelectorAll("a[href]")) {
      if (items.length >= BDM_PAGE_MEDIA_LIMIT) break;
      const href = link.href;
      if (bdmIsMediaLink(href)) add(href, "file");
    }
  }

  return items;
}

/** How many downloadable media this page offers. */
function bdmMediaCount() {
  bdmCaptureSyncPage();
  const keys = new Set(bdmCapturedSources());
  for (const element of document.querySelectorAll("video, audio")) {
    for (const url of bdmSourcesFor(element)) keys.add(bdmMediaKey(url));
  }
  return Math.min(99, keys.size);
}
