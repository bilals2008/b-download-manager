import { useState } from "react";

import { FolderGlyph } from "@/components/icons/action-icons";
import {
  CategoryFolderIcon,
  WarningMark,
} from "@/components/icons/desktop-icons";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog } from "@/components/ui/dialog";
import { DialogAction } from "@/components/ui/dialog-action";
import { FIELD } from "@/components/ui/field";
import {
  CategoryExtensionsField,
  mergeExtensionDraft,
} from "@/components/workspace/category-extensions-field";
import { CategoryIconPicker } from "@/components/workspace/category-icon-picker";
import {
  categoryDraftProblem,
  parseCategoryExtensions,
  savesToRootFolder,
  type CategoryDefinition,
} from "@/lib/categories";
import { defaultCategoryIcon, type CategoryIcon } from "@/lib/category-icons";
import { describeError, isDesktop } from "@/lib/errors";
import { chooseFolder, folderStatus } from "@/lib/ipc";
import { preferredFolder } from "@/lib/settings";
import { useDownloads } from "@/state/download-store";

const LABEL = "mb-1.5 block text-xs text-chrome-muted";
const HINT = "mt-1.5 text-chrome-micro text-chrome-muted";

interface CategoryEditorDialogProps {
  open: boolean;
  /** The category being changed, or null to make a new one. */
  category: CategoryDefinition | null;
  /** Which control a context menu sent the keyboard to. */
  focus?: "name" | "icon" | "color";
  onClose: () => void;
}

/**
 * Create a category or change one.
 *
 * A category is a name, the file types that detect it, the folder its
 * downloads save to and the folder icon it wears. A built-in keeps its name
 * and its types: only the folder and the icon are the user's to change. The
 * folder does not have to exist yet, but one that exists and cannot be written
 * to is refused before anything is saved.
 */
