import { DialogAction } from "@/components/ui/dialog-action";

interface SelectBarProps {
  chosen: number;
  total: number;
  onAll: () => void;
  onNone: () => void;
  disabled?: boolean;
}

/** The two buttons under a checklist, and the count they change. */
export function SelectBar({
  chosen,
  total,
  onAll,
  onNone,
  disabled = false,
}: SelectBarProps) {
  return (
    <div className="flex items-center gap-2">
      <DialogAction
        tone="secondary"
        disabled={disabled || chosen === total}
        onClick={onAll}
      >
        Select all
      </DialogAction>
      <DialogAction
        tone="secondary"
        disabled={disabled || chosen === 0}
        onClick={onNone}
      >
        Select none
      </DialogAction>
      <span className="ml-auto text-chrome-micro tabular-nums text-chrome-muted">
        {chosen} of {total} chosen
      </span>
    </div>
  );
}
