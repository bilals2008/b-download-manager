/** The smart rules the engine stores, and the preview it answers with. */

import { invoke } from "./ipc.ts";
import type { MatchReport, RuleSample, SmartRule } from "./smart-rules.ts";

/** The saved rules, in the order they are stored. */
export function smartRules(): Promise<SmartRule[]> {
  return invoke<SmartRule[]>("smart_rules");
}

/**
 * Replace the rules and write them to the engine's settings file.
 *
 * The answer is the cleaned list, which is what every start will read; the
 * window shows it back so a rule the engine refused cannot look saved.
 */
export function setSmartRules(rules: readonly SmartRule[]): Promise<SmartRule[]> {
  return invoke<SmartRule[]>("set_smart_rules", { rules });
}

/**
 * Test a sample download against rules the window is still editing. Passing
 * no list uses the saved rules.
 */
export function previewSmartRules(
  sample: RuleSample,
  rules?: readonly SmartRule[],
): Promise<MatchReport> {
  return invoke<MatchReport>("preview_smart_rules", {
    sample,
    rules: rules ?? null,
  });
}

/** Test a sample against what is saved now, without a draft. */
export function matchSmartRules(sample: RuleSample): Promise<MatchReport> {
  return previewSmartRules(sample);
}
