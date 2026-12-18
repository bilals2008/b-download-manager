//! Security helpers for the phone remote page.
//!
//! Tokens and session ids come from the operating system's random source.
//! Sessions are short-lived, tied to the phone's address and held only in
//! memory. Wrong tokens trigger a per-address lockout.

use std::collections::HashMap;
use std::net::{IpAddr, Ipv6Addr};
use std::time::{Duration, Instant};

/// Length of a pairing token or session id, in hex characters (256 bits).
pub(super) const TOKEN_LEN: usize = 64;
pub(super) const COOKIE_NAME: &str = "bdm_session";
pub(super) const COOKIE_MAX_AGE: u64 = 30 * 60;
pub(super) const SESSION_IDLE: Duration = Duration::from_secs(COOKIE_MAX_AGE);
pub(super) const SESSION_MAX: Duration = Duration::from_secs(12 * 60 * 60);
pub(super) const LOGIN_MAX_FAILS: u32 = 5;
pub(super) const LOGIN_FAIL_WINDOW: Duration = Duration::from_secs(10 * 60);
pub(super) const LOGIN_LOCK: Duration = Duration::from_secs(15 * 60);
pub(super) const RATE_WINDOW: Duration = Duration::from_secs(60);
pub(super) const RATE_MAX: u32 = 180;
const MAX_TRACKED_PEERS: usize = 256;
const IDLE_PEER: Duration = Duration::from_secs(30 * 60);

/// Random bytes as lower-case hex. Fails closed when no secure source exists.
fn random_hex(bytes: usize) -> Result<String, String> {
    let mut out = vec![0u8; bytes];
    getrandom::fill(&mut out)
        .map_err(|_| "The secure random generator is not available.".to_string())?;
    Ok(out.iter().map(|byte| format!("{byte:02x}")).collect())
}

pub(super) fn new_token() -> Result<String, String> {
    random_hex(32)
}

pub(super) fn new_session_id() -> Result<String, String> {
    random_hex(32)
}

pub(super) fn new_nonce() -> Result<String, String> {
    random_hex(16)
}

fn is_hex_64(value: &str) -> bool {
    value.len() == TOKEN_LEN && value.bytes().all(|byte| byte.is_ascii_hexdigit())
}

/// A token must be 64 hex characters. Short or damaged values are replaced.
pub(super) fn is_strong_token(token: &str) -> bool {
    is_hex_64(token)
}

fn constant_time_eq(left: &str, right: &str) -> bool {
    if left.len() != right.len() {
        return false;
    }
    let mut diff = 0u8;
    for (a, b) in left.bytes().zip(right.bytes()) {
        diff |= a.to_ascii_lowercase() ^ b.to_ascii_lowercase();
    }
    diff == 0
}

/// Compare a supplied pairing token with the real one without leaking time.
pub(super) fn same_token(given: &str, expected: &str) -> bool {
    is_strong_token(expected) && is_hex_64(given) && constant_time_eq(given, expected)
}

#[derive(Clone, Copy)]
struct Session {
    peer: IpAddr,
    created: Instant,
    last_seen: Instant,
}

/// Signed-in phones. A session belongs to one address and expires after 30
/// minutes without use, or 12 hours in total.
pub(super) struct Sessions {
    items: HashMap<String, Session>,
}

impl Sessions {
    pub(super) fn new() -> Self {
        Self {
            items: HashMap::new(),
        }
    }

    fn purge(&mut self, now: Instant) {
        self.items.retain(|_, session| {
            now.saturating_duration_since(session.created) <= SESSION_MAX
                && now.saturating_duration_since(session.last_seen) <= SESSION_IDLE
        });
    }

    pub(super) fn create(&mut self, peer: IpAddr, now: Instant) -> Result<String, String> {
        self.purge(now);
        let id = new_session_id()?;
        self.items.insert(
            id.clone(),
            Session {
                peer,
                created: now,
                last_seen: now,
            },
        );
        Ok(id)
    }

