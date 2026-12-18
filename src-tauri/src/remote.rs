//! Phone remote control: a small web page served on the local network.
//!
//! The server is off until the reader turns it on. Only private-network peers
//! are accepted. A phone pairs with the 256-bit token shown in Settings and
//! receives an HttpOnly, SameSite=Strict session cookie tied to its address.
//! Every API request needs that session and a custom request header. Wrong
//! tokens trigger a lockout, and a new token signs every device out.

use std::net::{TcpListener, TcpStream, UdpSocket};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Manager, State};

use crate::actions::{self, StartOptions};
use crate::backup::{default_folder, is_fetchable_url, url_file_name};
use crate::conflict::Choice;
use crate::state::AppState;

mod http;
mod page;
mod sec;
#[cfg(test)]
mod tests;

use http::{
    has_request_header, is_json, json_error, read_request, write_response, Request, READ_TIMEOUT,
    WRITE_TIMEOUT,
};

/// The default port of the remote page.
const DEFAULT_PORT: u16 = 27580;
const MAX_CONNECTIONS: usize = 32;

struct RunningServer {
    stop: Arc<AtomicBool>,
    port: u16,
    token: String,
    sessions: Arc<Mutex<sec::Sessions>>,
    handle: Option<std::thread::JoinHandle<()>>,
}

static SERVER: Mutex<Option<RunningServer>> = Mutex::new(None);

/// What the options page shows about the remote server.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteInfo {
    pub enabled: bool,
    pub running: bool,
    pub port: u16,
    pub token: String,
    pub sessions: usize,
    pub urls: Vec<String>,
}

/// The machine's address on the local network, when one can be found.
fn local_addresses() -> Vec<String> {
    let mut out = Vec::new();
    for target in ["8.8.8.8:80", "1.1.1.1:80"] {
        let Ok(socket) = UdpSocket::bind("0.0.0.0:0") else {
            continue;
        };
        if socket.connect(target).is_err() {
            continue;
        }
        if let Ok(address) = socket.local_addr() {
            let ip = address.ip();
            if !ip.is_unspecified() && !ip.is_loopback() {
                let text = ip.to_string();
                if !out.contains(&text) {
                    out.push(text);
                }
            }
        }
    }
    if out.is_empty() {
        out.push("127.0.0.1".to_string());
    }
    out
}

/// The pairing link puts the token in the URL fragment. The browser never
/// sends a fragment to the server, so the token stays out of request logs.
fn urls_for(port: u16, token: &str) -> Vec<String> {
    local_addresses()
        .into_iter()
        .map(|ip| {
            let host = if ip.contains(':') {
                format!("[{ip}]")
            } else {
                ip
            };
            format!("http://{host}:{port}/#t={token}")
        })
        .collect()
}

fn info_from(prefs: &crate::prefs::DesktopPreferences, running: bool) -> RemoteInfo {
    let server = SERVER.lock().ok().and_then(|guard| {
        guard.as_ref().map(|server| {
            let sessions = server
                .sessions
                .lock()
                .map(|mut store| store.count(Instant::now()))
                .unwrap_or(0);
            (server.port, server.token.clone(), sessions)
        })
    });
    let (port, token, sessions) = match (running, server) {
        (true, Some((port, token, sessions))) => (port, token, sessions),
        _ => (
            if prefs.remote_port == 0 {
                DEFAULT_PORT
            } else {
                prefs.remote_port
            },
            prefs.remote_token.clone(),
            0,
        ),
    };
    RemoteInfo {
        enabled: prefs.remote_enabled,
        running,
        port,
        token: token.clone(),
        sessions,
        urls: if running && !token.is_empty() {
            urls_for(port, &token)
        } else {
            Vec::new()
        },
    }
}

