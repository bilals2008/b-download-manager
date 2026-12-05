import type { ReactNode } from "react";

import { CopyGlyph, TrashGlyph } from "@/components/icons/action-icons";
import {
  ChevronDown,
  ChevronUp,
  PlusGlyph,
} from "@/components/icons/ui-icons";
import { SettingsButton } from "@/components/settings/settings-button";
import { DialogAction } from "@/components/ui/dialog-action";
import { Dialog } from "@/components/ui/dialog";
import { Tooltip } from "@/components/ui/tooltip";
import { MAX_RULES } from "@/lib/smart-rules";
import { useDownloads } from "@/state/download-store";

import { RuleEditor } from "./rule-editor";
import { RuleTester } from "./rule-tester";
import { RulesList } from "./rules-list";
import { useRules } from "./use-rules";

function ToolButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip content={label} side="top">
      <button
        type="button"
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
        className="flex size-7 items-center justify-center rounded-chrome text-chrome-muted transition-colors hover:bg-chrome-menu-hover hover:text-chrome-menu-text focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-chrome-muted"
      >
        {children}
      </button>
    </Tooltip>
  );
}

/**
 * The Smart rules manager.
 *
 * The left column is the order the engine reads; the right column is one rule
 * at a time, followed by a sample download. Edits stay in the window until
 * Save, so a rule can be tested before it acts and a deletion is not written
 * the moment it is clicked.
 */
export function RulesDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { categories } = useDownloads();
  const manager = useRules(open);

  const selected = manager.selected;
  const ordered = manager.ordered;
  const position = selected
    ? ordered.findIndex((rule) => rule.id === selected.id)
    : -1;

  const status = manager.error
    ? { text: manager.error, error: true }
    : manager.problem
      ? {
          text: manager.problem.name
            ? `${manager.problem.name}: ${manager.problem.message}`
            : manager.problem.message,
          error: true,
        }
      : manager.notice
        ? { text: manager.notice, error: false }
        : manager.dirty
          ? { text: "Unsaved changes.", error: false }
          : { text: "Applies to new downloads only.", error: false };

  return (
    <Dialog
      open={open}
      title="Smart rules"
      onClose={onClose}
      className="h-[min(46rem,calc(100vh-1.5rem))] w-[min(62rem,calc(100vw-2rem))]"
      bodyClassName="flex min-h-0 flex-1 overflow-hidden"
      footer={
        <div className="flex w-full items-center gap-2">
          <span
            role={status.error ? "alert" : "status"}
            className={
              status.error
                ? "mr-auto min-w-0 text-chrome-micro text-chrome-error"
                : "mr-auto min-w-0 text-chrome-micro text-chrome-muted"
            }
          >
            {status.text}
          </span>
          <DialogAction
            onClick={() => void manager.revert()}
            disabled={!manager.dirty || manager.saving}
          >
            Revert
          </DialogAction>
          <DialogAction
            tone="primary"
            onClick={() => void manager.save()}
            disabled={
              !manager.dirty || manager.saving || manager.problem !== null
            }
          >
            {manager.saving ? "Saving…" : "Save changes"}
          </DialogAction>
        </div>
      }
    >
      <div className="flex h-full min-h-0 w-full gap-4">
        <aside className="flex w-60 shrink-0 flex-col">
          <div className="flex items-baseline justify-between pb-1">
            <p className="text-xs font-medium text-chrome-muted">Rules</p>
            <p className="text-chrome-micro text-chrome-muted">
              {ordered.length} of {MAX_RULES}
            </p>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <RulesList
              rules={ordered}
              selectedId={manager.selectedId}
              loading={manager.loading}
              onSelect={manager.select}
              onToggle={manager.toggle}
            />
          </div>
          <div className="pt-2">
            <SettingsButton
              type="button"
              className="w-full"
              disabled={ordered.length >= MAX_RULES}
              onClick={manager.create}
            >
              <PlusGlyph className="size-3" />
              New rule
            </SettingsButton>
          </div>
          <div className="flex items-center gap-0.5 pt-1">
            <ToolButton
              label="Move up"
              disabled={position <= 0}
              onClick={() => selected && manager.move(selected.id, -1)}
            >
              <ChevronUp className="size-3.5" />
            </ToolButton>
            <ToolButton
              label="Move down"
              disabled={position < 0 || position >= ordered.length - 1}
              onClick={() => selected && manager.move(selected.id, 1)}
            >
              <ChevronDown className="size-3.5" />
            </ToolButton>
            <ToolButton
              label="Duplicate rule"
              disabled={!selected || ordered.length >= MAX_RULES}
              onClick={() => selected && manager.duplicate(selected.id)}
            >
              <CopyGlyph className="size-3.5" />
            </ToolButton>
            <ToolButton
              label="Delete rule"
              disabled={!selected}
              onClick={() => selected && manager.remove(selected.id)}
            >
              <TrashGlyph className="size-3.5" />
            </ToolButton>
          </div>
        </aside>

        <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            {selected ? (
              <RuleEditor
                key={selected.id}
                rule={selected}
                rules={ordered}
                categories={categories}
                onChange={manager.update}
              />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-2 px-2 text-center">
                <p className="text-xs text-chrome-menu-text">
                  No rule selected.
                </p>
                <SettingsButton type="button" onClick={manager.create}>
                  <PlusGlyph className="size-3" />
                  Create a rule
                </SettingsButton>
              </div>
            )}
          </div>
          {selected ? (
            <div className="max-h-[17rem] shrink-0 overflow-y-auto pr-1">
              <RuleTester rules={ordered} />
            </div>
          ) : null}
        </section>
      </div>
    </Dialog>
  );
}
