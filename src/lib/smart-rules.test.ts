import { describe, expect, it } from "vitest";

import {
  moveRule,
  newRule,
  parseExtensions,
  parseHosts,
  precedenceOrder,
  ruleProblem,
  type SmartRule,
} from "./smart-rules";

function rule(id: string, priority: number): SmartRule {
  return {
    ...newRule(),
    id,
    name: id,
    priority,
    conditions: [{ kind: "extension", extensions: ["zip"] }],
  };
}

describe("smart rule order", () => {
  it("reads the highest priority first and keeps stored order on a tie", () => {
    const rules = [rule("low", 1), rule("high", 9), rule("tie", 9)];
    expect(precedenceOrder(rules).map((index) => rules[index].id)).toEqual([
      "high",
      "tie",
      "low",
    ]);
  });

  it("moves a rule up by swapping its priority with its neighbour", () => {
    const rules = [rule("first", 10), rule("second", 5)];
    const moved = moveRule(rules, "second", -1);
    expect(moved.find((entry) => entry.id === "second")?.priority).toBe(10);
    expect(moved.find((entry) => entry.id === "first")?.priority).toBe(5);
    expect(precedenceOrder(moved).map((index) => moved[index].id)).toEqual([
      "second",
      "first",
    ]);
  });

  it("moves an equal-priority rule by changing the stored order", () => {
    const rules = [rule("first", 5), rule("second", 5)];
    const moved = moveRule(rules, "second", -1);
    expect(moved.map((entry) => entry.id)).toEqual(["second", "first"]);
  });

  it("does nothing at the ends of the list", () => {
    const rules = [rule("only", 0)];
    expect(moveRule(rules, "only", -1)).toEqual(rules);
    expect(moveRule(rules, "only", 1)).toEqual(rules);
  });
});

describe("smart rule validation", () => {
  it("needs a name, a condition and a usable folder", () => {
    const blank = { ...newRule(), name: "  " };
    expect(ruleProblem(blank, [blank])).toMatch(/name/i);

    const noConditions = { ...rule("empty", 0), conditions: [] };
    expect(ruleProblem(noConditions, [noConditions])).toMatch(/condition/i);

    const climbing = {
      ...rule("folder", 0),
      action: { ...rule("folder", 0).action, folder: "C:/Downloads/../Windows" },
    };
    expect(ruleProblem(climbing, [climbing])).toMatch(/climb/i);
  });

  it("refuses a second rule with the same name", () => {
    const first = rule("Archives", 0);
    const second = rule("Archives", -1);
    second.id = "other";
    expect(ruleProblem(second, [first, second])).toMatch(/already/i);
  });

  it("refuses a size range whose bounds are the wrong way round", () => {
    const bad = {
      ...rule("size", 0),
      conditions: [
        { kind: "size" as const, op: "between" as const, min: 20, max: 10 },
      ],
    };
    expect(ruleProblem(bad, [bad])).toMatch(/lower size/i);
  });
});

describe("smart rule entries", () => {
  it("reads a typed extension list without repeats", () => {
    expect(parseExtensions(".ZIP, *.rar rar 7z!!")).toEqual(["zip", "rar"]);
  });

  it("reads a typed site list as bare hosts", () => {
    expect(parseHosts("https://Example.com/a, *.cdn.example.com, bad host")).toEqual([
      "example.com",
      "cdn.example.com",
    ]);
  });
});
