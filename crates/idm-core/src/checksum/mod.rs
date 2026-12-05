//! Checksum verification of a file.
//!
//! The reader pastes a hash the publisher gave, or asks for the hash of a file
//! without one, and the file is read once. The algorithms are SHA-256, SHA-512,
//! MD5, SHA-1 and CRC32; SHA-256 and SHA-512 are the ones to trust, and MD5
//! and SHA-1 are here because pages still publish them — they catch a broken
//! transfer, not a file that was tampered with.
//!
//! The file is read in pieces (see [`hash`]), so a file of any size is checked
//! without sitting in memory whole, the read reports its progress, and it can
//! be stopped between two pieces.

mod algorithm;
mod hash;
mod input;

#[cfg(test)]
mod tests;

use std::fmt;
use std::path::Path;

pub use algorithm::{algorithm_for_length, is_hash, Algorithm};
pub use hash::{hash_file, hash_file_reported, Cancelled, Progress, Reporter};
pub use input::normalise;

/// Why a hash could not be read or used.
#[derive(Debug)]
pub enum Error {
    /// The file could not be read.
    Io(std::io::Error),
    /// The text holds no hash of the length the algorithm has.
    Length {
        /// The number of hex digits the algorithm's hash has.
        expected: usize,
        /// The number of hex digits the text had.
        found: usize,
    },
    /// The read was stopped before it reached the end of the file.
    Cancelled,
    /// The file changed while it was being read, so no single hash describes
    /// what was on disk.
    Changed,
    /// The path is a folder, not a file.
    NotAFile,
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Io(error) => write!(f, "the file could not be read: {error}"),
            Error::Length { expected, found } => {
                write!(f, "expected {expected} hex digits, found {found}")
            }
            Error::Cancelled => write!(f, "the check was stopped"),
            Error::Changed => write!(f, "the file changed while it was being read"),
            Error::NotAFile => write!(f, "that path is a folder, not a file"),
        }
    }
}

impl std::error::Error for Error {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Error::Io(error) => Some(error),
            _ => None,
        }
    }
}

impl From<std::io::Error> for Error {
    fn from(error: std::io::Error) -> Error {
        Error::Io(error)
    }
}

/// What a check found.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Outcome {
    /// The file's hash is the one that was expected.
    Matches,
    /// The file's hash is another one; both are given, so the reader can see
    /// which is which.
    Differs {
        /// The hash that was expected, as it was written down.
        expected: String,
        /// The hash the file has.
        actual: String,
    },
}

/// Whether the file's hash is the one that was expected.
pub fn verify_file(path: &Path, algorithm: Algorithm, expected: &str) -> Result<Outcome, Error> {
    let expected = normalise(expected, algorithm)?;
    let actual = hash_file(path, algorithm)?;
    Ok(if actual == expected {
        Outcome::Matches
    } else {
        Outcome::Differs { expected, actual }
    })
}
