import { NumberInput, TextInput } from "@/components/settings/fields";
import { Section } from "@/components/settings/settings-page";
import { ListBox } from "@/components/ui/listbox";
import { Switch } from "@/components/ui/switch";
import type { CategoryDefinition } from "@/lib/categories";
import {
  ruleProblem,
  type RuleAction,
  type RuleCondition,
  type SmartRule,
} from "@/lib/smart-rules";

import { RuleActions } from "./rule-actions";
import { RuleConditions } from "./rule-conditions";

const LABEL = "mb-1.5 block text-xs text-chrome-muted";

const MATCH_OPTIONS = [
  { value: "all", label: "Match all conditions" },
  { value: "any", label: "Match any condition" },
];

/** One rule, from its name to its last action. */
export function RuleEditor({
  rule,
  rules,
  categories,
  onChange,
}: {
  rule: SmartRule;
  rules: readonly SmartRule[];
  categories: readonly CategoryDefinition[];
  onChange: (rule: SmartRule) => void;
}) {
  const problem = ruleProblem(rule, rules);

  function changeConditions(conditions: RuleCondition[]) {
    onChange({ ...rule, conditions });
  }

  function changeAction(action: RuleAction) {
    onChange({ ...rule, action });
  }

  return (
    <div className="flex flex-col">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <label htmlFor="rule-name" className={LABEL}>
            Rule name
          </label>
          <TextInput
            id="rule-name"
            value={rule.name}
            placeholder="Save archives to D:"
            onChange={(name) => onChange({ ...rule, name })}
          />
        </div>
        <div>
          <label htmlFor="rule-priority" className={LABEL}>
            Priority
          </label>
          <NumberInput
            id="rule-priority"
            value={rule.priority}
            min={-1000}
            max={1000}
            onChange={(priority) => onChange({ ...rule, priority })}
          />
        </div>
        <div className="w-48">
          <span className={LABEL} id="rule-match-label">
            Conditions
          </span>
          <ListBox
            label="How conditions combine"
            value={rule.matchAll ? "all" : "any"}
            options={MATCH_OPTIONS}
            onChange={(value) =>
              onChange({ ...rule, matchAll: value === "all" })
            }
          />
        </div>
      </div>
      <div className="flex items-center justify-between gap-4 pt-3">
        <p className="text-xs text-chrome-title-text">Rule is on</p>
        <Switch
          label="Rule is on"
          checked={rule.enabled}
          onChange={(enabled) => onChange({ ...rule, enabled })}
        />
      </div>

      {problem ? (
        <p
          role="alert"
          className="mt-3 flex items-start gap-1.5 text-xs text-chrome-error"
        >
          {problem}
        </p>
      ) : null}

      <Section title="When">
        <RuleConditions
          conditions={rule.conditions}
          onChange={changeConditions}
        />
      </Section>

      <Section title="Then">
        <RuleActions
          action={rule.action}
          categories={categories}
          onChange={changeAction}
        />
      </Section>

    </div>
  );
}
