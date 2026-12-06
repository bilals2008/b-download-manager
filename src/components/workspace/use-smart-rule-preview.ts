import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

import { isDesktop } from "@/lib/errors";
import { matchSmartRules } from "@/lib/ipc-rules";
import {
  describeActions,
  type MatchReport,
  type RuleAction,
} from "@/lib/smart-rules";

/**
 * What the saved smart rules would do with the link in the Add URL dialog.
 *
 * The same evaluator a start uses answers, so the banner in the form shows the
 * real folder, queue and speed before anything begins. A failed preview is
 * only advice: it never holds a start.
 */
export function useSmartRulePreview({
  open,
  valid,
  address,
  name,
  size,
  setDownloadLater,
}: {
  open: boolean;
  valid: boolean;
  address: string;
  name: string;
  size: number | null;
  setDownloadLater: Dispatch<SetStateAction<boolean>>;
}): {
  ruleMatch: MatchReport | null;
  ruleAction: RuleAction | null;
  ruleQueue: boolean;
  ruleActions: string[];
} {
  const [ruleMatch, setRuleMatch] = useState<MatchReport | null>(null);

  useEffect(() => {
    setRuleMatch(null);
    if (!open || !valid || !name.trim() || !isDesktop()) {
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      void matchSmartRules({
        url: address,
        fileName: name.trim(),
        size,
      })
        .then((report) => {
          if (active && report.ruleId) {
            setRuleMatch(report);
          }
        })
        .catch(() => {
          // The banner is advice; a failed preview never holds a start.
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, valid, address, name, size]);

  const ruleAction = ruleMatch?.ruleId ? ruleMatch.action : null;
  const ruleQueue = Boolean(ruleAction?.queue);
  const ruleActions = ruleAction ? describeActions(ruleAction) : [];

  // A rule that queues the download says so in the switch, so the two cannot
  // disagree when the start arrives.
  useEffect(() => {
    if (ruleQueue) {
      setDownloadLater(true);
    }
  }, [ruleQueue, setDownloadLater]);

  return { ruleMatch, ruleAction, ruleQueue, ruleActions };
}