export function CategoryEditorDialog({
  open,
  category,
  focus,
  onClose,
}: CategoryEditorDialogProps) {
  const { categories, addCategory, updateCategory } = useDownloads();
  const builtin = category?.builtin === true;
  const [name, setName] = useState(category?.name ?? "");
  const [extensions, setExtensions] = useState(
    category?.extensions.join(", ") ?? "",
  );
  const [extensionDraft, setExtensionDraft] = useState("");
  const [folder, setFolder] = useState(category?.folder ?? "");
  const [icon, setIcon] = useState<CategoryIcon>(
    category?.icon ?? defaultCategoryIcon("Other"),
  );
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // General and Other save in the default save folder itself; a category of its
  // own names a folder inside it when none is set here.
  const savesToDefault = savesToRootFolder(name.trim() || category?.name || "");
  // The configured folder, or the system Downloads folder when there is none.
  const defaultFolder = preferredFolder();

  async function pickFolder() {
    if (!isDesktop()) {
      setProblem("Folders can only be chosen in the desktop app.");
      return;
    }
    try {
      const picked = await chooseFolder(folder.trim());
      if (picked) {
        setFolder(picked);
        setProblem(null);
      }
    } catch (failure) {
      setProblem(describeError(failure));
    }
  }

  async function submit() {
    if (busy) {
      return;
    }
    const merged = mergeExtensionDraft(
      parseCategoryExtensions(extensions),
      extensionDraft,
    );
    if (merged.error) {
      setProblem(merged.error);
      return;
    }
    const draft = {
      name,
      extensions: merged.chips,
      folder,
      icon,
    };
    const wrong = category
      ? categoryDraftProblem(draft, categories, category.name)
      : categoryDraftProblem(draft, categories);
    if (wrong) {
      setProblem(wrong);
      return;
    }

    setBusy(true);
    setProblem(null);
    try {
      // A folder that is there and refuses a write is a real fault. A folder
      // that is not there yet is fine: the engine creates it on the first file.
      if (folder.trim() && isDesktop()) {
        const status = await folderStatus(folder.trim());
        if (status.exists && !status.writable) {
          setProblem(status.error ?? "This folder cannot be written to.");
          return;
        }
      }
      const error = category
        ? updateCategory(category.name, draft)
        : addCategory(draft);
      if (error) {
        setProblem(error);
        return;
      }
      onClose();
    } catch (failure) {
      setProblem(describeError(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      title={category ? "Edit category" : "Create category"}
      description={
        category
          ? `Change how ${category.name} looks and where its downloads are saved.`
          : "Choose a name, a folder icon and the file types this folder collects."
      }
      onClose={onClose}
      dismissible={!busy}
      className="w-[min(30rem,calc(100vw-2rem))]"
      footer={
        <>
          <DialogAction onClick={onClose} disabled={busy}>
            Cancel
          </DialogAction>
          <DialogAction
            tone="primary"
            onClick={() => void submit()}
            disabled={busy}
          >
            {busy ? "Saving…" : category ? "Save changes" : "Create category"}
          </DialogAction>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        aria-busy={busy}
        className="flex flex-col gap-4"
        noValidate
      >
        <div className="flex items-end gap-3">
          <CategoryFolderIcon
            category={name.trim() || "Other"}
            icon={icon}
            className="size-10 shrink-0"
          />
          <div className="min-w-0 flex-1">
            <label htmlFor="category-name" className={LABEL}>
              Folder name
            </label>
            <input
              id="category-name"
              data-autofocus={
                !builtin && (!focus || focus === "name") ? true : undefined
              }
              className={`${FIELD} h-8`}
              value={name}
              disabled={busy || builtin}
              maxLength={40}
              autoComplete="off"
              onChange={(event) => {
                setName(event.target.value);
                setProblem(null);
              }}
            />
          </div>
        </div>
        {builtin ? (
          <p className={HINT}>
            Name and file types are fixed. Folder and appearance are yours.
          </p>
        ) : null}

        <CategoryIconPicker
          category={name.trim() || "Other"}
          value={icon}
          onChange={setIcon}
          disabled={busy}
          focus={focus === "icon" || focus === "color" ? focus : undefined}
        />

        <CategoryExtensionsField
          value={extensions}
          draft={extensionDraft}
          onDraftChange={setExtensionDraft}
          onChange={(next) => {
            setExtensions(next);
            setProblem(null);
          }}
          disabled={busy || builtin}
        />

        <div>
          <label htmlFor="category-folder" className={LABEL}>
            Save location
          </label>
          <div className="flex items-center gap-2">
            <input
              id="category-folder"
              data-autofocus={
                builtin && focus !== "icon" && focus !== "color"
                  ? true
                  : undefined
              }
              className={`${FIELD} h-8 min-w-0 flex-1 font-mono`}
              value={folder}
              disabled={busy}
              spellCheck={false}
              autoComplete="off"
              placeholder={defaultFolder || "System Downloads folder"}
              onChange={(event) => {
                setFolder(event.target.value);
                setProblem(null);
              }}
            />
            <DialogAction
              onClick={() => void pickFolder()}
              disabled={busy}
              icon={<FolderGlyph className="size-3.5" />}
            >
              Browse
            </DialogAction>
          </div>
          <p className={HINT}>
            {savesToDefault
              ? `Empty saves to ${defaultFolder || "your system Downloads folder"}.`
              : `Empty saves to a folder of this name inside ${defaultFolder || "your system Downloads folder"}.`}
          </p>
        </div>

        {problem ? (
          <p
            role="alert"
            className="flex items-start gap-1.5 text-xs text-chrome-error"
          >
            <WarningMark tone="red" className="mt-px size-3.5 shrink-0" />
            <span className="min-w-0 break-words">{problem}</span>
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}

interface RemoveCategoryDialogProps {
  open: boolean;
  category: CategoryDefinition;
  onClose: () => void;
}

/**
 * Removing a category asks what to do with what it holds. Left alone, its
 * downloads move to Other and every file stays where it is; checked, the
 * finished files leave the disk and the unfinished rows stop and leave the
 * list, so the category really takes its contents with it.
 */
export function RemoveCategoryDialog({
  open,
  category,
  onClose,
}: RemoveCategoryDialogProps) {
  const { counts, folders, removeCategory } = useDownloads();
  const [deleteFiles, setDeleteFiles] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const count = counts[category.name] ?? 0;
  const folderCount = folders[category.name]?.length ?? 0;

  async function confirm() {
    if (busy) {
      return;
    }
    setBusy(true);
    setProblem(null);
    const wrong = await removeCategory(category.name, { deleteFiles });
    if (wrong) {
      setProblem(wrong);
      setBusy(false);
      return;
    }
    onClose();
  }

  return (
    <Dialog
      open={open}
      title="Remove category"
      description="The category is removed; files stay where they are unless you ask otherwise."
      onClose={onClose}
      dismissible={!busy}
      footer={
        <>
          <DialogAction data-autofocus onClick={onClose} disabled={busy}>
            Cancel
          </DialogAction>
          <DialogAction
            tone="danger"
            onClick={() => void confirm()}
            disabled={busy}
          >
            {busy
              ? "Removing…"
              : deleteFiles
                ? "Delete and remove"
                : "Remove category"}
          </DialogAction>
        </>
      }
    >
      <div className="flex items-center gap-2.5 rounded-chrome bg-chrome-menu-hover p-2.5">
        <CategoryFolderIcon
          category={category.name}
          icon={category.icon}
          className="size-7 shrink-0"
        />
        <div className="min-w-0">
          <p className="truncate text-xs text-chrome-title-text">
            {category.name}
          </p>
          <p className="truncate text-chrome-micro text-chrome-muted">
            {count} {count === 1 ? "download" : "downloads"} · {folderCount}{" "}
            {folderCount === 1 ? "save folder" : "save folders"}
          </p>
        </div>
      </div>

      {count > 0 ? (
        <Checkbox
          className="mt-3"
          label={`Also delete its ${count} ${count === 1 ? "download" : "downloads"}`}
          checked={deleteFiles}
          disabled={busy}
          onChange={(event) => {
            setDeleteFiles(event.target.checked);
            setProblem(null);
          }}
        />
      ) : folderCount > 0 ? (
        <p className="mt-3 text-xs text-chrome-menu-text">
          The save folders stay on disk.
        </p>
      ) : null}

      {problem ? (
        <p
          role="alert"
          className="mt-3 flex items-start gap-1.5 text-xs text-chrome-error"
        >
          <WarningMark tone="red" className="mt-px size-3.5 shrink-0" />
          <span className="min-w-0 break-words">{problem}</span>
        </p>
      ) : null}
    </Dialog>
  );
}
