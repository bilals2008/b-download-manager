import type { ReactNode } from "react";

/**
 * The small chrome glyphs: controls, menu ticks, chevrons and the settings
 * navigation. Drawn here so the app owns every mark it shows, in one stroke
 * weight, and so no third-party icon set decides how the window looks.
 */

interface GlyphProps {
  className?: string;
}

export function Glyph({
  className,
  children,
  width = 1.5,
}: GlyphProps & { children: ReactNode; width?: number }) {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

export function ChevronDown({ className }: GlyphProps) {
  return (
    <Glyph className={className}>
      <path d="m4 6 4 4 4-4" />
    </Glyph>
  );
}

export function ChevronUp({ className }: GlyphProps) {
  return (
    <Glyph className={className}>
      <path d="m4 10 4-4 4 4" />
    </Glyph>
  );
}

export function ChevronRight({ className }: GlyphProps) {
  return (
    <Glyph className={className}>
      <path d="m6 3.5 4.5 4.5L6 12.5" />
    </Glyph>
  );
}

/** The job list toggle: a frame with a column down its left side. */
export function SidebarGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className}>
      <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2" />
      <path d="M6.25 2.75v10.5" />
    </Glyph>
  );
}

/**
 * The tree disclosure chevron: wider, rounder and a step heavier than the menu
 * arrows, so opening a category reads as a control and not as decoration.
 */
export function DisclosureGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className} width={2}>
      <path d="m6.1 4.1 3.9 3.9-3.9 3.9" />
    </Glyph>
  );
}

export function ChevronsUpDown({ className }: GlyphProps) {
  return (
    <Glyph className={className} width={1.3}>
      <path d="m4.5 6.5 3.5-3.5 3.5 3.5" />
      <path d="m4.5 9.5 3.5 3.5 3.5-3.5" />
    </Glyph>
  );
}

export function CheckGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className} width={1.8}>
      <path d="m3.2 8.4 3.2 3.2 6.4-7" />
    </Glyph>
  );
}

/** The two transfer commands: two bars, and a triangle with a soft corner. */
export function PauseGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className} width={1.7}>
      <path d="M5.6 3.2v9.6M10.4 3.2v9.6" />
    </Glyph>
  );
}

export function PlayGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className} width={1.7}>
      <path d="M5.4 3.1v9.8l7-4.9z" />
    </Glyph>
  );
}

/**
 * A list of videos: a playing frame with the next row waiting under it.
 *
 * A playlist is not a document, and the plain page it used to be drawn as
 * read as a text file that could not be played. The frame and the row below
 * it say what the address is before its name is read.
 */
export function PlaylistGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className}>
      <rect x="1.8" y="2.4" width="12.4" height="8.2" rx="1.9" />
      <path d="M6.9 4.9v3.2l3-1.6z" />
      <path d="M4.4 13.1h7.2" />
    </Glyph>
  );
}

export function CloseGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className}>
      <path d="M4.2 4.2l7.6 7.6M11.8 4.2l-7.6 7.6" />
    </Glyph>
  );
}

export function SearchGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className}>
      <circle cx="7" cy="7" r="4.2" />
      <path d="m10.2 10.2 3.1 3.1" />
    </Glyph>
  );
}

export function PlusGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className} width={1.7}>
      <path d="M8 3.2v9.6M3.2 8h9.6" />
    </Glyph>
  );
}

export function DownloadGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className} width={1.7}>
      <path d="M8 2.8v7.6" />
      <path d="m4.4 7.2 3.6 3.6 3.6-3.6" />
      <path d="M2.8 12.4v.8h10.4v-.8" />
    </Glyph>
  );
}

/**
 * A window dropping into the tray.
 *
 * The window outline is what tells this apart from a download button: the
 * arrow leaves a window, it does not fetch a file. The line at the foot is the
 * tray the window goes into.
 */
export function MinimizeToTrayGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className}>
      <rect x="3.2" y="2.4" width="9.6" height="5.8" rx="1.3" />
      <path d="M8 9v3.2" />
      <path d="m6.3 10.6 1.7 1.7 1.7-1.7" />
      <path d="M3 14.8h10" />
    </Glyph>
  );
}

/**
 * The magnet: the one mark everyone reads as a torrent.
 *
 * The body is an arch with a band across it, so it stays a magnet at 14px
 * beside a file name, where the two poles of a drawn magnet become noise.
 */
