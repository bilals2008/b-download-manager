/**
 * The media job the quality panel reads, and the pure helpers that turn its
 * formats into rows.
 *
 * The panel is a window of its own; the shapes here are the contract with
 * `src-tauri/src/video`. Nothing in this file touches a DOM: the window
 * components import it, and the local checks can run it without one.
 */

import { invoke } from "@tauri-apps/api/core";

export type MediaKind = "video" | "audio" | "muxed" | "subtitle";
export type MediaState = "parsing" | "ready" | "failed";

export interface MediaFormat {
  id: string;
  kind: MediaKind;
  container: string;
  codec: string | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  bandwidth: number | null;
  size: number | null;
  label: string;
  /** The language an audio track speaks, when the page said. */
  language?: string | null;
  /** Whether the page marked this track as the sound the video was made in. */
  isDefault?: boolean;
}

export interface MediaPair {
  video: string;
  audio: string | null;
  label: string;
}

/** One caption track the manifest offered, as the panel shows it. */
export interface SubtitleChoice {
  /** The id the panel passes back when the track is chosen. */
  id: string;
  /** The name the manifest gave the track. */
  name: string;
  /** The language of the track, when the manifest says. */
  language: string | null;
  /** The format of the bytes (`vtt`, `srt`, `ttml`). */
  container: string;
  /** Whether the manifest marks this one as the default. */
  isDefault: boolean;
}

export interface MediaJobView {
  job: number;
  state: MediaState;
  error: string | null;
  notice: string | null;
  pageUrl: string;
  title: string;
  duration: number | null;
  formats: MediaFormat[];
  pairs: MediaPair[];
  /** The caption tracks the manifest offered, when it offered any. */
  subtitles: SubtitleChoice[];
  preferred: string | null;
  cookiesOffered: boolean;
  cookieConsent: boolean;
  downloading: boolean;
  done: boolean;
  /** The row is in the download queue, waiting or running. */
  queued: boolean;
  /** The name a playlist entry was registered under, before its page was
   * read; null for a job the panel opened. */
  plannedName: string | null;
  dest: string | null;
  stage: string | null;
  downloaded: number;
  total: number;
  segmentsDone: number;
  segmentsTotal: number;
  /** How much of the whole job is done, `0..1`, across every track. */
  fraction: number;
  /** A stopped or failed download can continue from the bytes on disk. */
  canResume: boolean;
  /** The pair the resumable download was started with. */
  resumeVideo: string | null;
  resumeAudio: string | null;
}

export type QualityKind = "video" | "audio" | "image";

/** One row of the quality list. */
export interface QualityRow {
  /** The video format id, or an audio format id for an audio-only row. */
  id: string;
  label: string;
  /** The bytes the manifest estimated, or null when it said nothing. */
  size: number | null;
  /** A sentence under the label, or null. */
  note: string | null;
  /** The sound track that goes with a video row, when the page offered one. */
  audio: string | null;
  kind: QualityKind;
  height: number | null;
  bandwidth: number | null;
  /** A small picture drawn before the label, when the row is a picture. */
  preview?: string | null;
}

/**
 * The rows the panel shows: one per video pairing, audio-only tracks last.
 *
 * A pair whose audio track the page never handed over stays a row with a note
 * that it carries no sound, instead of quietly saving a silent file.
 */
export function mediaRows(view: MediaJobView): QualityRow[] {
  const formats = new Map(view.formats.map((format) => [format.id, format]));
  const pairedAudio = new Set(
    view.pairs.map((pair) => pair.audio).filter((id): id is string => Boolean(id)),
  );

  const videoRows: QualityRow[] = [];
  for (const pair of view.pairs) {
    const video = formats.get(pair.video);
    if (!video || video.kind === "audio" || video.kind === "subtitle") {
      continue;
    }
    const audio = pair.audio ? formats.get(pair.audio) : undefined;
    let size: number | null = video.size;
    if (size !== null && audio) {
      size = audio.size === null ? size : size + audio.size;
    }
    const silent = video.kind === "video" && !pair.audio;
    videoRows.push({
      id: video.id,
      label: pair.label || video.label || video.id,
      size,
      note: silent ? "No sound" : null,
      audio: pair.audio,
      kind: "video",
      height: video.height,
      bandwidth: video.bandwidth,
    });
  }

  // A format the pairs do not mention (a manifest with no pair list, or an
  // extra video track) is still a row of its own. A caption track is never
  // one: it is text, and it is chosen in the caption list below the rows.
  const listed = new Set(videoRows.map((row) => row.id));
  for (const format of view.formats) {
    if (
      format.kind === "audio" ||
      format.kind === "subtitle" ||
      listed.has(format.id)
    ) {
      continue;
    }
    videoRows.push({
      id: format.id,
      label: format.label || format.id,
      size: format.size,
      note: format.kind === "video" ? "No sound" : null,
      audio: null,
      kind: "video",
      height: format.height,
      bandwidth: format.bandwidth,
    });
  }

  // A translation is not a quality row: it is offered in the sound picker,
  // beside the sound the video was made in.
  const audioRows: QualityRow[] = view.formats
    .filter(
      (format) =>
        format.kind === "audio" &&
        !pairedAudio.has(format.id) &&
        format.isDefault !== false,
    )
    .map((format) => ({
      id: format.id,
      label: format.label || format.id,
      size: format.size,
      note: null,
      audio: null,
      kind: "audio",
      height: null,
      bandwidth: format.bandwidth,
    }));

  videoRows.sort(byQuality);
  audioRows.sort(byQuality);
  return [...videoRows, ...audioRows];
}

