//! Phone remote control: a small web page served on the local network.
//!
//! The server is off until the reader turns it on. Every API call needs the
//! pairing token shown beside the address, so a device on the same network
//! cannot control downloads without it.

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream, UdpSocket};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Manager, State};

use crate::actions::{self, StartOptions};
use crate::backup::{default_folder, is_fetchable_url, url_file_name};
use crate::conflict::Choice;
use crate::state::AppState;

/// The default port of the remote page.
const DEFAULT_PORT: u16 = 27580;

struct RunningServer {
    stop: Arc<AtomicBool>,
    port: u16,
    token: String,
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
    pub urls: Vec<String>,
}

fn new_token() -> String {
    let mut bytes = [0u8; 16];
    if getrandom::fill(&mut bytes).is_err() {
        let fallback = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|elapsed| elapsed.as_nanos())
            .unwrap_or(0);
        bytes = fallback.to_le_bytes().repeat(2).try_into().unwrap_or([7u8; 16]);
    }
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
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

fn urls_for(port: u16, token: &str) -> Vec<String> {
    local_addresses()
        .into_iter()
        .map(|ip| {
            let host = if ip.contains(':') {
                format!("[{ip}]")
            } else {
                ip
            };
            format!("http://{host}:{port}/?token={token}")
        })
        .collect()
}

