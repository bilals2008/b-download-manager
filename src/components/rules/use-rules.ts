import { useEffect, useMemo, useState } from "react";

import { describeError } from "@/lib/errors";
import { setSmartRules, smartRules } from "@/lib/ipc-rules";
import {
  duplicateRule,
  firstRuleProblem,
  MAX_RULES,
  moveRule,
  newRule,
  precedenceOrder,
  type SmartRule,
} from "@/lib/smart-rules";

/**
 * The rule list the manager edits.
 *
 * Edits stay local until Save, so a rule can be tested before it is stored and
 * a disabled or deleted rule is not written the moment it is clicked. The list
 * is the whole document: one Save writes every rule, and Revert reads the
 * saved list again.
 */
export function useRules(open: boolean) {
  const [rules, setRules] = useState<SmartRule[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setNotice(null);
      setError(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    setNotice(null);
    void smartRules()
      .then((saved) => {
        if (!active) {
          return;
        }
        setRules(saved);
        setDirty(false);
        setSelectedId((current) =>
          current && saved.some((rule) => rule.id === current)
            ? current
            : (saved[0]?.id ?? null),
        );
      })
      .catch((failure: unknown) => {
        if (active) {
          setError(describeError(failure));
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [open]);

  const ordered = useMemo(
    () => precedenceOrder(rules).map((index) => rules[index]),
    [rules],
  );
  const selected =
    rules.find((rule) => rule.id === selectedId) ?? ordered[0] ?? null;
  const problem = firstRuleProblem(rules);

  function change(next: SmartRule[]) {
    setRules(next);
    setDirty(true);
    setNotice(null);
    setError(null);
  }

  function update(rule: SmartRule) {
    change(rules.map((entry) => (entry.id === rule.id ? rule : entry)));
  }

  function select(id: string) {
    setSelectedId(id);
    setNotice(null);
  }

  function create() {
    if (rules.length >= MAX_RULES) {
      setError(`At most ${MAX_RULES} rules can be saved.`);
      return;
    }
    const rule = newRule(rules);
    change([...rules, rule]);
    setSelectedId(rule.id);
  }

  function duplicate(id: string) {
    const source = rules.find((rule) => rule.id === id);
    if (!source || rules.length >= MAX_RULES) {
      return;
    }
    const copy = duplicateRule(source, rules);
    const index = rules.findIndex((rule) => rule.id === id);
    const next = [...rules];
    next.splice(index + 1, 0, copy);
    change(next);
    setSelectedId(copy.id);
  }

  function remove(id: string) {
    const next = rules.filter((rule) => rule.id !== id);
    change(next);
    if (selectedId === id) {
      setSelectedId(next[0]?.id ?? null);
    }
    setNotice("Rule removed. Save changes to keep it removed.");
  }

  function toggle(id: string, enabled: boolean) {
    change(
      rules.map((rule) => (rule.id === id ? { ...rule, enabled } : rule)),
    );
  }

  function move(id: string, direction: -1 | 1) {
    change(moveRule(rules, id, direction));
  }

  async function save() {
    if (problem) {
      setError(
        problem.name
          ? `${problem.name}: ${problem.message}`
          : problem.message,
      );
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const saved = await setSmartRules(rules);
      setRules(saved);
      setDirty(false);
      setSelectedId((current) =>
        current && saved.some((rule) => rule.id === current)
          ? current
          : (saved[0]?.id ?? null),
      );
      setNotice("Rules saved. New downloads follow them from now on.");
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setSaving(false);
    }
  }

  async function revert() {
    setSaving(true);
    setError(null);
    try {
      const saved = await smartRules();
      setRules(saved);
      setDirty(false);
      setSelectedId((current) =>
        current && saved.some((rule) => rule.id === current)
          ? current
          : (saved[0]?.id ?? null),
      );
      setNotice("Changes discarded.");
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setSaving(false);
    }
  }

  return {
    rules,
    ordered,
    selected,
    selectedId: selected?.id ?? null,
    loading,
    saving,
    dirty,
    error,
    notice,
    problem,
    select,
    create,
    duplicate,
    remove,
    toggle,
    move,
    update,
    save,
    revert,
  };
}