/**
 * The caption choices the panel offers: none, then every track the manifest
 * named. The empty value is what a request sends for "no captions".
 */
export function captionChoices(
  subtitles: readonly SubtitleChoice[],
): { value: string; label: string }[] {
  return [
    { value: "", label: "None" },
    ...subtitles.map((track) => ({ value: track.id, label: trackLabel(track) })),
  ];
}

/** One audio track the manifest offered, for the sound picker. */
export interface AudioChoice {
  id: string;
  label: string;
  isDefault: boolean;
}

/**
 * The sounds the panel offers: the one the video was made in, then its
 * translations.
 *
 * A video published in several languages answers once per language, and the
 * page marks one of them as the original. The picture is paired with that one,
 * so choosing nothing keeps the video's own language.
 */
export function audioTracks(view: MediaJobView): AudioChoice[] {
  return view.formats
    .filter((format) => format.kind === "audio")
    .map((format) => ({
      id: format.id,
      label: format.language
        ? languageName(format.language)
        : format.label || format.id,
      isDefault: Boolean(format.isDefault),
    }));
}

/** The language a code names in English, or the code when it has no name. */
function languageName(code: string): string {
  const trimmed = code.trim();
  if (!trimmed) {
    return trimmed;
  }
  try {
    return (
      new Intl.DisplayNames(["en"], { type: "language" }).of(trimmed) ?? trimmed
    );
  } catch {
    return trimmed;
  }
}

/** "English (default)", "Deutsch", or the id when it has no name. */
function trackLabel(track: SubtitleChoice): string {
  const code = track.language?.trim() ?? "";
  const named = track.name.trim();
  const language = code ? languageName(code) : "";
  // The helper often "names" a track by its code; that is not a name.
  const base = (named && named !== code ? named : "") || language || track.id;
  const detail = [
    language && base !== language ? language : "",
    track.isDefault ? "default" : "",
  ]
    .filter(Boolean)
    .join(", ");
  return detail ? `${base} (${detail})` : base;
}

function byQuality(left: QualityRow, right: QualityRow): number {
  const height = (right.height ?? -1) - (left.height ?? -1);
  if (height !== 0) {
    return height;
  }
  // At the same picture, the row that carries sound wins.
  const sound = Number(Boolean(left.note)) - Number(Boolean(right.note));
  if (sound !== 0) {
    return sound;
  }
  return (right.bandwidth ?? 0) - (left.bandwidth ?? 0);
}

/**
 * The row the panel opens on: this host's last choice, else 1080p, else the
 * closest lower quality that exists, else the smallest one above it.
 */
export function initialQuality(view: MediaJobView): string | null {
  const rows = mediaRows(view);
  if (!rows.length) {
    return null;
  }
  const preferred = (view.preferred || "").trim();
  if (preferred) {
    const exact = rows.find(
      (row) =>
        row.label.toLowerCase() === preferred.toLowerCase() ||
        row.label.toLowerCase().startsWith(`${preferred.toLowerCase()} `),
    );
    if (exact) {
      return exact.id;
    }
    const digits = Number.parseInt(preferred, 10);
    if (Number.isFinite(digits)) {
      return byHeight(rows, digits);
    }
  }
  return byHeight(rows, 1080);
}