fn stop_current() {
    if let Ok(mut guard) = SERVER.lock() {
        if let Some(server) = guard.take() {
            server.stop.store(true, Ordering::SeqCst);
            // The listener is closed when its thread leaves the loop. Wait for
            // that before a new server tries to bind the same port.
            if let Some(handle) = server.handle {
                let _ = handle.join();
            }
            if let Ok(mut sessions) = server.sessions.lock() {
                sessions.clear();
            }
        }
    }
}

/// Start, stop or restart the server to match the saved preferences.
pub fn apply(app: AppHandle) -> Result<RemoteInfo, String> {
    stop_current();
    let state = app.state::<AppState>();
    let mut prefs = state.preferences();
    if !prefs.remote_enabled {
        return Ok(info_from(&prefs, false));
    }
    // Older builds wrote a 32-character token. Replace it before the server
    // starts so every pairing uses the full 256-bit value.
    if !sec::is_strong_token(&prefs.remote_token) {
        prefs.remote_token = sec::new_token()?;
        state.set_preferences(prefs.clone());
        state.save_preferences();
    }
    let port = if prefs.remote_port == 0 {
        DEFAULT_PORT
    } else {
        prefs.remote_port
    };
    let token = prefs.remote_token.clone();
    let local_ips = Arc::new(local_addresses());
    let listener = TcpListener::bind(("0.0.0.0", port))
        .map_err(|error| format!("The remote page could not listen on port {port}: {error}"))?;
    listener
        .set_nonblocking(true)
        .map_err(|error| format!("The remote page could not start: {error}"))?;
    let stop = Arc::new(AtomicBool::new(false));
    let stop_flag = stop.clone();
    let sessions = Arc::new(Mutex::new(sec::Sessions::new()));
    let sessions_flag = sessions.clone();
    let guard = Arc::new(Mutex::new(sec::Guard::new()));
    let guard_flag = guard.clone();
    let active = Arc::new(AtomicUsize::new(0));
    let active_flag = active.clone();
    let server_token = token.clone();
    let server_ips = local_ips.clone();
    let handle = std::thread::Builder::new()
        .name("remote-control".to_string())
        .spawn(move || {
            while !stop_flag.load(Ordering::SeqCst) {
                match listener.accept() {
                    Ok((stream, peer)) => {
                        if !sec::is_lan_peer(peer.ip()) {
                            continue;
                        }
                        if active_flag.load(Ordering::SeqCst) >= MAX_CONNECTIONS {
                            continue;
                        }
                        active_flag.fetch_add(1, Ordering::SeqCst);
                        let app = app.clone();
                        let token = server_token.clone();
                        let sessions = sessions_flag.clone();
                        let guard = guard_flag.clone();
                        let ips = server_ips.clone();
                        let active_conn = active_flag.clone();
                        let spawned = std::thread::Builder::new()
                            .name("remote-connection".to_string())
                            .spawn(move || {
                                serve_connection(
                                    stream,
                                    peer,
                                    app,
                                    token,
                                    sessions,
                                    guard,
                                    &ips,
                                    port,
                                );
                                active_conn.fetch_sub(1, Ordering::SeqCst);
                            });
                        if spawned.is_err() {
                            active_flag.fetch_sub(1, Ordering::SeqCst);
                        }
                    }
                    Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                        std::thread::sleep(Duration::from_millis(100));
                    }
                    Err(_) => std::thread::sleep(Duration::from_millis(100)),
                }
            }
        })
        .map_err(|error| format!("The remote page could not start: {error}"))?;
    if let Ok(mut guard) = SERVER.lock() {
        *guard = Some(RunningServer {
            stop,
            port,
            token,
            sessions,
            handle: Some(handle),
        });
    }
    Ok(info_from(&prefs, true))
}

/// What the remote switch currently does.
#[tauri::command]
pub(crate) fn remote_info(state: State<'_, AppState>) -> RemoteInfo {
    let prefs = state.preferences();
    let running = SERVER
        .lock()
        .ok()
        .map(|guard| guard.is_some())
        .unwrap_or(false);
    info_from(&prefs, running)
}

