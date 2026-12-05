//! The rule model and the evaluator, without a window or a download.

use super::eval::Outcome;
use super::*;

fn rule(id: &str, priority: i32, conditions: Vec<Condition>) -> SmartRule {
    SmartRule {
        id: id.to_string(),
        name: id.to_string(),
        enabled: true,
        priority,
        match_all: true,
        conditions,
        action: Action::default(),
    }
}

fn sample(url: &str, name: &str, size: Option<u64>) -> Facts {
    Facts {
        url: url.to_string(),
        file_name: name.to_string(),
        size,
    }
}

fn extension(value: &str) -> Condition {
    Condition::Extension {
        extensions: vec![value.to_string()],
    }
}

#[test]
fn a_custom_extension_matches_whatever_its_case() {
    let rules = vec![rule("films", 0, vec![extension("mkv")])];
    let report = decide(&rules, &sample("https://example.org/a.MKV", "a.MKV", None));
    assert_eq!(report.rule_id.as_deref(), Some("films"));
    assert_eq!(report.rules[0].conditions[0].outcome, Outcome::Pass);

    let report = decide(&rules, &sample("https://example.org/a.mp4", "a.mp4", None));
    assert_eq!(report.rule_id, None, "another type does not match");
}

#[test]
fn a_domain_matches_its_subdomains_and_not_a_lookalike() {
    let rules = vec![rule(
        "videos",
        0,
        vec![Condition::Host {
            hosts: vec!["example.com".to_string()],
        }],
    )];
    for url in [
        "https://example.com/a.zip",
        "https://cdn.example.com/a.zip",
        "https://a.b.example.com/a.zip",
    ] {
        assert_eq!(
            decide(&rules, &sample(url, "a.zip", None))
                .rule_id
                .as_deref(),
            Some("videos"),
            "{url}"
        );
    }
    for url in [
        "https://notexample.com/a.zip",
        "https://example.com.evil.test/a.zip",
        "https://example.org/a.zip",
    ] {
        assert_eq!(
            decide(&rules, &sample(url, "a.zip", None)).rule_id,
            None,
            "{url}"
        );
    }
}

#[test]
fn a_size_condition_reads_smaller_larger_and_between() {
    let less = vec![rule(
        "small",
        0,
        vec![Condition::Size {
            op: SizeOp::Less,
            min: 0,
            max: 10 * 1024 * 1024,
        }],
    )];
    assert_eq!(
        decide(&less, &sample("https://a.test/x", "x.zip", Some(4)))
            .rule_id
            .as_deref(),
        Some("small")
    );
    assert_eq!(
        decide(
            &less,
            &sample("https://a.test/x", "x.zip", Some(10 * 1024 * 1024))
        )
        .rule_id,
        None,
        "smaller than is strict at the boundary"
    );

    let greater = vec![rule(
        "large",
        0,
        vec![Condition::Size {
            op: SizeOp::Greater,
            min: 100,
            max: 0,
        }],
    )];
    assert_eq!(
        decide(&greater, &sample("https://a.test/x", "x.iso", Some(101)))
            .rule_id
            .as_deref(),
        Some("large")
    );
    assert_eq!(
        decide(&greater, &sample("https://a.test/x", "x.iso", Some(100))).rule_id,
        None
    );

    let between = vec![rule(
        "middle",
        0,
        vec![Condition::Size {
            op: SizeOp::Between,
            min: 10,
            max: 20,
        }],
    )];
    assert_eq!(
        decide(&between, &sample("https://a.test/x", "x.bin", Some(15)))
            .rule_id
            .as_deref(),
        Some("middle")
    );
    assert_eq!(
        decide(&between, &sample("https://a.test/x", "x.bin", Some(21))).rule_id,
        None
    );
}

#[test]
fn an_unknown_size_is_not_a_match() {
    let rules = vec![rule(
        "small",
        0,
        vec![Condition::Size {
            op: SizeOp::Less,
            min: 0,
            max: 10,
        }],
    )];
    let report = decide(&rules, &sample("https://a.test/x", "x.zip", None));
    assert_eq!(report.rule_id, None);
    assert_eq!(
        report.rules[0].conditions[0].outcome,
        Outcome::Unknown,
        "a size nobody knows is unknown, never a pass"
    );
}

#[test]
fn all_and_any_decide_a_rule_together() {
    let conditions = vec![
        extension("zip"),
        Condition::Host {
            hosts: vec!["example.com".to_string()],
        },
    ];
    let mut all = rule("all", 0, conditions.clone());
    all.match_all = true;
    let mut any = rule("any", 0, conditions);
    any.match_all = false;

    let wrong_host = sample("https://elsewhere.test/a.zip", "a.zip", None);
    assert_eq!(decide(&[all.clone()], &wrong_host).rule_id, None);
    assert_eq!(
        decide(&[any.clone()], &wrong_host).rule_id.as_deref(),
        Some("any")
    );

    let wrong_type = sample("https://example.com/a.mp4", "a.mp4", None);
    assert_eq!(decide(&[all], &wrong_type).rule_id, None);
    assert_eq!(
        decide(&[any.clone()], &wrong_type).rule_id.as_deref(),
        Some("any")
    );

    let neither = sample("https://elsewhere.test/a.mp4", "a.mp4", None);
    assert_eq!(decide(&[any], &neither).rule_id, None);
}

