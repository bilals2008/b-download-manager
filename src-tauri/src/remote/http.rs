//! Request reading and response writing for the remote page.
//!
//! The parser is deliberately small: GET and POST only, no chunked bodies, a
//! bounded header and body size, and one response per connection. Every
//! response carries strict browser security headers.

use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::TcpStream;

pub(super) const MAX_HEADER_BYTES: usize = 16 * 1024;
pub(super) const MAX_BODY_BYTES: usize = 32 * 1024;
pub(super) const READ_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(5);
pub(super) const WRITE_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(5);

const REQUEST_HEADER: &str = "x-requested-with";
const REQUEST_HEADER_VALUE: &str = "bdm-remote";

pub(super) struct Request {
    pub method: String,
    pub target: String,
    pub headers: HashMap<String, String>,
    pub body: Vec<u8>,
}

fn find_header_end(data: &[u8]) -> Option<usize> {
    data.windows(4).position(|window| window == b"\r\n\r\n")
}

pub(super) fn read_request(
    stream: &mut TcpStream,
) -> Result<Request, (&'static str, &'static str)> {
    let mut data: Vec<u8> = Vec::with_capacity(1024);
    let mut chunk = [0u8; 2048];
    let header_end = loop {
        let read = stream
            .read(&mut chunk)
            .map_err(|_| ("408 Request Timeout", "The request did not arrive in time."))?;
        if read == 0 {
            return Err(("400 Bad Request", "The request ended early."));
        }
        data.extend_from_slice(&chunk[..read]);
        if let Some(index) = find_header_end(&data) {
            break index;
        }
        if data.len() > MAX_HEADER_BYTES {
            return Err((
                "431 Request Header Fields Too Large",
                "The request headers are too large.",
            ));
        }
    };
    if header_end > MAX_HEADER_BYTES {
        return Err((
            "431 Request Header Fields Too Large",
            "The request headers are too large.",
        ));
    }
    let head = std::str::from_utf8(&data[..header_end])
        .map_err(|_| ("400 Bad Request", "The request headers are not valid text."))?;
    let mut lines = head.split("\r\n");
    let request_line = lines
        .next()
        .ok_or(("400 Bad Request", "The request line is missing."))?;
    let mut parts = request_line.split(' ');
    let method = parts
        .next()
        .ok_or(("400 Bad Request", "The method is missing."))?
        .to_ascii_uppercase();
    let target = parts
        .next()
        .ok_or(("400 Bad Request", "The address is missing."))?
        .to_string();
    let version = parts
        .next()
        .ok_or(("400 Bad Request", "The protocol is missing."))?;
    if parts.next().is_some()
        || method.is_empty()
        || target.is_empty()
        || !matches!(version, "HTTP/1.1" | "HTTP/1.0")
    {
        return Err(("400 Bad Request", "The request line is not valid."));
    }
    if target.len() > 256
        || !target.starts_with('/')
        || target.bytes().any(|byte| byte <= b' ' || byte == 0x7f)
    {
        return Err(("400 Bad Request", "The request address is not valid."));
    }
    let mut headers: HashMap<String, String> = HashMap::new();
    for line in lines {
        if line.len() > 8192 {
            return Err((
                "431 Request Header Fields Too Large",
                "A request header is too long.",
            ));
        }
        let Some((name, value)) = line.split_once(':') else {
            return Err(("400 Bad Request", "A request header is not valid."));
        };
        let name = name.trim().to_ascii_lowercase();
        if name.is_empty()
            || !name
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
        {
            return Err(("400 Bad Request", "A request header name is not valid."));
        }
        let value = value.trim();
        if value
            .bytes()
            .any(|byte| byte == 0 || byte == b'\r' || byte == b'\n')
        {
            return Err(("400 Bad Request", "A request header value is not valid."));
        }
        if name == "transfer-encoding" {
            return Err(("400 Bad Request", "Chunked requests are not accepted."));
        }
        match headers.get(&name) {
            Some(old) if name == "content-length" && old != value => {
                return Err(("400 Bad Request", "The request has two different lengths."));
            }
            Some(old) if name == "cookie" => {
                headers.insert(name, format!("{old}; {value}"));
            }
            Some(_) => {}
            None => {
                headers.insert(name, value.to_string());
            }
        }
    }
    if !headers.contains_key("host") {
        return Err(("400 Bad Request", "The Host header is missing."));
    }
    let content_length = match headers.get("content-length") {
        Some(value) => value
            .parse::<usize>()
            .map_err(|_| ("400 Bad Request", "The Content-Length header is not valid."))?,
        None => 0,
    };
    if content_length > MAX_BODY_BYTES {
        return Err(("413 Payload Too Large", "The request body is too large."));
    }
    let body_start = header_end + 4;
    while data.len() < body_start + content_length {
        let read = stream.read(&mut chunk).map_err(|_| {
            (
                "408 Request Timeout",
                "The request body did not arrive in time.",
            )
        })?;
        if read == 0 {
            return Err(("400 Bad Request", "The request body ended early."));
        }
        data.extend_from_slice(&chunk[..read]);
    }
    let body = data[body_start..body_start + content_length].to_vec();
    Ok(Request {
        method,
        target,
        headers,
        body,
    })
}

pub(super) fn write_response(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    body: &str,
    nonce: Option<&str>,
    extra: Option<&str>,
) {
    let mut head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nReferrer-Policy: no-referrer\r\nPermissions-Policy: camera=(), microphone=(), geolocation=()\r\nCross-Origin-Opener-Policy: same-origin\r\nCross-Origin-Resource-Policy: same-origin\r\n",
        body.len()
    );
    match nonce {
        Some(value) => head.push_str(&format!(
            "Content-Security-Policy: default-src 'none'; script-src 'nonce-{value}'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'\r\n"
        )),
        None => head.push_str(
            "Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri 'none'\r\n",
        ),
    }
    if let Some(line) = extra {
        head.push_str(line);
        head.push_str("\r\n");
    }
    head.push_str("\r\n");
    let mut bytes = Vec::with_capacity(head.len() + body.len());
    bytes.extend_from_slice(head.as_bytes());
    bytes.extend_from_slice(body.as_bytes());
    let _ = stream.write_all(&bytes);
    let _ = stream.flush();
}

pub(super) fn json_error(message: &str) -> String {
    serde_json::json!({ "error": message }).to_string()
}

pub(super) fn is_json(headers: &HashMap<String, String>) -> bool {
    headers
        .get("content-type")
        .and_then(|value| value.split(';').next())
        .map(|value| value.trim().eq_ignore_ascii_case("application/json"))
        .unwrap_or(false)
}

pub(super) fn has_request_header(headers: &HashMap<String, String>) -> bool {
    headers
        .get(REQUEST_HEADER)
        .map(|value| value.trim().eq_ignore_ascii_case(REQUEST_HEADER_VALUE))
        .unwrap_or(false)
}
