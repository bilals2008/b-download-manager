//! Where the bytes of a download come from.
//!
//! The engine drives every protocol the same way: it asks the source how big
//! the file is, it splits the file into ranges, and it opens a transfer for
//! the bytes of a range. HTTP and FTP differ only in how a range is asked
//! for and how big the file is.

use std::time::Duration;

use futures_util::Stream;

use crate::ftp;
use crate::http;

/// How a failed transfer should be treated by the retry loop.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FailureKind {
    /// Asking again may work: a timeout, a reset, a busy server.
    Transient,
    /// Asking again changes nothing: a missing file, a bad disk write.
    Permanent,
    /// The server now serves a different file. The bytes on disk belong to
    /// the old version and must not be joined into the new one.
    Changed,
    /// The server sent the whole file instead of the range. One connection
    /// can still fetch it, so the caller falls back to a single stream.
    RangeIgnored,
}

/// How every message about a server-side change starts.
pub const CHANGED_PREFIX: &str = "the file changed on the server";

/// The message used when the copy on the server is not the copy on disk.
pub const CHANGED_MESSAGE: &str =
    "the file changed on the server since the download started; start it again";

/// The message used when the server answered a range request with the whole
/// file.
pub const RANGE_IGNORED_MESSAGE: &str = "the server ignored the Range request";

/// A transfer that failed. The extra fields drive the retry policy.
#[derive(Debug, Clone)]
pub struct TransferError {
    pub message: String,
    /// The status the server answered with, when there was one.
    pub status: Option<u16>,
    /// How long the server asked us to wait, when it said so.
    pub retry_after: Option<Duration>,
    pub kind: FailureKind,
}

impl TransferError {
    pub fn msg(message: impl Into<String>) -> Self {
        Self::with_kind(message, FailureKind::Transient)
    }

    /// A failure that a retry cannot fix.
    pub fn permanent(message: impl Into<String>) -> Self {
        Self::with_kind(message, FailureKind::Permanent)
    }

    /// The file on the server is not the file on disk.
    pub fn changed(message: impl Into<String>) -> Self {
        Self::with_kind(message, FailureKind::Changed)
    }

    /// The server answered with the whole file instead of the range.
    pub fn range_ignored(message: impl Into<String>) -> Self {
        Self::with_kind(message, FailureKind::RangeIgnored)
    }

    pub fn with_kind(message: impl Into<String>, kind: FailureKind) -> Self {
        Self {
            message: message.into(),
            status: None,
            retry_after: None,
            kind,
        }
    }

    pub fn is_transient(&self) -> bool {
        self.kind == FailureKind::Transient
    }
}

/// A stream of bytes, with the errors the source ran into.
pub type ByteStream = std::pin::Pin<Box<dyn Stream<Item = Result<Vec<u8>, String>> + Send>>;

/// What the server said about the file when we asked.
#[derive(Debug, Clone)]
pub struct Probe {
    /// Total size of the file. `None` means the server did not know it.
    pub total: Option<u64>,
    /// Whether the file can be read in ranges.
    pub ranges: bool,
    /// The name the server gives the file, when it gives one.
    pub name: Option<String>,
    /// The entity tag the server gave, when it gave one.
    pub etag: Option<String>,
    /// The last modification date the server gave, when it gave one.
    pub last_modified: Option<String>,
}

impl Probe {
    /// The value to send in `If-Range`, when the server gave a usable one.
    ///
    /// An entity tag is the stronger proof; a date is the fallback. A weak
    /// tag (`W/"..."`) cannot be used for a range: it only promises semantic
    /// equivalence, not byte equality.
    pub fn validator(&self) -> Option<String> {
        http::validator(self.etag.as_deref(), self.last_modified.as_deref())
    }
}

/// A place to download from.
pub enum Source {
    Http {
        url: String,
        /// The clients the requests may use: the reader's own route, and the
        /// ones a proxy script names for the addresses it decides about.
        clients: std::sync::Arc<crate::net::Clients>,
    },
    Ftp {
        host: String,
        port: u16,
        user: String,
        password: String,
        path: String,
    },
}

impl Source {
    /// Read a URL and work out where it points.
    ///
    /// `proxy` is the proxy the user set, if there is one. Both HTTP and
    /// SOCKS proxies are addresses that reqwest understands.
    ///
    /// `referer` is the page the link was on, when the browser knew it. It is
    /// a default header of the client, so every range carries it, the way the
    /// reference binary sends the page a file was linked from.
    pub fn parse(url: &str, proxy: Option<&str>, referer: Option<&str>) -> Result<Self, String> {
        Self::parse_with_headers(url, proxy, referer, &[])
    }

    /// Read a URL, with extra headers the page's browser sent.
    ///
    /// The headers are already filtered by the caller: only the ones the page
    /// sent for the manifest's own origin may travel here, and a value that
    /// would start another header line has been dropped. An invalid header is
    /// dropped again here rather than failing the download.
    pub fn parse_with_headers(
        url: &str,
        proxy: Option<&str>,
        referer: Option<&str>,
        headers: &[(String, String)],
    ) -> Result<Self, String> {
        if let Some(rest) = url.strip_prefix("ftp://") {
            return Self::parse_ftp(rest);
        }
        if url.starts_with("http://") || url.starts_with("https://") {
            let clients = Self::http_clients(url, proxy, referer, headers)?;
            return Self::http_with(url, clients);
        }
        Err("the URL must start with http://, https:// or ftp://".to_string())
    }