    pub(super) fn valid(&mut self, id: &str, peer: IpAddr, now: Instant) -> bool {
        if !is_hex_64(id) {
            return false;
        }
        self.purge(now);
        let key = self
            .items
            .keys()
            .find(|key| constant_time_eq(id, key))
            .cloned();
        let Some(key) = key else {
            return false;
        };
        let Some(session) = self.items.get_mut(&key) else {
            return false;
        };
        if session.peer != peer {
            return false;
        }
        session.last_seen = now;
        true
    }

    pub(super) fn remove(&mut self, id: &str) {
        let key = self
            .items
            .keys()
            .find(|key| constant_time_eq(id, key))
            .cloned();
        if let Some(key) = key {
            self.items.remove(&key);
        }
    }

    pub(super) fn clear(&mut self) {
        self.items.clear();
    }

    pub(super) fn count(&mut self, now: Instant) -> usize {
        self.purge(now);
        self.items.len()
    }
}

/// The session id from a `Cookie` header, when it has a valid shape.
pub(super) fn session_from_cookie(header: &str) -> Option<String> {
    for part in header.split(';') {
        let part = part.trim();
        let Some((name, value)) = part.split_once('=') else {
            continue;
        };
        if name.trim() != COOKIE_NAME {
            continue;
        }
        let value = value.trim().trim_matches('"');
        if is_hex_64(value) {
            return Some(value.to_string());
        }
    }
    None
}

pub(super) fn cookie_header(session: &str) -> String {
    format!(
        "Set-Cookie: {COOKIE_NAME}={session}; Path=/; HttpOnly; SameSite=Strict; Max-Age={COOKIE_MAX_AGE}"
    )
}

pub(super) fn clear_cookie_header() -> String {
    format!("Set-Cookie: {COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0")
}

#[derive(Clone)]
struct PeerState {
    rate_start: Instant,
    rate_count: u32,
    fail_start: Instant,
    fails: u32,
    blocked_until: Option<Instant>,
}

/// Per-address request rate limiting and login lockout.
pub(super) struct Guard {
    peers: HashMap<IpAddr, PeerState>,
}

impl Guard {
    pub(super) fn new() -> Self {
        Self {
            peers: HashMap::new(),
        }
    }

    fn state_mut(&mut self, ip: IpAddr, now: Instant) -> &mut PeerState {
        if self.peers.len() >= MAX_TRACKED_PEERS && !self.peers.contains_key(&ip) {
            self.peers.retain(|_, state| {
                now.saturating_duration_since(state.rate_start) < IDLE_PEER
                    && state.blocked_until.map_or(true, |until| until > now)
            });
            if self.peers.len() >= MAX_TRACKED_PEERS {
                if let Some(oldest) = self
                    .peers
                    .iter()
                    .min_by_key(|(_, state)| state.rate_start)
                    .map(|(address, _)| *address)
                {
                    self.peers.remove(&oldest);
                }
            }
        }
        self.peers.entry(ip).or_insert(PeerState {
            rate_start: now,
            rate_count: 0,
            fail_start: now,
            fails: 0,
            blocked_until: None,
        })
    }

    pub(super) fn allow_request(&mut self, ip: IpAddr, now: Instant) -> bool {
        let state = self.state_mut(ip, now);
        if now.saturating_duration_since(state.rate_start) >= RATE_WINDOW {
            state.rate_start = now;
            state.rate_count = 0;
        }
        if state.rate_count >= RATE_MAX {
            return false;
        }
        state.rate_count += 1;
        true
    }

    /// Seconds left in a lockout, when this address may not try to pair.
    pub(super) fn login_wait(&mut self, ip: IpAddr, now: Instant) -> Option<u64> {
        let state = self.state_mut(ip, now);
        match state.blocked_until {
            Some(until) if until > now => Some((until - now).as_secs().max(1)),
            Some(_) => {
                state.blocked_until = None;
                state.fails = 0;
                state.fail_start = now;
                None
            }
            None => None,
        }
    }

