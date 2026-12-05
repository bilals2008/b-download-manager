import { Switch } from "@/components/ui/switch";
import type { SmartRule } from "@/lib/smart-rules";
import { cn } from "@/lib/utils";

/**
 * The rules in the order they are read: highest priority first.
 *
 * The switch is beside the row rather than inside it, so enabling a rule is
 * one click that does not also select it. The row itself is the selection.
 */
export function RulesList({
  rules,
  selectedId,
  loading,
  onSelect,
  onToggle,
}: {
  rules: readonly SmartRule[];
  selectedId: string | null;
  loading: boolean;
  onSelect: (id: string) => void;
  onToggle: (id: string, enabled: boolean) => void;
}) {
  if (loading) {
    return (
      <p role="status" className="px-2 py-6 text-xs text-chrome-muted">
        Reading your rules…
      </p>
    );
  }

  if (rules.length === 0) {
    return (
      <div className="px-2 py-6">
        <p className="text-xs text-chrome-menu-text">No smart rules yet.</p>
        <p className="mt-1 text-chrome-micro text-chrome-muted">
          A rule picks the folder, queue and speed for new downloads.
        </p>
      </div>
    );
  }

  return (
    <ul aria-label="Smart rules" className="flex flex-col gap-0.5">
      {rules.map((rule) => {
        const selected = rule.id === selectedId;
        return (
          <li key={rule.id}>
            <div
              className={cn(
                "flex items-center gap-1.5 rounded-chrome pr-1.5 transition-colors",
                selected
                  ? "bg-chrome-menu-hover"
                  : "hover:bg-chrome-menu-hover",
              )}
            >
              <button
                type="button"
                aria-current={selected || undefined}
                onClick={() => onSelect(rule.id)}
                className="min-w-0 flex-1 rounded-chrome px-2 py-1.5 text-left focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none"
              >
                <span
                  className={cn(
                    "block truncate text-xs",
                    rule.enabled
                      ? "text-chrome-title-text"
                      : "text-chrome-muted",
                  )}
                >
                  {rule.name.trim() || "Untitled rule"}
                </span>
                <span className="block truncate text-chrome-micro text-chrome-muted">
                  {rule.enabled ? `Priority ${rule.priority}` : "Off"} ·{" "}
                  {rule.conditions.length === 1
                    ? "1 condition"
                    : `${rule.conditions.length} conditions`}
                </span>
              </button>
              <Switch
                label={`${rule.enabled ? "Turn off" : "Turn on"} ${rule.name.trim() || "this rule"}`}
                checked={rule.enabled}
                onChange={(enabled) => onToggle(rule.id, enabled)}
                className="scale-90"
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