    /// The client an HTTP source is built on: the reader's network choices,
    /// the page's headers, and the browser identity this address expects.
    ///
    /// It is separate from [`Source::http_with`] so a media track can build
    /// one client and use it for every fragment. A client owns the connection
    /// pool: a client per fragment means a TCP connection and a TLS handshake
    /// per fragment, which is what made a segmented video crawl.
    pub fn http_clients(
        url: &str,
        proxy: Option<&str>,
        referer: Option<&str>,
        headers: &[(String, String)],
    ) -> Result<std::sync::Arc<crate::net::Clients>, String> {
        // A URL without a host is not a file anywhere. The request would fail
        // later with a message about the transport instead of the address the
        // reader can fix.
        let parsed =
            reqwest::Url::parse(url).map_err(|_| "the URL is not a valid address".to_string())?;
        if parsed.host_str().is_none() {
            return Err("the URL has no host".to_string());
        }
        let mut builder = crate::net::client_builder(parsed.host_str(), proxy, None)?
            .user_agent(http::USER_AGENT)
            .redirect(reqwest::redirect::Policy::limited(10))
            // A confirmation page sets a cookie and the download of the file
            // itself carries it; the jar stays in the client, so it travels
            // with the range requests of this download too.
            .cookie_store(true)
            // A server that stops answering must not hold a connection slot
            // for ever. The slot belongs to the whole application, so one
            // dead server would hold every other download back.
            .connect_timeout(Duration::from_secs(30))
            .read_timeout(Duration::from_secs(120));

        let mut defaults = reqwest::header::HeaderMap::new();
        // The referer comes from the browser, so it is untrusted input.
        // `from_str` refuses a value that would start a new header line.
        if let Some(referer) = referer.map(str::trim).filter(|r| !r.is_empty()) {
            let value = reqwest::header::HeaderValue::from_str(referer)
                .map_err(|_| "the referer is not a usable header".to_string())?;
            defaults.insert(reqwest::header::REFERER, value);
        }
        for (name, value) in headers {
            let Ok(name) = reqwest::header::HeaderName::from_bytes(name.as_bytes()) else {
                continue;
            };
            let Ok(value) = reqwest::header::HeaderValue::from_str(value) else {
                continue;
            };
            defaults.insert(name, value);
        }
        if !defaults.is_empty() {
            builder = builder.default_headers(defaults);
        }

        let client = builder.build().map_err(|e| e.to_string())?;
        Ok(std::sync::Arc::new(crate::net::Clients::new(client)?))
    }

    /// An HTTP source over a client that is already built.
    ///
    /// The fragments of one media track are many addresses for one
    /// representation, so they share a client: the connections the first
    /// fragment opened are reused by the ones after it instead of a handshake
    /// being paid for each of them.
    pub fn http_with(
        url: &str,
        clients: std::sync::Arc<crate::net::Clients>,
    ) -> Result<Self, String> {
        let parsed =
            reqwest::Url::parse(url).map_err(|_| "the URL is not a valid address".to_string())?;
        if parsed.host_str().is_none() {
            return Err("the URL has no host".to_string());
        }
        Ok(Source::Http {
            url: url.to_string(),
            clients,
        })
    }

    /// `ftp://[user[:password]@]host[:port]/path`
    fn parse_ftp(rest: &str) -> Result<Self, String> {
        let (credentials, rest) = match rest.rsplit_once('@') {
            Some((credentials, rest)) => (Some(credentials), rest),
            None => (None, rest),
        };

        let (user, password) = match credentials {
            Some(credentials) => match credentials.split_once(':') {
                Some((user, password)) => (user.to_string(), password.to_string()),
                None => (credentials.to_string(), String::new()),
            },
            None => ("anonymous".to_string(), "anonymous@".to_string()),
        };

        let (host_port, path) = match rest.find('/') {
            Some(index) => (&rest[..index], &rest[index..]),
            None => (rest, "/"),
        };
        let (host, port) = match host_port.rsplit_once(':') {
            Some((host, port)) => (
                host.to_string(),
                port.parse::<u16>()
                    .map_err(|_| "the port must be a number")?,
            ),
            None => (host_port.to_string(), 21),
        };

        if host.is_empty() {
            return Err("the URL has no host".to_string());
        }

        Ok(Source::Ftp {
            host,
            port,
            user,
            password,
            path: path.to_string(),
        })
    }

    /// Ask the server how big the file is.
    pub async fn probe(&self) -> Result<Probe, TransferError> {
        match self {
            Source::Http { url, clients } => {
                let client = clients.for_url(url).map_err(TransferError::permanent)?;
                http::probe(&client, url).await
            }
            Source::Ftp {
                host,
                port,
                user,
                password,
                path,
            } => {
                let total = ftp::size(host, *port, user, password, path)
                    .await
                    .map_err(TransferError::msg)?;
                Ok(Probe {
                    total: Some(total),
                    ranges: true,
                    name: None,
                    etag: None,
                    last_modified: None,
                })
            }
        }
    }