/// Turn the remote page on or off, with an optional new port.
#[tauri::command]
pub(crate) fn set_remote_access(
    app: AppHandle,
    state: State<'_, AppState>,
    enabled: bool,
    port: Option<u16>,
) -> Result<RemoteInfo, String> {
    let previous = state.preferences();
    let mut prefs = previous.clone();
    prefs.remote_enabled = enabled;
    if let Some(port) = port {
        if !(1024..=65535).contains(&port) {
            return Err("Use a port between 1024 and 65535.".to_string());
        }
        prefs.remote_port = port;
    }
    state.set_preferences(prefs);
    state.save_preferences();
    match apply(app.clone()) {
        Ok(info) => Ok(info),
        Err(error) => {
            // A port that is busy leaves the switch off, as the page shows.
            let mut restored = previous;
            restored.remote_enabled = false;
            state.set_preferences(restored);
            state.save_preferences();
            let _ = apply(app);
            Err(error)
        }
    }
}

/// Replace the pairing token. Every old link and signed-in phone stops at once.
#[tauri::command]
pub(crate) fn remote_new_token(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<RemoteInfo, String> {
    let mut prefs = state.preferences();
    prefs.remote_token = sec::new_token()?;
    state.set_preferences(prefs);
    state.save_preferences();
    apply(app)
}

/// Check the session cookie for this peer. Refreshes the idle timeout.
fn authenticated(
    request: &Request,
    peer: std::net::IpAddr,
    sessions: &Arc<Mutex<sec::Sessions>>,
) -> Option<String> {
    let id = request
        .headers
        .get("cookie")
        .and_then(|cookie| sec::session_from_cookie(cookie))?;
    let valid = sessions
        .lock()
        .map(|mut store| store.valid(&id, peer, Instant::now()))
        .unwrap_or(false);
    valid.then_some(id)
}

fn serve_connection(
    mut stream: TcpStream,
    peer: std::net::SocketAddr,
    app: AppHandle,
    token: String,
    sessions: Arc<Mutex<sec::Sessions>>,
    guard: Arc<Mutex<sec::Guard>>,
    local_ips: &[String],
    port: u16,
) {
    let _ = stream.set_read_timeout(Some(READ_TIMEOUT));
    let _ = stream.set_write_timeout(Some(WRITE_TIMEOUT));
    let allowed = guard
        .lock()
        .map(|mut guard| guard.allow_request(peer.ip(), Instant::now()))
        .unwrap_or(false);
    if !allowed {
        let body = json_error("Too many requests. Wait a minute and try again.");
        write_response(
            &mut stream,
            "429 Too Many Requests",
            "application/json",
            &body,
            None,
            Some("Retry-After: 60"),
        );
        return;
    }
    let nonce = match sec::new_nonce() {
        Ok(value) => value,
        Err(_) => {
            let body = json_error("The server could not start a secure response.");
            write_response(
                &mut stream,
                "500 Internal Server Error",
                "application/json",
                &body,
                None,
                None,
            );
            return;
        }
    };
    let request = match read_request(&mut stream) {
        Ok(request) => request,
        Err((status, message)) => {
            let body = json_error(message);
            write_response(
                &mut stream,
                status,
                "application/json",
                &body,
                Some(&nonce),
                None,
            );
            return;
        }
    };
    let host = request
        .headers
        .get("host")
        .map(String::as_str)
        .unwrap_or("");
    if !sec::host_allowed(host, port, local_ips) {
        let body = json_error("This address is not allowed.");
        write_response(
            &mut stream,
            "403 Forbidden",
            "application/json",
            &body,
            Some(&nonce),
            None,
        );
        return;
    }
    let path = request.target.split('?').next().unwrap_or("/");
    if request.method == "GET" && (path == "/" || path == "/index.html") {
        let html = page::PAGE.replace("{{NONCE}}", &nonce);
        write_response(
            &mut stream,
            "200 OK",
            "text/html; charset=utf-8",
            &html,
            Some(&nonce),
            None,
        );
        return;
    }
    if !path.starts_with("/api/") {
        write_response(
            &mut stream,
            "404 Not Found",
            "application/json",
            &json_error("Not found."),
            Some(&nonce),
            None,
        );
        return;
    }
    if !has_request_header(&request.headers)
        || !sec::origin_allowed(request.headers.get("origin").map(String::as_str), host)
        || !sec::fetch_site_allowed(request.headers.get("sec-fetch-site").map(String::as_str))
    {
        let body = json_error("This request did not come from the remote page.");
        write_response(
            &mut stream,
            "403 Forbidden",
            "application/json",
            &body,
            Some(&nonce),
            None,
        );
        return;
    }
    if path == "/api/login" {
        if request.method != "POST" {
            write_response(
                &mut stream,
                "405 Method Not Allowed",
                "application/json",
                &json_error("Use POST for this address."),
                Some(&nonce),
                Some("Allow: POST"),
            );
            return;
        }
        if !is_json(&request.headers) {
            write_response(
                &mut stream,
                "415 Unsupported Media Type",
                "application/json",
                &json_error("Send the token as JSON."),
                Some(&nonce),
                None,
            );
            return;
        }
        let wait = guard
            .lock()
            .ok()
            .and_then(|mut guard| guard.login_wait(peer.ip(), Instant::now()));
        if let Some(seconds) = wait {
            let body = json_error("Too many wrong tokens. Try again later.");
            let retry = format!("Retry-After: {}", seconds.max(1));
            write_response(
                &mut stream,
                "429 Too Many Requests",
                "application/json",
                &body,
                Some(&nonce),
                Some(&retry),
            );
            return;
        }
        let parsed: serde_json::Value = match serde_json::from_slice(&request.body) {
            Ok(value) => value,
            Err(_) => {
                write_response(
                    &mut stream,
                    "400 Bad Request",
                    "application/json",
                    &json_error("The request is not valid JSON."),
                    Some(&nonce),
                    None,
                );
                return;
            }
        };
        let supplied = parsed
            .get("token")
            .and_then(serde_json::Value::as_str)
            .unwrap_or_default()
            .trim();
        if !sec::same_token(supplied, &token) {
            if let Ok(mut guard) = guard.lock() {
                guard.login_failed(peer.ip(), Instant::now());
            }
            write_response(
                &mut stream,
                "401 Unauthorized",
                "application/json",
                &json_error("The pairing token is not correct."),
                Some(&nonce),
                None,
            );
            return;
        }
        if let Ok(mut guard) = guard.lock() {
            guard.login_ok(peer.ip(), Instant::now());
        }
        let session = {
            let Ok(mut store) = sessions.lock() else {
                write_response(
                    &mut stream,
                    "500 Internal Server Error",
                    "application/json",
                    &json_error("The pair could not be saved."),
                    Some(&nonce),
                    None,
                );
                return;
            };
            match store.create(peer.ip(), Instant::now()) {
                Ok(id) => id,
                Err(_) => {
                    write_response(
                        &mut stream,
                        "500 Internal Server Error",
                        "application/json",
                        &json_error("The pair could not be saved."),
                        Some(&nonce),
                        None,
                    );
                    return;
                }
            }
        };
        let cookie = sec::cookie_header(&session);
        write_response(
            &mut stream,
            "200 OK",
            "application/json",
            r#"{"ok":true}"#,
            Some(&nonce),
            Some(&cookie),
        );
        return;
    }
    let Some(session_id) = authenticated(&request, peer.ip(), &sessions) else {
        write_response(
            &mut stream,
            "401 Unauthorized",
            "application/json",
            &json_error("Pair this device first."),
            Some(&nonce),
            None,
        );
        return;
    };
    if path == "/api/logout" {
        if request.method != "POST" {
            write_response(
                &mut stream,
                "405 Method Not Allowed",
                "application/json",
                &json_error("Use POST for this address."),
                Some(&nonce),
                Some("Allow: POST"),
            );
            return;
        }
        if let Ok(mut store) = sessions.lock() {
            store.remove(&session_id);
        }
        let clear = sec::clear_cookie_header();
        write_response(
            &mut stream,
            "200 OK",
            "application/json",
            r#"{"ok":true}"#,
            Some(&nonce),
            Some(&clear),
        );
        return;
    }
    if path == "/api/state" {
        if request.method != "GET" {
            write_response(
                &mut stream,
                "405 Method Not Allowed",
                "application/json",
                &json_error("Use GET for this address."),
                Some(&nonce),
                Some("Allow: GET"),
            );
            return;
        }
        let state = app.state::<AppState>();
        let body = serde_json::json!({
            "downloads": state.infos(),
            "queue": state.queue().snapshot(),
        })
        .to_string();
        write_response(
            &mut stream,
            "200 OK",
            "application/json",
            &body,
            Some(&nonce),
            None,
        );
        return;
    }
    if path == "/api/action" {
        if request.method != "POST" {
            write_response(
                &mut stream,
                "405 Method Not Allowed",
                "application/json",
                &json_error("Use POST for this address."),
                Some(&nonce),
                Some("Allow: POST"),
            );
            return;
        }
        if !is_json(&request.headers) {
            write_response(
                &mut stream,
                "415 Unsupported Media Type",
                "application/json",
                &json_error("Send the action as JSON."),
                Some(&nonce),
                None,
            );
            return;
        }
        let body = match handle_action(&app, &request.body) {
            Ok(()) => r#"{"ok":true}"#.to_string(),
            Err(message) => {
                write_response(
                    &mut stream,
                    "400 Bad Request",
                    "application/json",
                    &json_error(&message),
                    Some(&nonce),
                    None,
                );
                return;
            }
        };
        write_response(
            &mut stream,
            "200 OK",
            "application/json",
            &body,
            Some(&nonce),
            None,
        );
        return;
    }
    write_response(
        &mut stream,
        "404 Not Found",
        "application/json",
        &json_error("Not found."),
        Some(&nonce),
        None,
    );
}

fn handle_action(app: &AppHandle, body: &[u8]) -> Result<(), String> {
    let value: serde_json::Value =
        serde_json::from_slice(body).map_err(|_| "The request is not valid JSON.".to_string())?;
    let action = value
        .get("action")
        .and_then(serde_json::Value::as_str)
        .unwrap_or_default();
    let state = app.state::<AppState>();
    match action {
        "start-queue" => actions::start_queue(app, &state),
        "stop-queue" => actions::stop_queue(app, &state),
        "add" => {
            let url = value
                .get("url")
                .and_then(serde_json::Value::as_str)
                .unwrap_or_default()
                .trim();
            if url.len() > 2048 || !is_fetchable_url(url) {
                return Err("Enter a link that starts with http://, https:// or ftp://.".to_string());
            }
            let dest = default_folder(app, &state).join(url_file_name(url, ""));
            let started = actions::start(
                app,
                &state,
                url.to_string(),
                dest,
                StartOptions {
                    queue: value
                        .get("queue")
                        .and_then(serde_json::Value::as_bool)
                        .unwrap_or(false),
                    use_category_folder: true,
                    conflict: Choice::Rename,
                    ..Default::default()
                },
            );
            match started {
                Ok(_) => Ok(()),
                Err(refusal) => Err(refusal.message),
            }
        }
        "pause" | "resume" | "cancel" | "queue" | "dequeue" => {
            let id = value
                .get("id")
                .and_then(serde_json::Value::as_u64)
                .ok_or_else(|| "The download id is missing.".to_string())?;
            match action {
                "pause" => actions::pause(app, &state, id),
                "resume" => actions::resume(app, &state, id, false),
                "cancel" => actions::cancel(app, &state, id),
                "queue" => actions::queue(app, &state, id),
                "dequeue" => actions::dequeue(app, &state, id),
                _ => Ok(()),
            }
        }
        _ => Err("That action is not available.".to_string()),
    }
}
