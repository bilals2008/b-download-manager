//! Reading a hash out of the text it was copied from.
//!
//! A publisher writes a hash the way its page lays it out: with spaces, colons
//! or dashes between the bytes, with the algorithm's name in front of it
//! (`sha256:`), and with the file's name after it (`…  *file.iso`). All of
//! those are the same hash, and the comparison is done on the digits alone.

use super::{Algorithm, Error};

/// The expected hash as it is compared: lower-case hex digits, without the
/// spaces, colons and dashes a publisher's text may carry (`ab:cd:ef…`), and
/// without the name in front of it (`sha256:`) or the file name after it
/// (`…  *file.iso`).
///
/// A hash that is not the length of the algorithm is refused rather than
/// compared: a hash of another algorithm would only ever differ, and saying
/// so is more use than a mismatch.
pub fn normalise(text: &str, algorithm: Algorithm) -> Result<String, Error> {
    let wanted = algorithm.digits();
    let mut longest = 0;
    for run in hex_runs(without_name(text)) {
        if run.len() == wanted {
            return Ok(run);
        }
        longest = longest.max(run.len());
    }
    Err(Error::Length {
        expected: wanted,
        found: longest,
    })
}

/// The text without the algorithm name in front of it (`sha256:…`,
/// `algo:md5=…`).
fn without_name(text: &str) -> &str {
    for (at, c) in text.char_indices() {
        if c != ':' && c != '=' {
            continue;
        }
        if Algorithm::parse(&text[..at]).is_some() {
            return &text[at + c.len_utf8()..];
        }
    }
    text
}

/// The hex runs of a text: the digits, with the spaces, colons and dashes
/// between them left out. A run stops where the text stops being a hash
/// (the file name after it, the brackets around it).
fn hex_runs(text: &str) -> Vec<String> {
    let chars: Vec<char> = text.chars().collect();
    let mut runs = Vec::new();
    let mut at = 0;
    while at < chars.len() {
        if !chars[at].is_ascii_hexdigit() {
            at += 1;
            continue;
        }
        let mut run = String::new();
        while at < chars.len() {
            let c = chars[at];
            if c.is_ascii_hexdigit() {
                run.push(c.to_ascii_lowercase());
                at += 1;
            } else if (c.is_whitespace() || c == ':' || c == '-')
                && chars
                    .get(at + 1)
                    .is_some_and(|next| next.is_ascii_hexdigit())
            {
                // A separator inside the hash: the digits go on either side.
                at += 1;
            } else {
                break;
            }
        }
        runs.push(run);
    }
    runs
}

/// The digits a hex number is written with.
const DIGITS: &[u8; 16] = b"0123456789abcdef";

/// The bytes as hex, in lower case.
pub(super) fn hex(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        out.push(DIGITS[usize::from(byte >> 4)] as char);
        out.push(DIGITS[usize::from(byte & 0x0f)] as char);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_hash_is_read_out_of_the_text_it_was_copied_from() {
        let hash = "d7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592";
        assert_eq!(normalise(hash, Algorithm::Sha256).expect("a hash"), hash);
        // The spaces, the colons and the dashes of a copied hash.
        assert_eq!(
            normalise(
                "D7A8 FBB3 07D7 8094 69CA 9ABC B008 2E4F 8D56 51E4 6D3C DB76 2D02 D0BF 37C9 E592",
                Algorithm::Sha256
            )
            .expect("a hash"),
            hash
        );
        assert_eq!(
            normalise(
                "d7a8:fbb3:07d7:8094:69ca:9abc:b008:2e4f:8d56:51e4:6d3c:db76:2d02:d0bf:37c9:e592",
                Algorithm::Sha256
            )
            .expect("a hash"),
            hash
        );
        assert_eq!(
            normalise(
                "d7a8-fbb3-07d7-8094-69ca-9abc-b008-2e4f-8d56-51e4-6d3c-db76-2d02-d0bf-37c9-e592",
                Algorithm::Sha256
            )
            .expect("a hash"),
            hash
        );
        // The name in front, and the file name after.
        assert_eq!(
            normalise(&format!("sha256:{hash} *fox.txt"), Algorithm::Sha256).expect("a hash"),
            hash
        );
        assert_eq!(
            normalise(&format!("algo:md5:{hash}"), Algorithm::Sha256).expect("a hash"),
            hash
        );
        assert_eq!(
            normalise(&format!("SHA-256 (fox.txt) = {hash}"), Algorithm::Sha256).expect("a hash"),
            hash
        );
    }

    #[test]
    fn a_hash_of_another_length_is_refused() {
        let error = normalise("9e107d9d372bb6826bd81d3542a419d6", Algorithm::Sha256)
            .expect_err("the length is wrong");
        assert!(matches!(
            error,
            Error::Length {
                expected: 64,
                found: 32
            }
        ));
        assert!(normalise("not a hash", Algorithm::Sha256).is_err());
        assert!(normalise("", Algorithm::Md5).is_err());
    }

    #[test]
    fn hex_bytes_are_written_in_lower_case() {
        assert_eq!(hex(&[0x00, 0x0f, 0xa5, 0xff]), "000fa5ff");
        assert_eq!(hex(&[]), "");
    }
}