export function TorrentGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className} width={1.6}>
      <path d="M4.1 13.2V6.6a3.9 3.9 0 0 1 7.8 0v6.6" />
      <path d="M4.1 10h7.8" />
    </Glyph>
  );
}

/** The torrent tabs: one small mark each, at the same weight as the rest. */
export type TorrentGlyphKind =
  | "overview"
  | "files"
  | "pieces"
  | "peers"
  | "trackers";

export function TorrentTabGlyph({
  kind,
  className,
}: GlyphProps & { kind: TorrentGlyphKind }) {
  return (
    <Glyph className={className}>
      {kind === "overview" ? (
        <>
          <rect x="2.4" y="2.8" width="11.2" height="10.4" rx="1.6" />
          <path d="M2.4 6.4h11.2" />
        </>
      ) : kind === "files" ? (
        <>
          <path d="M4 2.6h5.1l2.9 2.9v7.9H4Z" />
          <path d="M9.1 2.6v2.9h2.9" />
          <path d="M6 8.4h4M6 10.6h4" />
        </>
      ) : kind === "pieces" ? (
        <>
          <rect x="2.8" y="2.8" width="4" height="4" rx="0.8" />
          <rect x="9.2" y="2.8" width="4" height="4" rx="0.8" />
          <rect x="2.8" y="9.2" width="4" height="4" rx="0.8" />
          <rect x="9.2" y="9.2" width="4" height="4" rx="0.8" />
        </>
      ) : kind === "peers" ? (
        <>
          <circle cx="6" cy="5.6" r="2.1" />
          <path d="M2.6 12.6c0-1.9 1.5-3.2 3.4-3.2s3.4 1.3 3.4 3.2" />
          <path d="M10.4 4.2a2 2 0 0 1 0 3.6" />
          <path d="M11.6 9.6c1.1.4 1.8 1.5 1.8 3" />
        </>
      ) : (
        <>
          <circle cx="8" cy="12.4" r="1.3" />
          <path d="M5.1 9.6a4.1 4.1 0 0 1 5.8 0" />
          <path d="M2.9 7.2a7.2 7.2 0 0 1 10.2 0" />
        </>
      )}
    </Glyph>
  );
}

export function SpinnerGlyph({ className }: GlyphProps) {
  return (
    <Glyph className={className} width={1.8}>
      <path d="M8 2.2a5.8 5.8 0 1 1-5.8 5.8" />
    </Glyph>
  );
}

/** The settings pages. One glyph per page, all at the same weight. */
export type SettingsGlyphKind =
  | "general"
  | "appearance"
  | "toolbar"
  | "shortcuts"
  | "tips"
  | "file-types"
  | "save-to"
  | "downloads"
  | "connection"
  | "proxy"
  | "sites"
  | "dial-up"
  | "sounds"
  | "planned"
  | "browser"
  | "advanced"
  | "about";

