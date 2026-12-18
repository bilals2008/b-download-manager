/**
 * Smart download rules: what a new download's type, site and size decide
 * before it starts.
 *
 * The same objects travel to the engine, which cleans and stores them, so the
 * shapes here are the contract. The editor only ever builds what the engine
 * accepts: a folder that is absolute and stays inside itself, a host without a
 * scheme, an extension without a dot.
 */

import { formatSize } from "./downloads";

export type SizeOp = "less" | "greater" | "between";

export type RuleCondition =
  | { kind: "extension"; extensions: string[] }
  | { kind: "host"; hosts: string[] }
  | { kind: "size"; op: SizeOp; min: number; max: number };

export interface RuleAction {
  /** An absolute folder, or empty to keep the destination the start had. */
  folder: string;
  /** A category name, or empty to keep the detected one. */
  category: string;
  /** Add the download to the download queue instead of starting it now. */
  queue: boolean;
  /** A per-download cap in bytes per second. Zero means no cap. */
  speedLimit: number;
  /** Connections this download uses. Zero means the app default. */
  connections: number;
  /** A file name template using {name}, {ext}, {host} and {date}. */
  rename: string;
}

export interface SmartRule {
  id: string;
  name: string;
  enabled: boolean;
  /** Higher wins; a tie falls back to the order the rules are stored in. */
  priority: number;
  /** Whether every condition has to hold, or only one of them. */
  matchAll: boolean;
  conditions: RuleCondition[];
  action: RuleAction;
}

export type ConditionOutcome = "pass" | "fail" | "unknown";

export interface ConditionReport {
  index: number;
  kind: "extension" | "host" | "size";
  summary: string;
  detail: string;
  outcome: ConditionOutcome;
}

export interface RuleReport {
  id: string;
  name: string;
  priority: number;
  enabled: boolean;
  matched: boolean;
  conditions: ConditionReport[];
  action: RuleAction;
}

export interface MatchReport {
  ruleId: string | null;
  ruleName: string | null;
  priority: number | null;
  rules: RuleReport[];
  alsoMatched: string[];
  action: RuleAction;
}

/** What the tester sends: a sample download, not a real start. */
export interface RuleSample {
  url: string;
  fileName: string;
  /** Bytes, or null when the size is not known. */
  size: number | null;
}

export const MAX_RULES = 64;
export const MAX_CONDITIONS = 8;
export const MAX_RULE_NAME = 60;
/** The most entries one extension or host list may hold. */
export const MAX_ENTRIES = 32;
export const MAX_CONNECTIONS = 32;
/** The largest per-download rate the engine takes, one gigabyte a second. */
export const MAX_SPEED = 1024 * 1024 * 1024;

const EXTENSION_PATTERN = /^[a-z0-9][a-z0-9+_-]{0,15}$/;
const HOST_PATTERN =
  /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const MB = 1024 * 1024;
const KB = 1024;

export const EMPTY_ACTION: RuleAction = {
  folder: "",
  category: "",
  queue: false,
  speedLimit: 0,
  connections: 0,
  rename: "",
};

/** A new rule, ready to be filled in. It runs after the rules already there. */
export function newRule(rules: readonly SmartRule[] = []): SmartRule {
  const priority =
    rules.length > 0
      ? Math.max(-1000, Math.min(...rules.map((rule) => rule.priority)) - 1)
      : 0;
  return {
    id: newRuleId(),
    name: "",
    enabled: true,
    priority,
    matchAll: true,
    conditions: [{ kind: "extension", extensions: [] }],
    action: { ...EMPTY_ACTION },
  };
}

