//! The news a torrent has for a reader who is not looking at it.
//!
//! Torrents run with their window closed, in the tray or behind another
//! program, so a job that finishes or breaks has no other way to say so. The
//! watcher reads the client every two seconds, remembers the state it saw
//! last, and tells the operating system in the one moment a job changes into
//! finished or failed. A job that was already finished when the application
//! opened is not news: its first sighting only records where it stands.

use std::collections::HashMap;
use std::time::Duration;

use tauri::AppHandle;
use tauri_plugin_notification::NotificationExt;

use crate::torrent::torrents;

/// How often the states are read. The torrent window reads once a second; a
/// notification is not a progress bar and half that pace is plenty.
const TICK: Duration = Duration::from_secs(2);

/// How a job stands, in the two words the watcher cares about.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum News {
    Running,
    Done,
    Failed,
}

fn news_of(status: &idm_torrent::JobStatus) -> News {
    match status {
        idm_torrent::JobStatus::Completed | idm_torrent::JobStatus::Seeding => News::Done,
        idm_torrent::JobStatus::Failed(_) => News::Failed,
        _ => News::Running,
    }
}

/// Start watching the torrents of this run.
pub fn start(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut seen: HashMap<String, News> = HashMap::new();
        loop {
            tokio::time::sleep(TICK).await;
            for job in torrents().client.jobs() {
                let next = news_of(&job.status);
                let previous = seen.insert(job.info_hash.clone(), next);
                if previous.is_none() || previous == Some(next) {
                    continue;
                }
                match next {
                    News::Done => say(&app, "Torrent finished", &job.name),
                    News::Failed => {
                        let reason = match &job.status {
                            idm_torrent::JobStatus::Failed(why) if !why.is_empty() => why.clone(),
                            _ => String::new(),
                        };
                        let body = if reason.is_empty() {
                            job.name.clone()
                        } else {
                            format!("{}: {reason}", job.name)
                        };
                        say(&app, "Torrent failed", &body);
                    }
                    News::Running => {}
                }
            }
        }
    });
}

/// Put one line in the notification area.
///
/// A toast the operating system refuses is written down instead of dropped:
/// nothing else in the application reports it, and a reader whose notifications
/// are switched off should be able to find out why the promised toast never
/// came.
fn say(app: &AppHandle, title: &str, body: &str) {
    match app.notification().builder().title(title).body(body).show() {
        Ok(()) => idm_core::log::write("info", &format!("notification sent: {title} / {body}")),
        Err(error) => idm_core::log::write(
            "error",
            &format!("notification refused: {title} / {body}: {error}"),
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use idm_torrent::JobStatus;

    #[test]
    fn a_finished_torrent_is_one_kind_of_news() {
        assert_eq!(news_of(&JobStatus::Completed), News::Done);
        assert_eq!(news_of(&JobStatus::Seeding), News::Done);
    }

    #[test]
    fn a_broken_torrent_and_a_running_one_are_told_apart() {
        assert_eq!(news_of(&JobStatus::Failed("no disk".into())), News::Failed);
        assert_eq!(news_of(&JobStatus::Downloading), News::Running);
        assert_eq!(news_of(&JobStatus::Paused), News::Running);
        assert_eq!(news_of(&JobStatus::Looking), News::Running);
    }

    #[test]
    fn going_from_finished_to_seeding_is_not_news_again() {
        // Both states mean the same thing to the watcher, so the second
        // sighting sees no change and says nothing.
        assert_eq!(news_of(&JobStatus::Completed), news_of(&JobStatus::Seeding));
    }
}
