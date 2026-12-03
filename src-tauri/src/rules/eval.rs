//! Evaluating a rule list against one download.

use serde::Serialize;

use super::{host_matches, Action, Condition, Facts, SizeOp, SmartRule};

/// How one condition came out.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Outcome {
    /// The condition held.
    Pass,
    /// The condition did not hold.
    Fail,
    /// The fact the condition reads was not available, so it cannot match.
    Unknown,
}

/// One condition, as the test panel shows it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConditionReport {
    /// Where the condition sits in the rule, so the panel can point at it.
    pub index: usize,
    /// `extension`, `host` or `size`.
    pub kind: String,
    /// The rule as it reads in a sentence.
    pub summary: String,
    /// What this download made of it.
    pub detail: String,
    pub outcome: Outcome,
}

/// One rule and what it did with the sample download.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleReport {
    pub id: String,
    pub name: String,
    pub priority: i32,
    pub enabled: bool,
    /// Whether this rule's conditions matched. More than one rule may match;
    /// only the first in precedence order acts.
    pub matched: bool,
    pub conditions: Vec<ConditionReport>,
    pub action: Action,
}

/// The answer a preview and a start both read.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MatchReport {
    /// The rule that wins, or null when no rule matched.
    pub rule_id: Option<String>,
    pub rule_name: Option<String>,
    pub priority: Option<i32>,
    /// Every enabled rule, in precedence order, with its conditions.
    pub rules: Vec<RuleReport>,
    /// Rules that also matched but lost on priority or order.
    pub also_matched: Vec<String>,
    /// The actions that apply. Empty when nothing matched.
    pub action: Action,
}

/// Decide which rule, if any, acts on this download.
///
/// Enabled rules are read highest priority first; a rule with the same
/// priority follows the one stored before it. The first rule whose conditions
/// match wins, and every later match is reported as a runner-up so the test
/// panel can explain the choice instead of hiding it.
pub fn decide(rules: &[SmartRule], facts: &Facts) -> MatchReport {
    let mut order: Vec<usize> = (0..rules.len())
        .filter(|index| rules[*index].enabled)
        .collect();
    order.sort_by(|left, right| {
        rules[*right]
            .priority
            .cmp(&rules[*left].priority)
            .then(left.cmp(right))
    });

    let mut reports = Vec::with_capacity(order.len());
    let mut winner: Option<usize> = None;
    let mut also_matched = Vec::new();

    for index in order {
        let rule = &rules[index];
        let conditions: Vec<ConditionReport> = rule
            .conditions
            .iter()
            .enumerate()
            .map(|(position, condition)| evaluate(condition, facts, position))
            .collect();
        let matched = !conditions.is_empty()
            && if rule.match_all {
                conditions
                    .iter()
                    .all(|condition| condition.outcome == Outcome::Pass)
            } else {
                conditions
                    .iter()
                    .any(|condition| condition.outcome == Outcome::Pass)
            };
        if matched {
            if winner.is_none() {
                winner = Some(index);
            } else {
                also_matched.push(rule.name.clone());
            }
        }
        reports.push(RuleReport {
            id: rule.id.clone(),
            name: rule.name.clone(),
            priority: rule.priority,
            enabled: rule.enabled,
            matched,
            conditions,
            action: rule.action.clone(),
        });
    }

    let chosen = winner.map(|index| &rules[index]);
    MatchReport {
        rule_id: chosen.map(|rule| rule.id.clone()),
        rule_name: chosen.map(|rule| rule.name.clone()),
        priority: chosen.map(|rule| rule.priority),
        rules: reports,
        also_matched,
        action: chosen.map(|rule| rule.action.clone()).unwrap_or_default(),
    }
}

/// Evaluate one condition against the download.
fn evaluate(condition: &Condition, facts: &Facts, index: usize) -> ConditionReport {
    match condition {
        Condition::Extension { extensions } => {
            let extension = facts.extension();
            let holds = !extension.is_empty() && extensions.contains(&extension);
            ConditionReport {
                index,
                kind: "extension".to_string(),
                summary: format!(
                    "File type {}",
                    extensions
                        .iter()
                        .map(|value| value.to_ascii_uppercase())
                        .collect::<Vec<_>>()
                        .join(", ")
                ),
                detail: if extension.is_empty() {
                    "the file name has no extension".to_string()
                } else if holds {
                    format!("the file ends in .{extension}")
                } else {
                    format!("the file ends in .{extension}, which the rule does not list")
                },
                outcome: if holds { Outcome::Pass } else { Outcome::Fail },
            }
        }
        Condition::Host { hosts } => {
            let host = facts.host();
            let matched = host
                .as_deref()
                .and_then(|host| hosts.iter().find(|rule| host_matches(rule, host)));
            ConditionReport {
                index,
                kind: "host".to_string(),
                summary: format!("Web address {}", hosts.join(", ")),
                detail: match (&host, matched) {
                    (None, _) => "the address is not one this rule can read".to_string(),
                    (Some(host), Some(rule)) => {
                        format!("{host} is {rule} or one of its subdomains")
                    }
                    (Some(host), None) => format!("{host} is not one of the listed sites"),
                },
                outcome: match (&host, matched) {
                    (None, _) => Outcome::Unknown,
                    (Some(_), Some(_)) => Outcome::Pass,
                    (Some(_), None) => Outcome::Fail,
                },
            }
        }
        Condition::Size { op, min, max } => {
            let summary = match op {
                SizeOp::Less => format!("Smaller than {}", format_size(*max)),
                SizeOp::Greater => format!("Larger than {}", format_size(*min)),
                SizeOp::Between => {
                    format!("Between {} and {}", format_size(*min), format_size(*max))
                }
            };
            let Some(size) = facts.size else {
                return ConditionReport {
                    index,
                    kind: "size".to_string(),
                    summary,
                    detail: "the file size is not known yet".to_string(),
                    outcome: Outcome::Unknown,
                };
            };
            let holds = match op {
                SizeOp::Less => size < *max,
                SizeOp::Greater => size > *min,
                SizeOp::Between => size >= *min && size <= *max,
            };
            ConditionReport {
                index,
                kind: "size".to_string(),
                summary,
                detail: format!("the file is {}", format_size(size)),
                outcome: if holds { Outcome::Pass } else { Outcome::Fail },
            }
        }
    }
}

/// A byte count as the test panel reads it.
fn format_size(bytes: u64) -> String {
    const KB: f64 = 1024.0;
    const MB: f64 = KB * 1024.0;
    const GB: f64 = MB * 1024.0;
    let value = bytes as f64;
    if value >= GB {
        format!("{} GB", trim_decimal(value / GB))
    } else if value >= MB {
        format!("{} MB", trim_decimal(value / MB))
    } else if value >= KB {
        format!("{} KB", trim_decimal(value / KB))
    } else {
        format!("{bytes} B")
    }
}

/// One decimal, without a trailing `.0`.
fn trim_decimal(value: f64) -> String {
    let rounded = (value * 10.0).round() / 10.0;
    if (rounded - rounded.round()).abs() < f64::EPSILON {
        format!("{}", rounded.round() as i64)
    } else {
        format!("{rounded:.1}")
    }
}