fn info_from(prefs: &crate::prefs::DesktopPreferences, running: bool) -> RemoteInfo {
    let server = SERVER.lock().ok().and_then(|guard| {
        guard
            .as_ref()
            .map(|server| (server.port, server.token.clone()))
    });
    let (port, token) = match (running, server) {
        (true, Some((port, token))) => (port, token),
        _ => (
            if prefs.remote_port == 0 {
                DEFAULT_PORT
            } else {
                prefs.remote_port
            },
            prefs.remote_token.clone(),
        ),
    };
    RemoteInfo {
        enabled: prefs.remote_enabled,
        running,
        port,
        token: token.clone(),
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
    if prefs.remote_token.trim().is_empty() {
        prefs.remote_token = new_token();
        state.set_preferences(prefs.clone());
        state.save_preferences();
    }
    let port = if prefs.remote_port == 0 {
        DEFAULT_PORT
    } else {
        prefs.remote_port
    };
    let token = prefs.remote_token.clone();
    let listener = TcpListener::bind(("0.0.0.0", port))
        .map_err(|error| format!("The remote page could not listen on port {port}: {error}"))?;
    listener
        .set_nonblocking(true)
        .map_err(|error| format!("The remote page could not start: {error}"))?;
    let stop = Arc::new(AtomicBool::new(false));
    let stop_flag = stop.clone();
    let server_token = token.clone();
    let handle = std::thread::Builder::new()
        .name("remote-control".to_string())
        .spawn(move || {
            while !stop_flag.load(Ordering::SeqCst) {
                match listener.accept() {
                    Ok((stream, _)) => {
                        let app = app.clone();
                        let token = server_token.clone();
                        std::thread::spawn(move || serve_connection(stream, app, token));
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

/// Replace the pairing token. Every old link stops working at once.
#[tauri::command]
pub(crate) fn remote_new_token(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<RemoteInfo, String> {
    let mut prefs = state.preferences();
    prefs.remote_token = new_token();
    state.set_preferences(prefs);
    state.save_preferences();
    apply(app)
}

struct Request {
    method: String,
    target: String,
    body: String,
}

fn read_request(stream: &mut TcpStream) -> Result<Request, String> {
    let mut data: Vec<u8> = Vec::new();
    let mut chunk = [0u8; 4096];
    let header_end = loop {
        let read = stream.read(&mut chunk).map_err(|error| error.to_string())?;
        if read == 0 {
            return Err("the request ended early".to_string());
        }
        data.extend_from_slice(&chunk[..read]);
        if let Some(index) = data.windows(4).position(|window| window == b"\r\n\r\n") {
            break index;
        }
        if data.len() > 64 * 1024 {
            return Err("the request is too large".to_string());
        }
    };
    let head = String::from_utf8_lossy(&data[..header_end]).to_string();
    let mut lines = head.split("\r\n");
    let first = lines.next().unwrap_or_default();
    let mut parts = first.split_whitespace();
    let method = parts.next().unwrap_or_default().to_uppercase();
    let target = parts.next().unwrap_or("/").to_string();
    let mut content_length = 0usize;
    for line in lines {
        if let Some((name, value)) = line.split_once(':') {
            if name.trim().eq_ignore_ascii_case("content-length") {
                content_length = value.trim().parse().unwrap_or(0);
            }
        }
    }
    if content_length > 256 * 1024 {
        return Err("the request is too large".to_string());
    }
    let body_start = header_end + 4;
    while data.len() < body_start + content_length {
        let read = stream.read(&mut chunk).map_err(|error| error.to_string())?;
        if read == 0 {
            break;
        }
        data.extend_from_slice(&chunk[..read]);
    }
    let body = String::from_utf8_lossy(&data[body_start..data.len().min(body_start + content_length)])
        .to_string();
    Ok(Request {
        method,
        target,
        body,
    })
}

fn write_response(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    body: &str,
) {
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();
}

fn token_from(target: &str) -> String {
    let Some((_, query)) = target.split_once('?') else {
        return String::new();
    };
    for pair in query.split('&') {
        if let Some(value) = pair.strip_prefix("token=") {
            return value.to_string();
        }
    }
    String::new()
}

fn same_token(left: &str, right: &str) -> bool {
    left.len() == right.len()
        && left.len() >= 8
        && left
            .bytes()
            .zip(right.bytes())
            .fold(0u8, |acc, (a, b)| acc | (a ^ b))
            == 0
}

fn serve_connection(mut stream: TcpStream, app: AppHandle, token: String) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));
    let request = match read_request(&mut stream) {
        Ok(request) => request,
        Err(message) => {
            write_response(&mut stream, "400 Bad Request", "text/plain; charset=utf-8", &message);
            return;
        }
    };
    let route = request
        .target
        .split('?')
        .next()
        .unwrap_or("/")
        .to_string();
    if request.method == "GET" && (route == "/" || route == "/index.html") {
        write_response(&mut stream, "200 OK", "text/html; charset=utf-8", PAGE);
        return;
    }
    if !route.starts_with("/api/") {
        write_response(&mut stream, "404 Not Found", "text/plain; charset=utf-8", "Not found");
        return;
    }
    let supplied = token_from(&request.target);
    if !same_token(&supplied, &token) {
        write_response(
            &mut stream,
            "401 Unauthorized",
            "application/json",
            r#"{"error":"The pairing token is not correct."}"#,
        );
        return;
    }
    if route == "/api/state" && request.method == "GET" {
        let state = app.state::<AppState>();
        let body = serde_json::json!({
            "downloads": state.infos(),
            "queue": state.queue().snapshot(),
        })
        .to_string();
        write_response(&mut stream, "200 OK", "application/json", &body);
        return;
    }
    if route == "/api/action" && request.method == "POST" {
        let body = match handle_action(&app, &request.body) {
            Ok(()) => r#"{"ok":true}"#.to_string(),
            Err(message) => {
                let escaped = serde_json::to_string(&message).unwrap_or_else(|_| "\"error\"".to_string());
                write_response(
                    &mut stream,
                    "400 Bad Request",
                    "application/json",
                    &format!(r#"{{"error":{escaped}}}"#),
                );
                return;
            }
        };
        write_response(&mut stream, "200 OK", "application/json", &body);
        return;
    }
    write_response(&mut stream, "404 Not Found", "text/plain; charset=utf-8", "Not found");
}

fn handle_action(app: &AppHandle, body: &str) -> Result<(), String> {
    let value: serde_json::Value =
        serde_json::from_str(body).map_err(|_| "The request is not valid JSON.".to_string())?;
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
            if !is_fetchable_url(url) {
                return Err("Enter a link that starts with http://, https:// or ftp://.".to_string());
            }
            let dest = default_folder(app, &state).join(url_file_name(url, ""));
            let started = actions::start(
                app,
                &state,
                url.to_string(),
                dest,
                StartOptions {
                    queue: value.get("queue").and_then(serde_json::Value::as_bool).unwrap_or(false),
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

/// The page a phone opens. Every request carries the token from the address.
const PAGE: &str = r###"<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>B Download Manager</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#0d1117;color:#e6edf3;font:15px/1.45 system-ui,-apple-system,Segoe UI,sans-serif}
main{max-width:46rem;margin:0 auto;padding:16px 14px 40px}
h1{font-size:18px;margin:0 0 2px}p.sub{margin:0 0 14px;color:#8b949e;font-size:13px}
.card{background:#161b22;border:1px solid #30363d;border-radius:10px;padding:12px;margin-bottom:10px}
.row{display:flex;align-items:center;justify-content:space-between;gap:10px}.row+.row{margin-top:8px}
.name{font-weight:600;overflow-wrap:anywhere}.meta{color:#8b949e;font-size:12px;margin-top:2px;overflow-wrap:anywhere}
.bar{height:6px;background:#30363d;border-radius:99px;overflow:hidden;margin:9px 0}
.bar i{display:block;height:100%;background:#2f81f7;border-radius:99px}
button{font:inherit;font-size:13px;border:1px solid #30363d;background:#21262d;color:#e6edf3;border-radius:7px;padding:7px 11px;cursor:pointer}
button.primary{background:#238636;border-color:#2ea043}button.warn{background:#9e6a03;border-color:#bb8009}button.danger{background:#8e1c1c;border-color:#b62324}
button:disabled{opacity:.5}.actions{display:flex;gap:6px;flex-wrap:wrap}
input{font:inherit;flex:1;min-width:0;border:1px solid #30363d;background:#0d1117;color:#e6edf3;border-radius:7px;padding:9px 10px}
form.add{display:flex;gap:8px}.empty{color:#8b949e;text-align:center;padding:28px 8px}
#status{min-height:18px;font-size:12px;color:#f0883e;margin:6px 0}
.status{text-transform:capitalize}
</style></head><body><main>
<h1>B Download Manager</h1><p class="sub">Remote control on your local network.</p>
<div id="status" role="status"></div>
<div id="login" class="card" hidden><div class="name">Pairing token</div><p class="meta">Enter the token shown in Options &gt; Advanced on the computer.</p>
<form id="loginForm" class="add" style="margin-top:10px"><input id="tokenInput" autocomplete="off" placeholder="Token"><button class="primary" type="submit">Connect</button></form></div>
<div id="app" hidden>
<div class="card"><div class="row"><strong>Queue</strong><div class="actions"><button id="startQueue" class="primary">Start queue</button><button id="stopQueue" class="warn">Stop queue</button></div></div></div>
<form id="addForm" class="card add"><input id="url" type="url" placeholder="Paste a download link" autocomplete="off" required><button class="primary" type="submit">Download</button></form>
<div id="list"></div>
</div>
</main>
<script>
const $ = (id) => document.getElementById(id);
let token = new URLSearchParams(location.search).get('token') || localStorage.getItem('bdm-token') || '';
if (token) localStorage.setItem('bdm-token', token);
function note(text){ $('status').textContent = text || ''; }
function esc(value){ return String(value == null ? '' : value).replace(/[&<>]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c])); }
function fmt(bytes){ if (!bytes) return '0 B'; const units = ['B','KB','MB','GB','TB']; let i = 0; let n = bytes; while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; } return n.toFixed(i ? 1 : 0) + ' ' + units[i]; }
function fileName(dest){ return String(dest || '').split(/[\\/]/).pop() || 'Download'; }
function apiUrl(path){ return path + (path.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(token); }
async function api(path, options){ const response = await fetch(apiUrl(path), options); const data = await response.json().catch(() => ({})); if (!response.ok) throw new Error(data.error || ('Request failed: ' + response.status)); return data; }
async function action(name, extra){ try { await api('/api/action', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(Object.assign({ action: name }, extra || {})) }); note(''); await refresh(); } catch (error) { note(error.message); } }
const labels = { queued:'Queued', running:'Downloading', paused:'Paused', completed:'Completed', failed:'Failed', cancelled:'Stopped' };
function buttons(item){
  const id = item.id; const name = item.status;
  if (name === 'running') return '<button data-act="pause" data-id="' + id + '" class="warn">Pause</button><button data-act="cancel" data-id="' + id + '" class="danger">Stop</button>';
  if (name === 'paused' || name === 'failed' || name === 'cancelled') return '<button data-act="resume" data-id="' + id + '" class="primary">Resume</button><button data-act="cancel" data-id="' + id + '" class="danger">Stop</button>';
  if (name === 'queued') return '<button data-act="dequeue" data-id="' + id + '">Remove from queue</button>';
  return '';
}
function render(data){
  const items = (data.downloads || []).slice().sort((a,b) => b.id - a.id);
  if (!items.length) { $('list').innerHTML = '<div class="empty">No downloads yet. Paste a link above.</div>'; return; }
  $('list').innerHTML = items.map(item => {
    const total = item.total || 0; const done = item.downloaded || 0; const percent = total > 0 ? Math.min(100, Math.round(done / total * 100)) : 0;
    const detail = (labels[item.status] || item.status) + ' · ' + fmt(done) + (total > 0 ? ' of ' + fmt(total) + ' (' + percent + '%)' : '');
    const error = item.error ? '<div class="meta" style="color:#f85149">' + esc(item.error) + '</div>' : '';
    return '<div class="card"><div class="row"><div style="min-width:0"><div class="name">' + esc(fileName(item.dest)) + '</div><div class="meta">' + esc(detail) + '</div>' + error + '</div><div class="actions">' + buttons(item) + '</div></div>' + (item.status === 'running' || item.status === 'paused' || item.status === 'queued' ? '<div class="bar"><i style="width:' + percent + '%"></i></div>' : '') + '</div>';
  }).join('');
}
async function refresh(){ if (!token) return; try { const data = await api('/api/state'); render(data); } catch (error) { note(error.message); } }
async function boot(){
  if (!token) { $('login').hidden = false; $('app').hidden = true; return; }
  try { const data = await api('/api/state'); $('login').hidden = true; $('app').hidden = false; render(data); } catch (error) { $('login').hidden = false; $('app').hidden = true; note(error.message); }
}
$('loginForm').addEventListener('submit', (event) => { event.preventDefault(); token = $('tokenInput').value.trim(); if (!token) return; localStorage.setItem('bdm-token', token); note(''); boot(); });
$('addForm').addEventListener('submit', (event) => { event.preventDefault(); const url = $('url').value.trim(); if (!url) return; action('add', { url }).then(() => { if (!$('status').textContent) $('url').value = ''; }); });
$('startQueue').addEventListener('click', () => action('start-queue'));
$('stopQueue').addEventListener('click', () => action('stop-queue'));
$('list').addEventListener('click', (event) => { const button = event.target.closest('button[data-act]'); if (!button) return; action(button.dataset.act, { id: Number(button.dataset.id) }); });
boot();
setInterval(refresh, 1500);
</script></body></html>
"###;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_token_is_long_and_hex() {
        let token = new_token();
        assert_eq!(token.len(), 32);
        assert!(token.chars().all(|c| c.is_ascii_hexdigit()));
        assert!(!same_token(&token, "short"));
        assert!(same_token(&token, &token));
    }

    #[test]
    fn the_token_is_read_from_the_address() {
        assert_eq!(token_from("/api/state?token=abc123"), "abc123");
        assert_eq!(token_from("/"), "");
    }
}
