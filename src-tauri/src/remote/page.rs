//! The page a phone opens. The token is read from the address fragment,
//! posted once to `/api/login`, and never kept in a URL or browser storage.

pub(super) const PAGE: &str = r###"<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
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
<h1>B Download Manager</h1><p class="sub">Secure remote control on your local network.</p>
<div id="status" role="status"></div>
<div id="login" class="card" hidden><div class="name">Pair with this computer</div><p class="meta">Open the full address shown in Options &gt; Advanced on the computer, or type the pairing token shown there.</p>
<form id="loginForm" class="add" style="margin-top:10px" autocomplete="off"><input id="tokenInput" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Pairing token"><button class="primary" type="submit">Connect</button></form></div>
<div id="app" hidden>
<div class="card"><div class="row"><strong>Queue</strong><div class="actions"><button id="startQueue" class="primary">Start queue</button><button id="stopQueue" class="warn">Stop queue</button><button id="logout">Disconnect</button></div></div></div>
<form id="addForm" class="card add"><input id="url" type="url" placeholder="Paste a download link" autocomplete="off" required><button class="primary" type="submit">Download</button></form>
<div id="list"></div>
</div>
</main>
<script nonce="{{NONCE}}">
const $ = (id) => document.getElementById(id);
const HEADERS = { 'X-Requested-With': 'bdm-remote' };
let timer = null;
let refreshing = false;
function note(text){ $('status').textContent = text || ''; }
function esc(value){ return String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function fmt(bytes){ if (!bytes) return '0 B'; const units = ['B','KB','MB','GB','TB']; let i = 0; let n = bytes; while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; } return n.toFixed(i ? 1 : 0) + ' ' + units[i]; }
function fileName(dest){ return String(dest || '').split(/[\\/]/).pop() || 'Download'; }
function errorWithStatus(message, status){ const error = new Error(message); error.status = status; return error; }
async function api(path, options){
  const headers = Object.assign({}, HEADERS, (options && options.headers) || {});
  const response = await fetch(path, Object.assign({ credentials: 'same-origin', cache: 'no-store' }, options || {}, { headers }));
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw errorWithStatus(data.error || ('Request failed: ' + response.status), response.status);
  return data;
}
async function login(token){
  const response = await fetch('/api/login', {
    method: 'POST', credentials: 'same-origin', cache: 'no-store',
    headers: Object.assign({ 'Content-Type': 'application/json' }, HEADERS),
    body: JSON.stringify({ token })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Could not connect.');
}
function stopPolling(){ if (timer) { clearTimeout(timer); timer = null; } }
function schedule(){ stopPolling(); timer = setTimeout(refresh, 1500); }
function showLogin(message){
  stopPolling();
  $('app').hidden = true; $('login').hidden = false;
  if (message) note(message);
  $('tokenInput').focus();
}
function showApp(){
  $('login').hidden = true; $('app').hidden = false;
}
async function action(name, extra){
  try {
    await api('/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ action: name }, extra || {})) });
    note(''); await refresh();
  } catch (error) {
    if (error.status !== 401) note(error.message);
  }
}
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
async function refresh(){
  if (refreshing || $('app').hidden) return;
  refreshing = true;
  try {
    const data = await api('/api/state');
    render(data);
    schedule();
  } catch (error) {
    if (error.status === 401) showLogin(error.message);
    else { note(error.message); schedule(); }
  } finally { refreshing = false; }
}
async function boot(){
  const hash = location.hash.startsWith('#') ? location.hash.slice(1) : '';
  const paired = new URLSearchParams(hash).get('t');
  if (location.hash) history.replaceState(null, '', '/');
  try { localStorage.removeItem('bdm-token'); } catch (error) {}
  if (paired) {
    try { await login(paired.trim()); }
    catch (error) { showLogin(error.message); return; }
  }
  try {
    const data = await api('/api/state');
    showApp(); note(''); render(data); schedule();
  } catch (error) {
    showLogin(error.status === 401 ? '' : error.message);
  }
}
$('loginForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const input = $('tokenInput');
  const token = input.value.trim();
  if (!token) return;
  input.value = '';
  try {
    await login(token);
    const data = await api('/api/state');
    showApp(); note(''); render(data); schedule();
  } catch (error) { showLogin(error.message); }
});
$('addForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const url = $('url').value.trim();
  if (!url) return;
  action('add', { url }).then(() => { if (!$('status').textContent) $('url').value = ''; });
});
$('startQueue').addEventListener('click', () => action('start-queue'));
$('stopQueue').addEventListener('click', () => action('stop-queue'));
$('logout').addEventListener('click', async () => {
  stopPolling();
  try { await fetch('/api/logout', { method: 'POST', credentials: 'same-origin', headers: HEADERS }); } catch (error) {}
  showLogin('Disconnected. Pair again to continue.');
});
$('list').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-act]');
  if (!button) return;
  action(button.dataset.act, { id: Number(button.dataset.id) });
});
boot();
</script></body></html>
"###;
