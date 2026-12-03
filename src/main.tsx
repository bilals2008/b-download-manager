import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./App";
import { MiniPanel } from "./components/mini/mini-panel";
import { DownloadCompleteWindow } from "./components/windows/download-complete-window";
import { GrabberWindow } from "./components/windows/grabber-window";
import { VerifyWindow } from "./components/windows/verify/verify-window";
import { VideoPanel } from "./components/windows/video/video-panel";
import { TorrentWindow } from "./components/windows/torrent/torrent-window";
import { DownloadProgressWindow } from "./components/windows/progress/download-progress-window";
import { startAppearanceSync } from "./lib/appearance";
import { applyLanguage } from "./i18n";
import { DownloadProvider } from "./state/download-store";
import type { DownloadInfo } from "./types";
import "./index.css";

// The appearance is settled before the first paint, so the window opens in the
// theme, face and weight the user chose instead of flashing defaults. The same
// call makes this window follow changes made in the settings window, which is
// what keeps a progress window in the theme it was opened beside.
startAppearanceSync();
applyLanguage();

// The backend opens its extra windows with an initialization script, so the
// page knows what it is before it renders: the completion window gets a
// finished download, the progress window a live one. Every other window is the
// app.
const progress = (
  window as Window & { __BDM_PROGRESS__?: DownloadInfo }
).__BDM_PROGRESS__;
const progressMedia = (
  window as Window & { __BDM_PROGRESS_MEDIA__?: { job: number } }
).__BDM_PROGRESS_MEDIA__;
const completed = (
  window as Window & { __BDM_COMPLETE__?: DownloadInfo }
).__BDM_COMPLETE__;
const grabber = (window as Window & { __BDM_GRABBER__?: boolean })
  .__BDM_GRABBER__;
const verify = (window as Window & { __BDM_VERIFY__?: boolean }).__BDM_VERIFY__;
const video = (window as Window & { __BDM_VIDEO__?: { job: number } })
  .__BDM_VIDEO__;
const torrentParam = new URLSearchParams(window.location.search).get("window") === "torrent";
const torrent =
  (window as Window & { __BDM_TORRENT__?: { id: string } }).__BDM_TORRENT__ ??
  (torrentParam ? { id: "" } : undefined);
const mini = (window as Window & { __BDM_MINI__?: boolean }).__BDM_MINI__;
const miniQuiet = (
  window as Window & { __BDM_MINI_QUIET__?: boolean }
).__BDM_MINI_QUIET__;

// The small windows round their own corners. The page behind them has to
// be the same surface, or the curve shows a sliver of the app canvas outside
// it. The token is overridden here, before the first paint.
if (
  progress ||
  progressMedia ||
  completed ||
  grabber ||
  verify ||
  video ||
  torrent ||
  mini
) {
  document.documentElement.style.setProperty(
    "--background",
    "var(--chrome-popup)",
  );
  // Each small window paints inside itself; only the lists inside it scroll.
  document.documentElement.classList.add("popup-window");
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {progress || progressMedia ? (
      <DownloadProgressWindow initial={progress} mediaJob={progressMedia?.job} />
    ) : mini ? (
      <MiniPanel quiet={miniQuiet} />
    ) : completed ? (
      <DownloadCompleteWindow info={completed} />
    ) : grabber ? (
      <GrabberWindow />
    ) : verify ? (
      <VerifyWindow />
    ) : video ? (
      <VideoPanel initialJob={video.job} />
    ) : torrent ? (
      <TorrentWindow />
    ) : (
      <DownloadProvider>
        <App />
      </DownloadProvider>
    )}
  </StrictMode>,
);