export function SettingsGlyph({
  kind,
  className,
}: GlyphProps & { kind: SettingsGlyphKind }) {
  switch (kind) {
    case "shortcuts":
      return (
        <Glyph className={className}>
          <rect x="1.8" y="4.2" width="12.4" height="7.6" rx="1.6" />
          <path d="M4.6 6.8h.01M7 6.8h.01M9.4 6.8h.01M11.6 6.8h.01M5.6 9.3h4.8" />
        </Glyph>
      );
    case "file-types":
      return (
        <Glyph className={className}>
          <path d="M4.6 1.9h3.9l2.9 2.9v9.3H4.6z" />
          <path d="M8.5 2v2.9h2.9" />
        </Glyph>
      );
    case "save-to":
      return (
        <Glyph className={className}>
          <path d="M2.2 5.6A1.6 1.6 0 0 1 3.8 4h3l1.3 1.5h4.1a1.6 1.6 0 0 1 1.6 1.6v5.5a1.6 1.6 0 0 1-1.6 1.6H3.8a1.6 1.6 0 0 1-1.6-1.6z" />
          <path d="M8 7.4v3.9M6.3 9.7 8 11.4l1.7-1.7" />
        </Glyph>
      );
    case "downloads":
      return <DownloadGlyph className={className} />;
    case "connection":
      return (
        <Glyph className={className}>
          <path d="M4.6 5.2h6.8M4.6 10.8h6.8" />
          <path d="M2.6 3.6v3.2M13.4 9.2v3.2" />
          <circle cx="12" cy="5.2" r="1.5" />
          <circle cx="4" cy="10.8" r="1.5" />
        </Glyph>
      );
    case "proxy":
      return (
        <Glyph className={className}>
          <path d="M8 1.8 13 4v4a6 6 0 0 1-5 6 6 6 0 0 1-5-6V4z" />
          <path d="m6 8 1.5 1.5L10.2 6.6" />
        </Glyph>
      );
    case "sites":
      return (
        <Glyph className={className}>
          <circle cx="5.6" cy="5.4" r="2.1" />
          <path d="M2.2 13.2c0-2 1.5-3.3 3.4-3.3s3.4 1.3 3.4 3.3" />
          <path d="M10.4 6.6h3.4M10.4 9.4h3.4M10.4 12.2h2.2" />
        </Glyph>
      );
    case "dial-up":
      return (
        <Glyph className={className}>
          <path d="M4.2 2.4h2.6l1 2.7-1.5 1.2a9.4 9.4 0 0 0 3.4 3.4l1.2-1.5 2.7 1v2.6a1.4 1.4 0 0 1-1.6 1.4A11.4 11.4 0 0 1 2.8 4a1.4 1.4 0 0 1 1.4-1.6z" />
        </Glyph>
      );
    case "sounds":
      return (
        <Glyph className={className}>
          <path d="M2.4 6.2h2.4L8 3.4v9.2L4.8 9.8H2.4z" />
          <path d="M10.4 6a3 3 0 0 1 0 4M12.2 4a5.6 5.6 0 0 1 0 8" />
        </Glyph>
      );
    case "planned":
      return (
        <Glyph className={className}>
          <circle cx="8" cy="8" r="5.8" />
          <path d="M8 4.8V8l2.2 1.4" />
        </Glyph>
      );
    case "browser":
      return (
        <Glyph className={className}>
          <rect x="2.2" y="2.8" width="11.6" height="10.4" rx="1.6" />
          <path d="M2.2 5.8h11.6" />
          <path d="M4.4 4.3h.01M6 4.3h.01" />
          <circle cx="8" cy="9.4" r="2.1" />
          <path d="M5.9 9.4h4.2" />
        </Glyph>
      );
    case "tips":
      return (
        <Glyph className={className}>
          <path d="M8 2.2a3.9 3.9 0 0 0-2.3 7v1.4h4.6V9.2A3.9 3.9 0 0 0 8 2.2z" />
          <path d="M6.4 12.2h3.2M7.2 13.6h1.6" />
        </Glyph>
      );
    case "toolbar":
      return (
        <Glyph className={className}>
          <rect x="1.8" y="4.2" width="12.4" height="7.6" rx="1.6" />
          <path d="M1.8 6.4h12.4" />
          <rect x="3.8" y="7.8" width="2.2" height="2.4" rx="0.5" />
          <rect x="7.2" y="7.8" width="2.2" height="2.4" rx="0.5" />
          <rect x="10.6" y="7.8" width="2.2" height="2.4" rx="0.5" />
        </Glyph>
      );
    case "appearance":
      return (
        <Glyph className={className}>
          <circle cx="8" cy="8" r="2.9" />
          <path d="M8 1.8v1.4M8 12.8v1.4M1.8 8h1.4M12.8 8h1.4M3.6 3.6l1 1M11.4 11.4l1 1M12.4 3.6l-1 1M4.6 11.4l-1 1" />
        </Glyph>
      );
    case "advanced":
      return (
        <Glyph className={className}>
          <circle cx="8" cy="8" r="2.2" />
          <path d="M8 1.8v1.9M8 12.3v1.9M1.8 8h1.9M12.3 8h1.9M3.6 3.6l1.4 1.4M11 11l1.4 1.4M12.4 3.6 11 5M5 11l-1.4 1.4" />
        </Glyph>
      );
    case "about":
      return (
        <Glyph className={className}>
          <circle cx="8" cy="8" r="5.8" />
          <path d="M8 7.6v3" />
          <path d="M8 4.9h.01" />
        </Glyph>
      );
    default:
      return (
        <Glyph className={className}>
          <path d="M2.4 5h11.2M2.4 8h11.2M2.4 11h11.2" />
          <circle cx="5.6" cy="5" r="1.5" fill="currentColor" stroke="none" />
          <circle cx="10" cy="8" r="1.5" fill="currentColor" stroke="none" />
          <circle cx="6.8" cy="11" r="1.5" fill="currentColor" stroke="none" />
        </Glyph>
      );
  }
}
