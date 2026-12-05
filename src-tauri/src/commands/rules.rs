//! The smart rules a window edits, and the preview it tests them with.

use tauri::State;

use crate::rules::{self, Facts, MatchReport, SmartRule};
use crate::state::AppState;

/// The sample a rule is tested against.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RuleSample {
    pub url: String,
    pub file_name: String,
    /// The size the reader typed, in bytes. Absent means unknown.
    pub size: Option<u64>,
}

/// The saved rules, in the order they are stored.
#[tauri::command]
pub(crate) fn smart_rules(state: State<'_, AppState>) -> Vec<SmartRule> {
    state.engine_settings().smart_rules
}

/// Replace the rules and write them to the engine's settings file.
///
/// The list is cleaned here, at the boundary, because this is what every start
/// from now on reads: a rule that could leave a folder or break a start is
/// dropped instead of being stored. The answer is the cleaned list, so the
/// window shows exactly what the engine will apply.
#[tauri::command]
pub(crate) fn set_smart_rules(state: State<'_, AppState>, rules: Vec<SmartRule>) -> Vec<SmartRule> {
    let rules = rules::normalize(rules);
    state.modify_settings(|settings| settings.smart_rules = rules.clone());
    rules
}

/// Test a sample download against the saved rules, or against rules the
/// window is still editing.
///
/// The panel tests the unsaved draft as well, so a reader can see the effect
/// of a rule before it is stored. Passing no rules uses what is saved.
#[tauri::command]
pub(crate) fn preview_smart_rules(
    state: State<'_, AppState>,
    sample: RuleSample,
    rules: Option<Vec<SmartRule>>,
) -> MatchReport {
    let list = match rules {
        Some(rules) => rules::normalize(rules),
        None => state.engine_settings().smart_rules,
    };
    let facts = Facts {
        url: sample.url,
        file_name: sample.file_name,
        size: sample.size,
    };
    rules::decide(&list, &facts)
}