/** The window's identity for a rule. */
export function newRuleId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === "function") {
    return cryptoApi.randomUUID();
  }
  return `rule-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** A copy of a rule with a new id and a name that does not collide. */
export function duplicateRule(
  rule: SmartRule,
  rules: readonly SmartRule[],
): SmartRule {
  const base = `${rule.name} copy`.slice(0, MAX_RULE_NAME);
  let name = base;
  let count = 2;
  while (rules.some((entry) => entry.name.toLowerCase() === name.toLowerCase())) {
    const suffix = ` (${count})`;
    name = `${base.slice(0, MAX_RULE_NAME - suffix.length)}${suffix}`;
    count += 1;
  }
  return {
    ...structuredCloneRule(rule),
    id: newRuleId(),
    name,
  };
}

/** A deep copy, so an editor cannot write through to the list. */
export function structuredCloneRule(rule: SmartRule): SmartRule {
  return {
    ...rule,
    conditions: rule.conditions.map(cloneCondition),
    action: { ...rule.action },
  };
}

export function cloneCondition(condition: RuleCondition): RuleCondition {
  switch (condition.kind) {
    case "extension":
      return { kind: "extension", extensions: [...condition.extensions] };
    case "host":
      return { kind: "host", hosts: [...condition.hosts] };
    case "size":
      return { ...condition };
  }
}

/** The order rules are read in: highest priority first, then stored order. */
export function precedenceOrder(rules: readonly SmartRule[]): number[] {
  return rules
    .map((_, index) => index)
    .sort((left, right) => {
      const byPriority = rules[right].priority - rules[left].priority;
      return byPriority !== 0 ? byPriority : left - right;
    });
}

/** Move a rule one place up (`-1`) or down (`1`) in execution order. */
export function moveRule(
  rules: readonly SmartRule[],
  id: string,
  direction: -1 | 1,
): SmartRule[] {
  const order = precedenceOrder(rules);
  const at = order.findIndex((index) => rules[index].id === id);
  const other = order[at + direction];
  if (at < 0 || other === undefined) {
    return [...rules];
  }
  const index = order[at];
  const next = [...rules];
  const current = next[index];
  const neighbour = next[other];
  if (current.priority === neighbour.priority) {
    // The stored order is the tie-breaker, so swapping the entries changes
    // which rule wins without inventing a priority gap.
    next[index] = neighbour;
    next[other] = current;
  } else {
    next[index] = { ...current, priority: neighbour.priority };
    next[other] = { ...neighbour, priority: current.priority };
  }
  return next;
}

/** `.MP4`, `*.mp4` and ` mp4 ` are the same extension. */
export function cleanExtension(value: string): string {
  const cleaned = value.trim().toLowerCase().replace(/^\*?\./, "");
  return EXTENSION_PATTERN.test(cleaned) ? cleaned : "";
}

/** The extensions a typed list names, in the order they were typed. */
export function parseExtensions(text: string): string[] {
  const out: string[] = [];
  for (const token of text.split(/[\s,;]+/)) {
    const extension = cleanExtension(token);
    if (extension && !out.includes(extension)) {
      out.push(extension);
    }
    if (out.length >= MAX_ENTRIES) {
      break;
    }
  }
  return out;
}

/** The tokens of a typed list that are not file types at all. */
export function invalidExtensions(text: string): string[] {
  return text
    .split(/[\s,;]+/)
    .filter((token) => token.trim() !== "" && !cleanExtension(token))
    .slice(0, 8);
}

/** A host out of anything typed, without a scheme, a path or a leading star. */
export function cleanHost(value: string): string {
  const text = value.trim().replace(/^\*?\./, "");
  if (!text) {
    return "";
  }
  try {
    const url = new URL(text.includes("://") ? text : `http://${text}`);
    if (url.username || url.password) {
      return "";
    }
    const host = url.hostname
      .toLowerCase()
      .replace(/\.$/, "")
      .replace(/^\[|\]$/g, "");
    if (host === "localhost") {
      return host;
    }
    if (/^[0-9.]+$/.test(host) || host.includes(":")) {
      return host;
    }
    return HOST_PATTERN.test(host) ? host : "";
  } catch {
    return "";
  }
}

export function parseHosts(text: string): string[] {
  const out: string[] = [];
  for (const token of text.split(/[\s,;]+/)) {
    const host = cleanHost(token);
    if (host && !out.includes(host)) {
      out.push(host);
    }
    if (out.length >= MAX_ENTRIES) {
      break;
    }
  }
  return out;
}

export function invalidHosts(text: string): string[] {
  return text
    .split(/[\s,;]+/)
    .filter((token) => token.trim() !== "" && !cleanHost(token))
    .slice(0, 8);
}

/**
 * What is wrong with a rule's destination folder, or null when it can be used.
 *
 * The folder does not have to exist: the engine creates it with the first file.
 * A relative path or one that climbs with `..` is refused: a rule must never be
 * able to send a file outside the folder the reader chose.
 */