function byHeight(rows: QualityRow[], target: number): string {
  const videos = rows.filter((row) => row.kind === "video" && row.height !== null);
  if (!videos.length) {
    return rows[0].id;
  }
  const sorted = [...videos].sort((left, right) => byQuality(left, right));
  const exact = sorted.find((row) => row.height === target);
  if (exact) {
    return exact.id;
  }
  const lower = sorted.find((row) => (row.height ?? 0) < target);
  if (lower) {
    return lower.id;
  }
  // Nothing is at or below the target: the smallest picture above it is the
  // closest one there is.
  return sorted[sorted.length - 1].id;
}

/** The quality word the panel remembers: the resolution the manifest stated. */
export function qualityToken(view: MediaJobView, id: string): string {
  const format = view.formats.find((entry) => entry.id === id);
  if (format?.height) {
    return `${format.height}p`;
  }
  return format?.label || "";
}

/** "1:02", "1:02:03"; the length the manifest stated, never an estimate. */
export function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) {
    return "";
  }
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(rest)}` : `${minutes}:${pad(rest)}`;
}

/* ---------------------------------------------------------------- commands */

export function mediaJob(job: number): Promise<MediaJobView> {
  return invoke<MediaJobView>("media_job", { job });
}

export interface MediaDownloadRequest {
  video: string;
  audio?: string | null;
  name?: string;
  dest?: string;
  /** The caption rendition the reader chose, when any. */
  subtitle?: string | null;
  /** A caption file the reader picked from their own disk, when any. */
  subtitleFile?: string | null;
  /** What the sound is saved as: nothing, the track as it came, or a
   * conversion. */
  audioFormat?: "source" | "mp3" | "opus" | "flac";
}

export function mediaDownload(
  job: number,
  request: MediaDownloadRequest,
): Promise<MediaJobView> {
  return invoke<MediaJobView>("media_download", { job, request });
}

/**
 * Put the chosen quality in the download queue instead of starting it now.
 *
 * The quality list is already in front of the reader, so the queue keeps the
 * row they picked; nothing starts and no window opens.
 */
export function mediaQueue(
  job: number,
  request: MediaDownloadRequest,
): Promise<MediaJobView> {
  return invoke<MediaJobView>("media_queue", { job, request });
}

/** Every media job the app knows, for the home list. */
export function listMediaJobs(): Promise<MediaJobView[]> {
  return invoke<MediaJobView[]>("media_jobs");
}

/** Forget a media row; `deleteFile` also removes the saved file. */
export function mediaForget(job: number, deleteFile: boolean): Promise<void> {
  return invoke<void>("media_forget", { job, deleteFile });
}

export function mediaCancel(job: number): Promise<void> {
  return invoke<void>("media_cancel", { job });
}

/** Continue a stopped or failed media download from the bytes on disk. */
export function mediaResume(job: number): Promise<MediaJobView> {
  return invoke<MediaJobView>("media_resume", { job });
}

/** Take a finished video again; the new file gets its own name beside the old. */
export function mediaRedownload(job: number): Promise<MediaJobView> {
  return invoke<MediaJobView>("media_redownload", { job });
}

/** Allow the browser's cookies for media requests, once, and read again. */
export function mediaAllowCookies(job: number): Promise<MediaJobView> {
  return invoke<MediaJobView>("media_allow_cookies", { job });
}

/** Read the page again, for example after the video helper was installed. */
export function mediaReparse(job: number): Promise<MediaJobView> {
  return invoke<MediaJobView>("media_reparse", { job });
}

/** Show the progress window of a video download, or point it at this job. */
export function openMediaProgress(job: number): Promise<void> {
  return invoke<void>("open_media_progress", { job });
}

/** Which of the two optional video helpers are installed. */
export interface VideoHelperStatus {
  ytdlp: boolean;
  ffmpeg: boolean;
}

/** Whether the optional video helpers are installed. */
export function videoHelperStatus(): Promise<VideoHelperStatus> {
  return invoke<VideoHelperStatus>("video_helper_status");
}

/** Download and check the missing video helpers. */
export function videoHelperInstall(): Promise<VideoHelperStatus> {
  return invoke<VideoHelperStatus>("video_helper_install");
}

/** Keep a helper the person downloaded; `true` means it was checked. */
export function videoHelperImport(path: string): Promise<boolean> {
  return invoke<boolean>("video_helper_import", { path });
}

/** Forget the helper the person chose; go back to the app's own copy. */
export function videoHelperForget(): Promise<void> {
  return invoke<void>("video_helper_forget");
}

/** Whether the page is one the helper resolves better than the in-house path. */
export function isYoutubePage(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return (
      host === "youtu.be" ||
      host === "youtube.com" ||
      host.endsWith(".youtube.com") ||
      host.endsWith(".youtube-nocookie.com")
    );
  } catch {
    return false;
  }
}