#[test]
fn the_highest_priority_match_wins_even_when_it_is_written_last() {
    let mut low = rule("low", 1, vec![extension("zip")]);
    low.action.folder = "/low".to_string();
    let mut high = rule("high", 9, vec![extension("zip")]);
    high.action.folder = "/high".to_string();
    let report = decide(
        &[low, high],
        &sample("https://example.org/a.zip", "a.zip", None),
    );
    assert_eq!(report.rule_id.as_deref(), Some("high"));
    assert_eq!(report.action.folder, "/high");
    assert_eq!(report.also_matched, vec!["low".to_string()]);
    // Both matches are reported, so the panel can explain the conflict.
    assert!(report.rules.iter().all(|entry| entry.matched));
}

#[test]
fn equal_priority_falls_back_to_the_stored_order() {
    let first = rule("first", 5, vec![extension("zip")]);
    let second = rule("second", 5, vec![extension("zip")]);
    let report = decide(
        &[first, second],
        &sample("https://example.org/a.zip", "a.zip", None),
    );
    assert_eq!(report.rule_id.as_deref(), Some("first"));
    assert_eq!(report.also_matched, vec!["second".to_string()]);
}

#[test]
fn a_disabled_rule_never_matches() {
    let mut disabled = rule("off", 100, vec![extension("zip")]);
    disabled.enabled = false;
    let enabled = rule("on", 1, vec![extension("zip")]);
    let report = decide(
        &[disabled, enabled],
        &sample("https://example.org/a.zip", "a.zip", None),
    );
    assert_eq!(report.rule_id.as_deref(), Some("on"));
    assert_eq!(report.rules.len(), 1, "a disabled rule is not reported");
}

#[test]
fn an_unreadable_address_makes_a_host_condition_unknown() {
    let rules = vec![rule(
        "site",
        0,
        vec![Condition::Host {
            hosts: vec!["example.com".to_string()],
        }],
    )];
    let report = decide(&rules, &sample("not an address", "a.zip", None));
    assert_eq!(report.rule_id, None);
    assert_eq!(report.rules[0].conditions[0].outcome, Outcome::Unknown);
}

#[test]
fn normalization_drops_a_rule_that_could_do_nothing() {
    let mut unnamed = rule("", 0, vec![extension("zip")]);
    unnamed.name = "  ".to_string();
    let no_conditions = rule("empty", 0, vec![]);
    let good = rule("good", 0, vec![extension(".ZIP")]);
    let duplicate = rule("good", -1, vec![extension("mp4")]);

    let kept = normalize(vec![unnamed, no_conditions, good, duplicate]);
    assert_eq!(kept.len(), 1);
    assert_eq!(kept[0].id, "good");
    assert_eq!(
        kept[0].conditions,
        vec![Condition::Extension {
            extensions: vec!["zip".to_string()]
        }]
    );

    // A duplicate id is refused, not merged into the first rule.
    let first = rule("same", 0, vec![extension("zip")]);
    let second = rule("same", 0, vec![extension("mp4")]);
    assert_eq!(normalize(vec![first, second]).len(), 1);
}

#[test]
fn a_relative_or_climbing_folder_is_not_kept() {
    assert_eq!(clean_folder("downloads"), "");
    assert_eq!(clean_folder("../somewhere"), "");
    let valid = std::env::temp_dir().to_string_lossy().to_string();
    assert_eq!(clean_folder(&valid), valid);
    assert_eq!(clean_folder(&format!("{valid}/../elsewhere")), "");
    assert_eq!(clean_folder("   "), "");
}

#[test]
fn a_rule_action_is_clamped_to_what_the_engine_takes() {
    let mut wild = rule("wild", 0, vec![extension("zip")]);
    wild.action.speed_limit = u64::MAX;
    wild.action.connections = 99;
    let kept = normalize(vec![wild]);
    assert_eq!(kept[0].action.speed_limit, MAX_SPEED);
    assert_eq!(kept[0].action.connections, 0, "over the ceiling is ignored");
}

#[test]
fn a_host_is_cleaned_to_its_domain() {
    assert_eq!(
        clean_host("https://Example.ORG/download"),
        Some("example.org".to_string())
    );
    assert_eq!(clean_host("*.example.org"), Some("example.org".to_string()));
    assert_eq!(clean_host("localhost"), Some("localhost".to_string()));
    assert_eq!(
        clean_host("https://example.org:8080/a"),
        Some("example.org".to_string())
    );
    assert_eq!(clean_host("not a host"), None);
}

#[test]
fn the_rules_survive_a_save_and_a_load() {
    let dir = std::env::temp_dir().join(format!("bdm-rules-round-trip-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("temp dir");
    let path = dir.join(crate::settings_store::FILE_NAME);

    let mut saved = rule("archives", 3, vec![extension("zip"), extension("rar")]);
    saved.action.queue = true;
    saved.action.category = "Compressed".to_string();
    saved.action.speed_limit = 2 * 1024 * 1024;
    let settings = crate::settings_store::EngineSettings {
        smart_rules: vec![saved],
        ..Default::default()
    };
    crate::settings_store::save(&path, &settings).expect("a saved file");
    let loaded = crate::settings_store::load(&path);
    assert_eq!(loaded.smart_rules, settings.smart_rules);

    // A restart after an upgrade: the field is simply absent, and no rule
    // fires, which is the old behaviour.
    std::fs::write(&path, br#"{"version":2,"defaultFolder":""}"#).expect("a written file");
    assert!(crate::settings_store::load(&path).smart_rules.is_empty());
    let _ = std::fs::remove_dir_all(&dir);
}
