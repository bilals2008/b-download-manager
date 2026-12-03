import { useEffect, useState } from "react";

import {
  CheckGlyph,
  CloseGlyph,
  SpinnerGlyph,
} from "@/components/icons/ui-icons";
import { TextInput } from "@/components/settings/fields";
import { SettingsButton } from "@/components/settings/settings-button";
import { urlProblem } from "@/lib/downloads";
import { describeError } from "@/lib/errors";
import { previewSmartRules } from "@/lib/ipc-rules";
import {
  describeActions,
  mbToBytes,
  type ConditionOutcome,
  type MatchReport,
  type SmartRule,
} from "@/lib/smart-rules";
import { cn } from "@/lib/utils";

const LABEL = "mb-1 block text-chrome-micro text-chrome-muted";

/**
 * A sample download, tested against the rules the manager is editing.
 *
 * The sample is never downloaded and never stored: it is a question asked of
 * the same evaluator a real start uses, so what the panel says is what will
 * happen. An empty size means unknown, which is exactly how a start without a
 * probe meets a size rule.
 */
export function RuleTester({ rules }: { rules: readonly SmartRule[] }) {
  const [url, setUrl] = useState("https://example.org/archive.zip");
  const [fileName, setFileName] = useState("archive.zip");
  const [size, setSize] = useState("25");
  const [report, setReport] = useState<MatchReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  // A report describes a rule list; the list changed, so it no longer does.
  useEffect(() => {
    setReport(null);
  }, [rules]);

  function edit(setter: (value: string) => void, value: string) {
    setter(value);
    setReport(null);
    setError(null);
  }

  async function run() {
    const address = url.trim();
    const problem = urlProblem(address);
    if (problem) {
      setError(problem);
      return;
    }
    const name = fileName.trim();
    if (!name) {
      setError("Enter the file name the link gives, for example archive.zip.");
      return;
    }
    let bytes: number | null = null;
    if (size.trim() !== "") {
      const mb = Number(size.trim().replace(",", "."));
      if (!Number.isFinite(mb) || mb < 0) {
        setError("The size must be a number of megabytes, or empty when unknown.");
        return;
      }
      bytes = mbToBytes(mb);
    }

    setTesting(true);
    setError(null);
    try {
      setReport(await previewSmartRules({ url: address, fileName: name, size: bytes }, rules));
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="rounded-chrome bg-chrome-canvas px-3 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="text-xs text-chrome-title-text">Test a download</p>
        <p className="text-chrome-micro text-chrome-muted">
          Nothing is downloaded.
        </p>
      </div>

      <div className="mt-2 flex flex-wrap gap-2">
        <div className="min-w-48 flex-1">
          <label htmlFor="rule-test-url" className={LABEL}>
            URL
          </label>
          <TextInput
            id="rule-test-url"
            mono
            value={url}
            placeholder="https://example.org/archive.zip"
            onChange={(value) => edit(setUrl, value)}
          />
        </div>
        <div className="min-w-40 flex-1">
          <label htmlFor="rule-test-name" className={LABEL}>
            File name
          </label>
          <TextInput
            id="rule-test-name"
            mono
            value={fileName}
            placeholder="archive.zip"
            onChange={(value) => edit(setFileName, value)}
          />
        </div>
        <div className="w-28">
          <label htmlFor="rule-test-size" className={LABEL}>
            Size (MB)
          </label>
          <TextInput
            id="rule-test-size"
            value={size}
            placeholder="Unknown"
            onChange={(value) => edit(setSize, value)}
          />
        </div>
      </div>

      <div className="mt-2 flex items-center gap-2">
        <SettingsButton type="button" onClick={() => void run()} disabled={testing}>
          {testing ? (
            <SpinnerGlyph className="size-3.5 motion-safe:animate-spin" />
          ) : null}
          {testing ? "Testing…" : "Test rules"}
        </SettingsButton>
        <p className="text-chrome-micro text-chrome-muted">
          Empty size = unknown.
        </p>
      </div>

      {error ? (
        <p role="alert" className="mt-2 text-chrome-micro text-chrome-error">
          {error}
        </p>
      ) : null}

      {report ? <ReportView report={report} /> : null}
    </div>
  );
}

const OUTCOME_TEXT: Record<ConditionOutcome, string> = {
  pass: "Pass",
  fail: "No",
  unknown: "Unknown",
};

/** What the evaluator said about the sample. */
function ReportView({ report }: { report: MatchReport }) {
  const winner =
    report.rules.find((rule) => rule.id === report.ruleId) ?? null;
  const actions = describeActions(report.action);

  return (
    <div className="mt-3" role="status" aria-live="polite">
      <p className="text-xs text-chrome-title-text">
        {winner ? `Rule “${winner.name}” matches.` : "No rule matches."}
      </p>
      <p className="text-chrome-micro leading-4 text-chrome-muted">
        {winner
          ? `Priority ${winner.priority}. First match wins.`
          : "Nothing changes."}
      </p>
      {report.alsoMatched.length > 0 ? (
        <p className="mt-1 text-chrome-micro leading-4 text-chrome-muted">
          {report.alsoMatched.length === 1
            ? `${report.alsoMatched[0]} also matches, but loses on priority.`
            : `${report.alsoMatched.join(", ")} also match, but lose on priority.`}
        </p>
      ) : null}

      {winner ? (
        <ul aria-label="Conditions" className="mt-2 flex flex-col gap-1">
          {winner.conditions.map((condition) => (
            <li
              key={`${condition.index}-${condition.kind}`}
              className="flex items-start gap-2 text-chrome-micro"
            >
              <span
                className={cn(
                  "flex w-16 shrink-0 items-center gap-1",
                  condition.outcome === "pass"
                    ? "text-chrome-title-text"
                    : "text-chrome-muted",
                )}
              >
                {condition.outcome === "pass" ? (
                  <CheckGlyph className="size-3 shrink-0" />
                ) : condition.outcome === "fail" ? (
                  <CloseGlyph className="size-3 shrink-0" />
                ) : (
                  <span aria-hidden="true" className="w-3 shrink-0 text-center">
                    ?
                  </span>
                )}
                {OUTCOME_TEXT[condition.outcome]}
              </span>
              <span className="min-w-0">
                <span className="text-chrome-menu-text">
                  {condition.summary}
                </span>
                <span className="text-chrome-muted"> — {condition.detail}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      <p className="mt-2 text-chrome-micro text-chrome-muted">Actions</p>
      {actions.length > 0 ? (
        <ul aria-label="Actions" className="flex flex-col gap-0.5">
          {actions.map((line) => (
            <li key={line} className="text-chrome-micro text-chrome-menu-text">
              {line}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-chrome-micro text-chrome-muted">
          No changes.
        </p>
      )}
    </div>
  );
}
