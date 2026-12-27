use std::net::IpAddr;
use std::time::{Duration, Instant};

use super::page;
use super::sec::*;

fn ip(text: &str) -> IpAddr {
    text.parse().expect("an IP address")
}

#[test]
fn a_token_is_long_and_hex() {
    let token = new_token().expect("a token");
    assert_eq!(token.len(), 64);
    assert!(token.chars().all(|c| c.is_ascii_hexdigit()));
    assert!(is_strong_token(&token));
    assert!(same_token(&token, &token));
    assert!(same_token(&token.to_uppercase(), &token));
    assert!(!same_token(&token, "short"));
    assert!(!same_token("0".repeat(64).as_str(), &token));
    assert!(!is_strong_token("abc123"));
}

#[test]
fn only_local_network_peers_are_allowed() {
    for allowed in [
        "127.0.0.1",
        "10.0.2.15",
        "172.16.4.9",
        "172.31.255.1",
        "192.168.1.42",
        "169.254.1.4",
        "100.64.0.7",
        "::1",
        "fd12:3456::1",
        "fe80::1",
        "::ffff:192.168.1.9",
    ] {
        assert!(is_lan_peer(ip(allowed)), "{allowed} should be allowed");
    }
    for refused in [
        "8.8.8.8",
        "172.32.0.1",
        "203.0.113.10",
        "1.1.1.1",
        "2001:4860:4860::8888",
        "::ffff:8.8.8.8",
    ] {
        assert!(!is_lan_peer(ip(refused)), "{refused} should be refused");
    }
}

#[test]
fn a_host_header_must_name_this_machine_and_port() {
    let ips = vec!["192.168.1.180".to_string(), "fd00::5".to_string()];
    assert!(host_allowed("192.168.1.180:27580", 27580, &ips));
    assert!(host_allowed("LOCALHOST:27580", 27580, &ips));
    assert!(host_allowed("127.0.0.1:27580", 27580, &ips));
    assert!(host_allowed("[fd00::5]:27580", 27580, &ips));
    assert!(!host_allowed("evil.example:27580", 27580, &ips));
    assert!(!host_allowed("192.168.1.180:27581", 27580, &ips));
    assert!(!host_allowed("192.168.1.180", 27580, &ips));
    assert!(!host_allowed("evil@192.168.1.180:27580", 27580, &ips));
    assert!(!host_allowed("", 27580, &ips));
}

#[test]
fn an_origin_must_match_the_host_header() {
    assert!(origin_allowed(None, "192.168.1.180:27580"));
    assert!(origin_allowed(
        Some("http://192.168.1.180:27580"),
        "192.168.1.180:27580"
    ));
    assert!(!origin_allowed(
        Some("http://evil.example"),
        "192.168.1.180:27580"
    ));
    assert!(!origin_allowed(
        Some("https://192.168.1.180:27580"),
        "192.168.1.180:27580"
    ));
    assert!(fetch_site_allowed(Some("same-origin")));
    assert!(fetch_site_allowed(Some("none")));
    assert!(!fetch_site_allowed(Some("cross-site")));
}

#[test]
fn a_session_belongs_to_one_peer_and_expires() {
    let peer = ip("192.168.1.20");
    let other = ip("192.168.1.21");
    let start = Instant::now();
    let mut sessions = Sessions::new();
    let id = sessions.create(peer, start).expect("a session");
    assert_eq!(sessions.count(start), 1);
    assert!(sessions.valid(&id, peer, start + Duration::from_secs(60)));
    assert!(!sessions.valid(&id, other, start + Duration::from_secs(60)));
    // Idle for longer than 30 minutes signs the phone out.
    let idle = start + Duration::from_secs(60) + SESSION_IDLE + Duration::from_secs(1);
    assert!(!sessions.valid(&id, peer, idle));
    assert_eq!(sessions.count(idle), 0);

    let id = sessions.create(peer, start).expect("a session");
    assert!(!sessions.valid(&id, peer, start + Duration::from_secs(12 * 60 * 60 + 1)));
    let id = sessions.create(peer, start).expect("a session");
    sessions.remove(&id);
    assert!(!sessions.valid(&id, peer, start));
}

#[test]
fn a_cookie_is_read_safely() {
    let id = "a".repeat(64);
    assert_eq!(
        session_from_cookie(&format!("other=1; bdm_session={id}; theme=dark")),
        Some(id.clone())
    );
    assert_eq!(session_from_cookie("bdm_session=short"), None);
    assert_eq!(session_from_cookie(&format!("evil{id}={id}")), None);
    let header = cookie_header(&id);
    assert!(header.contains("HttpOnly"));
    assert!(header.contains("SameSite=Strict"));
    assert!(header.contains("Max-Age=1800"));
}

#[test]
fn wrong_tokens_lock_the_peer_out_and_requests_are_rate_limited() {
    let peer = ip("192.168.1.20");
    let start = Instant::now();
    let mut guard = Guard::new();
    assert!(guard.login_wait(peer, start).is_none());
    for _ in 0..LOGIN_MAX_FAILS {
        guard.login_failed(peer, start);
    }
    let wait = guard.login_wait(peer, start + Duration::from_secs(1));
    assert!(wait.is_some());
    assert!(wait.unwrap() > 0);
    // Still locked near the end, open again after the lock window.
    assert!(guard
        .login_wait(peer, start + LOGIN_LOCK - Duration::from_secs(1))
        .is_some());
    assert!(guard
        .login_wait(peer, start + LOGIN_LOCK + Duration::from_secs(1))
        .is_none());

    let mut guard = Guard::new();
    for _ in 0..RATE_MAX {
        assert!(guard.allow_request(peer, start));
    }
    assert!(!guard.allow_request(peer, start));
    assert!(guard.allow_request(peer, start + RATE_WINDOW + Duration::from_secs(1)));

    // Success clears earlier failures.
    let mut guard = Guard::new();
    for _ in 0..(LOGIN_MAX_FAILS - 1) {
        guard.login_failed(peer, start);
    }
    guard.login_ok(peer, start);
    for _ in 0..(LOGIN_MAX_FAILS - 1) {
        guard.login_failed(peer, start);
    }
    assert!(guard.login_wait(peer, start).is_none());
}

#[test]
fn the_page_uses_a_nonce_and_never_stores_the_token() {
    assert!(page::PAGE.contains("{{NONCE}}"));
    assert!(page::PAGE.contains("nonce=\"{{NONCE}}\""));
    assert!(!page::PAGE.contains("?token="));
    assert!(!page::PAGE.contains("localStorage.setItem"));
    assert!(page::PAGE.contains("/api/login"));
    assert!(page::PAGE.contains("history.replaceState"));
}
