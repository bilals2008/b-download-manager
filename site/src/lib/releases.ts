// Where the app is published, and which file a visitor should get.
//
// The build reads the newest release and the pages link straight to its files.
// The client script also asks GitHub again at runtime and swaps in any newer
// asset, while the baked links keep working when GitHub cannot be reached.

export const REPO = "bilals2008/b-download-manager";
export const RELEASES_URL = `https://github.com/${REPO}/releases/latest`;

/// The published Firefox add-on. Chrome, Edge and Safari are not in a store
/// yet, so every other build is installed from the repository.
export const FIREFOX_ADDON_URL =
  "https://addons.mozilla.org/en-US/firefox/addon/b-download-manager/";

/// What the other browsers follow: the install steps on the docs site.
export const EXTENSION_INSTALL_URL = "/installation/#browser-extension";

const API_URL = `https://api.github.com/repos/${REPO}/releases/latest`;
const CACHE_KEY = "bdm-latest-release";

export type Platform = "windows" | "macos" | "linux" | "other";

export interface ReleaseAsset {
  name: string;
  url: string;
}

export interface Release {
  /// The git tag of the newest release, e.g. `v0.1.3`.
  version: string;
  assets: ReleaseAsset[];
}

export const platformNames: Record<Exclude<Platform, "other">, string> = {
  windows: "Windows",
  macos: "macOS",
  linux: "Linux",
};

/// The visitor's desktop OS. Phones and tablets are "other": there is no build.
export function detectPlatform(): Platform {
  const navigatorData = navigator as Navigator & {
    userAgentData?: { platform?: string };
  };
  const hint = navigatorData.userAgentData?.platform || navigator.platform || "";
  const agent = navigator.userAgent;

  if (/android|iphone|ipad|ipod/i.test(agent)) return "other";
  if (/^win/i.test(hint) || /windows/i.test(agent)) return "windows";
  // "Darwin" also contains "win", so the platform hint is matched from the start.
  if (/^mac/i.test(hint) || /macintosh/i.test(agent)) return "macos";
  if (/linux|x11/i.test(hint) || /linux/i.test(agent)) return "linux";
  return "other";
}

/// The release file for a platform, preferring the friendliest installer.
export function pickAsset(
  assets: ReleaseAsset[],
  platform: Platform,
): ReleaseAsset | undefined {
  const files = assets.filter((asset) => !asset.name.endsWith(".sig"));
  const match = (pattern: RegExp) => files.find((asset) => pattern.test(asset.name));

  if (platform === "windows") return match(/-setup\.exe$/i) ?? match(/\.exe$/i);
  if (platform === "linux") return match(/\.appimage$/i) ?? match(/\.deb$/i);
  if (platform === "macos") return match(/\.dmg$/i);
  return undefined;
}

/// The GitHub API allows cross-origin reads but rate-limits them per address.
async function fetchFromApi(): Promise<Release | undefined> {
  try {
    const response = await fetch(API_URL, {
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!response.ok) return undefined;

    const data = (await response.json()) as {
      tag_name?: string;
      assets?: { name: string; browser_download_url: string }[];
    };
    return {
      version: data.tag_name ?? "",
      assets: (data.assets ?? []).map((asset) => ({
        name: asset.name,
        url: asset.browser_download_url,
      })),
    };
  } catch {
    // Offline or blocked.
    return undefined;
  }
}

/// The release page and its asset list as plain HTML. The API can be rate
/// limited on a shared build address; the HTML pages are not, so the build
/// still knows each file's direct link. Runs on the server only (no CORS).
async function fetchFromHtml(): Promise<Release | undefined> {
  if (typeof window !== "undefined") return undefined;

  try {
    const latest = await fetch(`https://github.com/${REPO}/releases/latest`, {
      redirect: "follow",
    });
    if (!latest.ok) return undefined;

    const tag = decodeURIComponent(latest.url.split("/tag/")[1] ?? "").split(
      /[?#]/,
    )[0];
    if (!tag) return undefined;

    const fragment = await fetch(
      `https://github.com/${REPO}/releases/expanded_assets/${encodeURIComponent(tag)}`,
    );
    if (!fragment.ok) return undefined;

    const html = await fragment.text();
    const assets: ReleaseAsset[] = [];
    const seen = new Set<string>();

    for (const match of html.matchAll(
      /href="(\/[^"]+\/releases\/download\/[^"]+)"/g,
    )) {
      const path = match[1].replace(/&amp;/g, "&");
      const name = decodeURIComponent(path.split("/").pop() ?? "");
      if (!name || seen.has(name)) continue;
      seen.add(name);
      assets.push({ name, url: `https://github.com${path}` });
    }

    if (!assets.length) return undefined;
    return { version: tag, assets };
  } catch {
    return undefined;
  }
}

/// The newest published release, cached for the browser session and for the
/// current build pass. The API is tried first; the HTML pages answer when the
/// API is rate limited.
let pending: Promise<Release | undefined> | undefined;

async function loadLatestRelease(): Promise<Release | undefined> {
  const cache = typeof sessionStorage === "undefined" ? undefined : sessionStorage;

  try {
    const cached = cache?.getItem(CACHE_KEY);
    if (cached) return JSON.parse(cached) as Release;
  } catch {
    // A blocked sessionStorage costs the cache, not the download.
  }

  const release = (await fetchFromApi()) ?? (await fetchFromHtml());
  if (!release) return undefined;

  try {
    cache?.setItem(CACHE_KEY, JSON.stringify(release));
  } catch {
    // Same: caching is only an optimisation.
  }

  return release;
}

export function latestRelease(): Promise<Release | undefined> {
  if (!pending) pending = loadLatestRelease();
  return pending;
}