    /// Open a transfer that yields the bytes of a range.
    ///
    /// `to` of `None` means "to the end of the file". `if_range` is the
    /// validator the probe was answered with: the server answers the whole
    /// file instead of the range when its copy has changed since. `total` is
    /// the size the probe promised, so a `Content-Range` that names another
    /// size is caught before its bytes reach the disk.
    pub async fn open(
        &self,
        from: u64,
        to: Option<u64>,
        covers_all: bool,
        if_range: Option<&str>,
        total: Option<u64>,
    ) -> Result<ByteStream, TransferError> {
        match self {
            Source::Http { url, clients } => {
                let client = clients.for_url(url).map_err(TransferError::permanent)?;
                http::open_range(&client, url, from, to, covers_all, if_range, total).await
            }
            Source::Ftp {
                host,
                port,
                user,
                password,
                path,
            } => ftp::open_range(host, *port, user, password, path, from, to)
                .await
                .map_err(TransferError::msg),
        }
    }
}

/// The URL without the password.
///
/// The manifest of a download lies next to the file, which may sit in a
/// folder that is shared, so the password is not written there.
pub fn redacted(url: &str) -> String {
    match url.split_once("://") {
        Some(("ftp", rest)) => match rest.split_once('@') {
            Some((credentials, host)) => match credentials.split_once(':') {
                Some((user, _)) => format!("ftp://{user}:***@{host}"),
                None => url.to_string(),
            },
            None => url.to_string(),
        },
        _ => url.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_ftp_url_is_read() {
        let source = Source::parse("ftp://user:secret@example.com/pub/file.bin", None, None)
            .expect("ftp url");
        match source {
            Source::Ftp {
                host,
                port,
                user,
                password,
                path,
            } => {
                assert_eq!(host, "example.com");
                assert_eq!(port, 21);
                assert_eq!(user, "user");
                assert_eq!(password, "secret");
                assert_eq!(path, "/pub/file.bin");
            }
            Source::Http { .. } => panic!("the url must be an ftp url"),
        }
    }

    #[test]
    fn an_ftp_url_without_a_port_uses_the_default_one() {
        let source = Source::parse("ftp://example.com/file.bin", None, None).expect("ftp url");
        match source {
            Source::Ftp {
                host,
                port,
                user,
                path,
                ..
            } => {
                assert_eq!(host, "example.com");
                assert_eq!(port, 21);
                assert_eq!(user, "anonymous");
                assert_eq!(path, "/file.bin");
            }
            Source::Http { .. } => panic!("the url must be an ftp url"),
        }
    }

    #[test]
    fn an_ftp_url_with_a_port_is_read() {
        let source = Source::parse("ftp://example.com:2121/file.bin", None, None).expect("ftp url");
        match source {
            Source::Ftp { port, .. } => assert_eq!(port, 2121),
            Source::Http { .. } => panic!("the url must be an ftp url"),
        }
    }

    #[test]
    fn a_url_of_another_scheme_is_refused() {
        assert!(Source::parse("magnet:?xt=urn:btih:1", None, None).is_err());
        assert!(Source::parse("file:///c:/windows", None, None).is_err());
    }

    #[test]
    fn an_http_url_is_read() {
        assert!(matches!(
            Source::parse("https://example.com/a.bin", None, None).expect("http url"),
            Source::Http { .. }
        ));
    }

    #[test]
    fn an_http_url_without_a_host_is_refused() {
        assert!(Source::parse("https:///", None, None).is_err());
        assert!(Source::parse("https://", None, None).is_err());
        // A URL with extra slashes still names a host, so it is a real address.
        assert!(Source::parse("https:///a.bin", None, None).is_ok());
    }

    #[test]
    fn a_password_is_not_written_to_disk() {
        assert_eq!(
            redacted("ftp://user:secret@example.com/file.bin"),
            "ftp://user:***@example.com/file.bin"
        );
    }

    #[test]
    fn a_url_without_a_password_is_left_alone() {
        assert_eq!(
            redacted("https://example.com/file.bin"),
            "https://example.com/file.bin"
        );
        assert_eq!(
            redacted("ftp://example.com/file.bin"),
            "ftp://example.com/file.bin"
        );
    }

    #[test]
    fn a_referer_that_would_start_a_header_is_refused() {
        let error = Source::parse(
            "https://example.com/a.bin",
            None,
            Some("https://example.com/\r\nX-Injected: 1"),
        )
        .err()
        .expect("the referer must be refused");
        assert!(error.contains("referer"), "error was: {error}");
    }

    #[test]
    fn a_proxy_that_cannot_be_used_is_reported() {
        let error = match Source::parse("https://example.com/a.bin", Some("not a proxy"), None) {
            Ok(_) => panic!("the proxy must be refused"),
            Err(error) => error,
        };
        assert!(error.contains("proxy"), "error was: {error}");
    }
}