    pub(super) fn login_failed(&mut self, ip: IpAddr, now: Instant) {
        let state = self.state_mut(ip, now);
        if now.saturating_duration_since(state.fail_start) >= LOGIN_FAIL_WINDOW {
            state.fail_start = now;
            state.fails = 0;
        }
        state.fails += 1;
        if state.fails >= LOGIN_MAX_FAILS {
            state.blocked_until = Some(now + LOGIN_LOCK);
            state.fails = 0;
            state.fail_start = now;
        }
    }

    pub(super) fn login_ok(&mut self, ip: IpAddr, now: Instant) {
        let state = self.state_mut(ip, now);
        state.fails = 0;
        state.fail_start = now;
        state.blocked_until = None;
    }
}

/// Only loopback, private, link-local and carrier-grade NAT addresses may
/// connect. Public addresses and unknown internet routes are refused.
pub(super) fn is_lan_peer(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            let [a, b, _, _] = v4.octets();
            a == 10
                || (a == 172 && (16..=31).contains(&b))
                || (a == 192 && b == 168)
                || (a == 169 && b == 254)
                || a == 127
                || (a == 100 && (64..=127).contains(&b))
        }
        IpAddr::V6(v6) => {
            if let Some(v4) = v6.to_ipv4_mapped() {
                return is_lan_peer(IpAddr::V4(v4));
            }
            if v6 == Ipv6Addr::LOCALHOST {
                return true;
            }
            let first = v6.segments()[0];
            (first & 0xfe00) == 0xfc00 || (first & 0xffc0) == 0xfe80
        }
    }
}

/// Split a `Host` header into its name and optional port.
fn split_host_port(host: &str) -> Option<(&str, Option<u16>)> {
    if let Some(rest) = host.strip_prefix('[') {
        let end = rest.find(']')?;
        let name = &rest[..end];
        let after = &rest[end + 1..];
        let port = if after.is_empty() {
            None
        } else if let Some(value) = after.strip_prefix(':') {
            Some(value.parse::<u16>().ok()?)
        } else {
            return None;
        };
        return Some((name, port));
    }
    if host.contains(':') {
        let (name, value) = host.rsplit_once(':')?;
        if name.is_empty() || value.is_empty() || name.contains(':') {
            return None;
        }
        return Some((name, Some(value.parse::<u16>().ok()?)));
    }
    Some((host, None))
}

/// Reject unknown Host names so a DNS name cannot be pointed at this server.
/// Only the machine's own LAN addresses, loopback and `localhost` are accepted.
pub(super) fn host_allowed(host_header: &str, port: u16, local_ips: &[String]) -> bool {
    let host = host_header.trim();
    if host.is_empty()
        || host.len() > 255
        || host
            .bytes()
            .any(|byte| byte <= b' ' || matches!(byte, b'/' | b'\\' | b'@' | b'?' | b'#' | b','))
    {
        return false;
    }
    let Some((name, host_port)) = split_host_port(host) else {
        return false;
    };
    let port_matches = match host_port {
        Some(value) => value == port,
        None => port == 80,
    };
    if !port_matches {
        return false;
    }
    if name.eq_ignore_ascii_case("localhost") {
        return true;
    }
    let Ok(parsed) = name.parse::<IpAddr>() else {
        return false;
    };
    if parsed.is_loopback() {
        return true;
    }
    local_ips
        .iter()
        .filter_map(|ip| ip.parse::<IpAddr>().ok())
        .any(|local| local == parsed)
}

/// A browser request that carries an Origin must name this same server.
pub(super) fn origin_allowed(origin: Option<&str>, host_header: &str) -> bool {
    match origin {
        None => true,
        Some(origin) => {
            let expected = format!("http://{}", host_header.trim());
            origin.eq_ignore_ascii_case(&expected)
        }
    }
}

/// Browsers send `Sec-Fetch-Site` on modern requests. Cross-site requests are
/// never part of the remote page.
pub(super) fn fetch_site_allowed(site: Option<&str>) -> bool {
    match site {
        None => true,
        Some(value) => value.eq_ignore_ascii_case("same-origin") || value.eq_ignore_ascii_case("none"),
    }
}
