import { useRef, useState } from "react";

import { CloseGlyph, PlusGlyph } from "@/components/icons/ui-icons";
import { NumberInput, TextInput } from "@/components/settings/fields";
import { SettingsButton } from "@/components/settings/settings-button";
import { ListBox } from "@/components/ui/listbox";
import { Tooltip } from "@/components/ui/tooltip";
import {
  bytesToMb,
  conditionProblem,
  invalidExtensions,
  invalidHosts,
  MAX_CONDITIONS,
  mbToBytes,
  parseExtensions,
  parseHosts,
  type RuleCondition,
  type SizeOp,
} from "@/lib/smart-rules";

const LABEL = "mb-1 block text-chrome-micro text-chrome-muted";

const KIND_OPTIONS = [
  { value: "extension", label: "File type" },
  { value: "host", label: "Web address" },
  { value: "size", label: "File size" },
];

const SIZE_OPTIONS = [
  { value: "less", label: "Smaller than" },
  { value: "greater", label: "Larger than" },
  { value: "between", label: "Between" },
];

function blank(kind: RuleCondition["kind"]): RuleCondition {
  switch (kind) {
    case "extension":
      return { kind: "extension", extensions: [] };
    case "host":
      return { kind: "host", hosts: [] };
    case "size":
      return { kind: "size", op: "less", min: 0, max: 0 };
  }
}

/**
 * A comma-separated field whose value is stored as a clean list.
 *
 * The text is kept as it is typed, so a half-typed second entry is not
 * deleted under the caret; the list is what the rule stores, and it updates
 * with every keystroke.
 */
function ListField({
  id,
  placeholder,
  values,
  parse,
  invalid,
  invalidLabel,
  onCommit,
}: {
  id: string;
  placeholder: string;
  values: string[];
  parse: (text: string) => string[];
  invalid: (text: string) => string[];
  invalidLabel: string;
  onCommit: (values: string[]) => void;
}) {
  const joined = values.join(", ");
  const emitted = useRef(joined);
  const [text, setText] = useState(joined);
  if (joined !== emitted.current) {
    emitted.current = joined;
    setText(joined);
  }
  const refused = invalid(text);

  return (
    <div>
      <TextInput
        id={id}
        value={text}
        placeholder={placeholder}
        invalid={refused.length > 0}
        onChange={(next) => {
          setText(next);
          const parsed = parse(next);
          emitted.current = parsed.join(", ");
          onCommit(parsed);
        }}
      />
      {refused.length > 0 ? (
        <p className="mt-1 text-chrome-micro text-chrome-error">
          {invalidLabel}: {refused.join(", ")}.
        </p>
      ) : null}
    </div>
  );
}

