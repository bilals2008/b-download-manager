//! The hashes a file can be checked with.
//!
//! SHA-256 is what a publisher gives today, SHA-512 is the strongest of the
//! set, and MD5 is kept for the pages that still publish only it: it catches a
//! broken transfer, not a file that was tampered with.

/// The algorithms a hash can be given in.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Algorithm {
    /// The checksum archives carry; it catches a broken transfer, not a
    /// broken file.
    Crc32,
    /// Broken for anything but accidents, but publishers still give it.
    Md5,
    /// Broken for anything but accidents, but publishers still give it.
    Sha1,
    /// What a publisher gives today.
    Sha256,
    /// The strongest of the five.
    Sha512,
}

impl Algorithm {
    /// Read the algorithm out of a name, with or without a `algo:` prefix.
    pub fn parse(name: &str) -> Option<Algorithm> {
        let cleaned = name
            .trim()
            .trim_start_matches("algo:")
            .trim_start_matches("ALGO:")
            .to_ascii_lowercase();
        match cleaned.as_str() {
            "crc32" | "crc-32" => Some(Algorithm::Crc32),
            "md5" => Some(Algorithm::Md5),
            "sha1" | "sha-1" => Some(Algorithm::Sha1),
            "sha256" | "sha-256" => Some(Algorithm::Sha256),
            "sha512" | "sha-512" => Some(Algorithm::Sha512),
            _ => None,
        }
    }

    /// The name the algorithm is written with in the places a hash is shown.
    pub fn name(self) -> &'static str {
        match self {
            Algorithm::Crc32 => "CRC32",
            Algorithm::Md5 => "MD5",
            Algorithm::Sha1 => "SHA-1",
            Algorithm::Sha256 => "SHA-256",
            Algorithm::Sha512 => "SHA-512",
        }
    }

    /// The length of the hash in bytes.
    pub fn length(self) -> usize {
        match self {
            Algorithm::Crc32 => 4,
            Algorithm::Md5 => 16,
            Algorithm::Sha1 => 20,
            Algorithm::Sha256 => 32,
            Algorithm::Sha512 => 64,
        }
    }

    /// The number of hex digits the hash is written with.
    pub fn digits(self) -> usize {
        self.length() * 2
    }

    /// Every algorithm this build can calculate, strongest first.
    pub fn all() -> [Algorithm; 5] {
        [
            Algorithm::Sha512,
            Algorithm::Sha256,
            Algorithm::Sha1,
            Algorithm::Md5,
            Algorithm::Crc32,
        ]
    }
}

/// Read the algorithm out of the length of a hash, when the publisher gave
/// only the hash.
pub fn algorithm_for_length(length: usize) -> Option<Algorithm> {
    match length {
        4 => Some(Algorithm::Crc32),
        16 => Some(Algorithm::Md5),
        20 => Some(Algorithm::Sha1),
        32 => Some(Algorithm::Sha256),
        64 => Some(Algorithm::Sha512),
        _ => None,
    }
}

/// Whether a hash is one this engine can check: hex digits, and as many of
/// them as one of the algorithms has.
///
/// The digits are counted as characters and halved before the length is read:
/// a hash is two hex digits a byte, so an MD5 (32 digits) is 16 bytes and not a
/// truncated SHA-256. Remembering that is what keeps SHA-1 and SHA-512 hashes
/// from being refused.
pub fn is_hash(text: &str) -> bool {
    let mut digits = 0usize;
    for c in text.chars() {
        if c.is_ascii_hexdigit() {
            digits += 1;
        } else if !c.is_whitespace() && c != ':' && c != '-' {
            return false;
        }
    }
    digits.is_multiple_of(2) && algorithm_for_length(digits / 2).is_some()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_algorithm_is_read_out_of_its_name() {
        assert_eq!(Algorithm::parse("SHA-256"), Some(Algorithm::Sha256));
        assert_eq!(Algorithm::parse("algo:md5"), Some(Algorithm::Md5));
        assert_eq!(Algorithm::parse("sha3"), None);
    }

    #[test]
    fn a_hash_is_told_from_its_length() {
        assert!(is_hash("d41d8cd98f00b204e9800998ecf8427e"), "an MD5 hash");
        assert!(
            is_hash("d7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592"),
            "a SHA-256 hash"
        );
        assert!(
            is_hash("2fd4e1c67a2d28fced849ee1bb76e7391b93eb12"),
            "a SHA-1 hash is 40 digits, which is 20 bytes"
        );
        assert!(
            is_hash(&"a".repeat(128)),
            "a SHA-512 hash is 128 digits, which is 64 bytes"
        );
        assert!(is_hash("414fa339"), "a CRC32 hash");
        assert!(!is_hash("not a hash"));
        assert!(
            !is_hash(&"a".repeat(33)),
            "an odd number of digits is no hash"
        );
    }

    #[test]
    fn every_algorithm_can_be_named_and_measured() {
        for algorithm in Algorithm::all() {
            assert_eq!(Algorithm::parse(algorithm.name()), Some(algorithm));
            assert_eq!(algorithm.digits(), algorithm.length() * 2);
            assert_eq!(
                algorithm_for_length(algorithm.length()),
                Some(algorithm)
            );
        }
    }
}