export function ruleFolderProblem(folder: string): string | null {
  const trimmed = folder.trim();
  if (!trimmed) {
    return null;
  }
  if (/[<>"|?*\u0000-\u001f]/.test(trimmed)) {
    return 'A folder cannot contain < > " | ? *.';
  }
  if (!/^(?:[a-zA-Z]:[\\/]|\\\\|\/)/.test(trimmed)) {
    return "Use a full folder path, starting with a drive, a network share or /.";
  }
  if (trimmed.split(/[\\/]+/).includes("..")) {
    return "A folder cannot climb upwards with ...";
  }
  return null;
}

/** What is wrong with a rule, or null when it can be saved. */
export function ruleProblem(
  rule: SmartRule,
  rules: readonly SmartRule[],
): string | null {
  const name = rule.name.trim();
  if (!name) {
    return "Give the rule a name.";
  }
  if (name.length > MAX_RULE_NAME) {
    return `A rule name can be at most ${MAX_RULE_NAME} characters.`;
  }
  if (
    rules.some(
      (entry) =>
        entry.id !== rule.id &&
        entry.name.trim().toLowerCase() === name.toLowerCase(),
    )
  ) {
    return "Another rule already has that name.";
  }
  if (rule.conditions.length === 0) {
    return "Add at least one condition.";
  }
  if (rule.conditions.length > MAX_CONDITIONS) {
    return `A rule can hold at most ${MAX_CONDITIONS} conditions.`;
  }
  for (const condition of rule.conditions) {
    const problem = conditionProblem(condition);
    if (problem) {
      return problem;
    }
  }
  const folder = ruleFolderProblem(rule.action.folder);
  if (folder) {
    return folder;
  }
  const rename = ruleRenameProblem(rule.action.rename);
  if (rename) {
    return rename;
  }
  return null;
}

/** What is wrong with a rename template, or null. */
export function ruleRenameProblem(template: string): string | null {
  const value = template.trim();
  if (!value) {
    return null;
  }
  if (value.length > 120) {
    return "A rename template can be at most 120 characters.";
  }
  if (/[<>:"|?*\\/]/.test(value) || /[\u0000-\u001f]/.test(value)) {
    return "A rename template cannot hold path separators or any of < > : \" | ? *.";
  }
  return null;
}

/** What is wrong with one condition, or null. */
export function conditionProblem(condition: RuleCondition): string | null {
  switch (condition.kind) {
    case "extension":
      return condition.extensions.length === 0
        ? "A file type condition needs at least one extension, for example zip."
        : null;
    case "host":
      return condition.hosts.length === 0
        ? "A site condition needs at least one domain, for example example.com."
        : null;
    case "size":
      if (condition.op === "between") {
        if (condition.max <= 0) {
          return "A size range needs an upper bound.";
        }
        if (condition.min > condition.max) {
          return "The lower size bound must not be larger than the upper one.";
        }
        return null;
      }
      return (condition.op === "less" ? condition.max : condition.min) > 0
        ? null
        : "Enter a size to compare with.";
  }
}

/** The first problem in a whole list, with the rule it belongs to. */
export function firstRuleProblem(
  rules: readonly SmartRule[],
): { name: string; message: string } | null {
  if (rules.length > MAX_RULES) {
    return {
      name: "",
      message: `At most ${MAX_RULES} rules can be saved.`,
    };
  }
  for (const rule of rules) {
    const message = ruleProblem(rule, rules);
    if (message) {
      return { name: rule.name.trim(), message };
    }
  }
  return null;
}

/** The size in bytes a number of megabytes means. */
export function mbToBytes(mb: number): number {
  return Math.max(0, Math.round(mb * MB));
}

/** A byte count in whole megabytes, for a field. */
export function bytesToMb(bytes: number): number {
  return Math.max(0, Math.round(bytes / MB));
}

/** A bytes-per-second rate in whole kilobytes per second. */
export function bytesToKbps(bytes: number): number {
  return Math.max(0, Math.round(bytes / KB));
}

export function kbpsToBytes(kbps: number): number {
  return Math.max(0, Math.min(MAX_SPEED, Math.round(kbps * KB)));
}

/** A size condition as one line. */
export function describeCondition(condition: RuleCondition): string {
  switch (condition.kind) {
    case "extension":
      return `File type ${condition.extensions
        .map((value) => value.toUpperCase())
        .join(", ")}`;
    case "host":
      return `Site ${condition.hosts.join(", ")}`;
    case "size":
      switch (condition.op) {
        case "less":
          return `Size smaller than ${formatSize(condition.max)}`;
        case "greater":
          return `Size larger than ${formatSize(condition.min)}`;
        case "between":
          return `Size between ${formatSize(condition.min)} and ${formatSize(
            condition.max,
          )}`;
      }
  }
}

/** What a matching rule does, as the lines the preview and the list show. */
export function describeActions(action: RuleAction): string[] {
  const lines: string[] = [];
  if (action.folder.trim()) {
    lines.push(`Save in ${action.folder.trim()}`);
  }
  if (action.category.trim()) {
    lines.push(`Category ${action.category.trim()}`);
  }
  if (action.queue) {
    lines.push("Add to the download queue");
  }
  if (action.speedLimit > 0) {
    lines.push(`Limit to ${formatSize(action.speedLimit)}/s`);
  }
  if (action.connections > 0) {
    lines.push(`${action.connections} connections`);
  }
  if (action.rename.trim()) {
    lines.push(`Rename files as ${action.rename.trim()}`);
  }
  return lines;
}

/** A short note of what a rule does, for one row. */
export function actionSummary(action: RuleAction): string {
  const lines = describeActions(action);
  return lines.length > 0 ? lines.join(" · ") : "No actions";
}

/** Whether a rule has a usable condition and could match something. */
export function isCompleteRule(rule: SmartRule): boolean {
  return ruleProblem(rule, [rule]) === null;
}