/** One condition: its kind, its values, and what is wrong with it. */
function ConditionRow({
  index,
  condition,
  onChange,
  onRemove,
}: {
  index: number;
  condition: RuleCondition;
  onChange: (condition: RuleCondition) => void;
  onRemove: () => void;
}) {
  const problem = conditionProblem(condition);
  const id = `rule-condition-${index}`;

  return (
    <div className="rounded-chrome bg-chrome-canvas px-3 py-2.5">
      <div className="flex items-start gap-2">
        <div className="w-36 shrink-0">
          <ListBox
            label="Condition"
            value={condition.kind}
            options={KIND_OPTIONS}
            onChange={(kind) => onChange(blank(cleanKind(kind)))}
          />
        </div>

        <div className="min-w-0 flex-1">
          {condition.kind === "extension" ? (
            <ListField
              id={`${id}-extensions`}
              placeholder="e.g. zip, rar, mp4"
              values={condition.extensions}
              parse={parseExtensions}
              invalid={invalidExtensions}
              invalidLabel="Not a file type"
              onCommit={(extensions) => onChange({ ...condition, extensions })}
            />
          ) : null}

          {condition.kind === "host" ? (
            <ListField
              id={`${id}-hosts`}
              placeholder="e.g. example.com"
              values={condition.hosts}
              parse={parseHosts}
              invalid={invalidHosts}
              invalidLabel="Not a web address"
              onCommit={(hosts) => onChange({ ...condition, hosts })}
            />
          ) : null}

          {condition.kind === "size" ? (
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-32">
                <ListBox
                  label="Size comparison"
                  value={condition.op}
                  options={SIZE_OPTIONS}
                  onChange={(value) =>
                    onChange({
                      ...condition,
                      op: value as SizeOp,
                      min: condition.op === "greater" ? 0 : condition.min,
                      max: condition.op === "less" ? 0 : condition.max,
                    })
                  }
                />
              </div>
              {condition.op === "between" ? (
                <SizeField
                  id={`${id}-min`}
                  label="Lower size"
                  bytes={condition.min}
                  onChange={(min) => onChange({ ...condition, min })}
                />
              ) : null}
              {condition.op === "between" ? (
                <span className="text-chrome-micro text-chrome-muted">and</span>
              ) : null}
              {condition.op === "less" ? (
                <SizeField
                  id={`${id}-max`}
                  label="Upper size"
                  bytes={condition.max}
                  onChange={(max) => onChange({ ...condition, max })}
                />
              ) : null}
              {condition.op === "greater" ? (
                <SizeField
                  id={`${id}-min`}
                  label="Lower size"
                  bytes={condition.min}
                  onChange={(min) => onChange({ ...condition, min })}
                />
              ) : null}
            </div>
          ) : null}
        </div>

        <Tooltip content="Remove this condition" side="top">
          <button
            type="button"
            aria-label="Remove this condition"
            onClick={onRemove}
            className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-chrome text-chrome-muted transition-colors hover:bg-chrome-menu-hover hover:text-chrome-menu-text focus-visible:ring-2 focus-visible:ring-chrome-focus focus-visible:ring-inset focus-visible:outline-none"
          >
            <CloseGlyph className="size-3" />
          </button>
        </Tooltip>
      </div>

      {problem && condition.kind === "size" ? (
        <p className="mt-1.5 text-chrome-micro text-chrome-error">{problem}</p>
      ) : null}
    </div>
  );
}

/** A size bound, written in megabytes and stored in bytes. */
function SizeField({
  id,
  label,
  bytes,
  onChange,
}: {
  id: string;
  label: string;
  bytes: number;
  onChange: (bytes: number) => void;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <NumberInput
        id={id}
        value={bytesToMb(bytes)}
        min={1}
        max={1024 * 1024}
        suffix="MB"
        onChange={(mb) => onChange(mbToBytes(mb))}
      />
    </div>
  );
}

/** The whole condition list of one rule. */
export function RuleConditions({
  conditions,
  onChange,
}: {
  conditions: RuleCondition[];
  onChange: (conditions: RuleCondition[]) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      {conditions.map((condition, index) => (
        <ConditionRow
          key={`${index}-${condition.kind}`}
          index={index}
          condition={condition}
          onChange={(next) =>
            onChange(
              conditions.map((entry, position) =>
                position === index ? next : entry,
              ),
            )
          }
          onRemove={() =>
            onChange(conditions.filter((_, position) => position !== index))
          }
        />
      ))}

      <div>
        <SettingsButton
          type="button"
          disabled={conditions.length >= MAX_CONDITIONS}
          onClick={() => onChange([...conditions, blank("extension")])}
        >
          <PlusGlyph className="size-3" />
          Add condition
        </SettingsButton>
        {conditions.length >= MAX_CONDITIONS ? (
          <p className={LABEL}>
            At most {MAX_CONDITIONS} conditions fit in one rule.
          </p>
        ) : null}
      </div>
    </div>
  );
}

function cleanKind(value: string): RuleCondition["kind"] {
  return value === "host" || value === "size" ? value : "extension";
}
