//! The files and pictures a page names, as the Add URL dialog handles them.
//!
//! A page that lists media is not one download: its files are handed to the
//! same start the site grabber uses, so each one queues, resumes and
//! categorises like any other file, and its pictures go to the gallery
//! download. The dialog owns no part of that, so it lives here.

import { useEffect, useState, type MutableRefObject } from "react";

import {
  joinOnce,
  safeFileName,
  type CategoryName,
} from "@/lib/downloads";
import { describeError } from "@/lib/errors";
import { galleryDownload, type GalleryInspect } from "@/lib/ipc-gallery";
import { grabberDownload } from "@/lib/grabber";
import { loadSettings, saveLastFolder } from "@/lib/settings";

interface PageGalleryOptions {
  open: boolean;
  /** What the page inspection found: files, pictures, the folder name. */
  gallery: GalleryInspect | null;
  /** The address as it was pasted, which is the page the pictures came from. */
  address: string;
  folder: string;
  /** The name the dialog shows, which names the folder of a group. */
  name: string;
  category: CategoryName;
  referer: string;
  /** The guard that stops a second start in the same tick. */
  running: MutableRefObject<boolean>;
  setBusy: (busy: boolean) => void;
  setError: (message: string | null) => void;
  onClose: () => void;
  /** Put the caret on the folder field, which is the thing to fix. */
  focusFolder: () => void;
}

/** The member list with one address taken out, or added when it was absent. */
function without(list: string[], url: string): string[] {
  return list.includes(url)
    ? list.filter((entry) => entry !== url)
    : [...list, url];
}

export function usePageGallery({
  open,
  gallery,
  address,
  folder,
  name,
  category,
  referer,
  running,
  setBusy,
  setError,
  onClose,
  focusFolder,
}: PageGalleryOptions) {
  // The files of the page's media list the reader unticked. Everything the
  // page names starts chosen, so only the edits are kept.
  const [mediaRemoved, setMediaRemoved] = useState<string[]>([]);
  // A page's pictures start untouched: choosing which ones to keep is the
  // reader's decision, not a list of ticks already in place.
  const [galleryChosen, setGalleryChosen] = useState<string[]>([]);

  useEffect(() => {
    if (!open) {
      return;
    }
    setMediaRemoved([]);
    setGalleryChosen([]);
  }, [open]);

  const mediaChoice = (gallery?.media.files ?? [])
    .map((file) => file.url)
    .filter((url) => !mediaRemoved.includes(url));

  async function downloadGallery() {
    if (!gallery?.isGallery || running.current) {
      return;
    }
    if (galleryChosen.length === 0) {
      setError("Choose at least one image.");
      return;
    }
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      const settings = loadSettings();
      const base = folder.trim();
      const group = gallery.folder.trim();
      const target =
        settings.multiItemFolder && group
          ? base
            ? joinOnce(base, group)
            : undefined
          : base || undefined;
      await galleryDownload(
        address.trim(),
        target,
        referer || undefined,
        galleryChosen,
      );
      onClose();
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  // The files the page names are ordinary downloads: the same hand-over the
  // site grabber uses, so each one queues, resumes and categorises like any
  // other file.
  async function downloadMediaFiles() {
    const chosen = (gallery?.media.files ?? []).filter((file) =>
      mediaChoice.includes(file.url),
    );
    const target = folder.trim();
    if (running.current || chosen.length === 0) {
      return;
    }
    if (!target) {
      setError("Choose a folder to save the files in.");
      focusFolder();
      return;
    }
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      const settings = loadSettings();
      const group = gallery?.folder.trim() || safeFileName(name);
      const saveTo =
        settings.multiItemFolder && group ? joinOnce(target, group) : target;
      const results = await grabberDownload({
        items: chosen.map((file) => ({
          url: file.url,
          name: file.name,
          category,
        })),
        folder: saveTo,
        referer: referer || undefined,
      });
      const started = results.filter(
        (result) => result.status === "started" || result.status === "queued",
      ).length;
      if (started === 0) {
        setError(results[0]?.message || "No file could be started.");
        return;
      }
      saveLastFolder(folder.trim());
      onClose();
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  function toggleMedia(url: string) {
    setMediaRemoved((current) => without(current, url));
  }

  function toggleGalleryImage(url: string) {
    setGalleryChosen((current) => without(current, url));
  }

  function selectAllGallery() {
    setGalleryChosen((gallery?.images ?? []).map((image) => image.url));
  }

  function selectNoneGallery() {
    setGalleryChosen([]);
  }

  return {
    mediaChoice,
    galleryChoice: galleryChosen,
    toggleMedia,
    toggleGalleryImage,
    selectAllGallery,
    selectNoneGallery,
    downloadGallery,
    downloadMediaFiles,
  };
}
