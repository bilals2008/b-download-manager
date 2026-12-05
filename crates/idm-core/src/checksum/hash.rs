//! Reading a file through a hasher, in pieces.
//!
//! A file of any size is read a chunk at a time, so nothing bigger than the
//! chunk is ever in memory. The read can be stopped between two chunks, and
//! every chunk is reported so a window can draw a bar that moves.

use std::io::{BufReader, Read};
use std::path::Path;

use sha2::Digest;

use super::input::hex;
use super::{Algorithm, Error};

/// The size of one read. A megabyte of a 4 GB file is 4096 callbacks; at this
/// size a progress bar still moves smoothly and the callback stays cheap.
const CHUNK: usize = 256 * 1024;

/// How far a read has got.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Progress {
    /// Bytes hashed so far.
    pub bytes: u64,
    /// The size of the file, as it was when the read started.
    pub total: u64,
}

/// What a read asks between two chunks: whether to stop.
pub type Cancelled<'a> = &'a dyn Fn() -> bool;

/// What a read reports after every chunk.
pub type Reporter<'a> = &'a mut dyn FnMut(Progress);

/// One of the five hashes, behind one interface so the reading loop is written
/// once.
enum Hasher {
    Crc32(crc32fast::Hasher),
    Md5(md5::Md5),
    Sha1(sha1::Sha1),
    Sha256(sha2::Sha256),
    Sha512(sha2::Sha512),
}

impl Hasher {
    fn new(algorithm: Algorithm) -> Self {
        match algorithm {
            Algorithm::Crc32 => Hasher::Crc32(crc32fast::Hasher::new()),
            Algorithm::Md5 => Hasher::Md5(md5::Md5::new()),
            Algorithm::Sha1 => Hasher::Sha1(sha1::Sha1::new()),
            Algorithm::Sha256 => Hasher::Sha256(sha2::Sha256::new()),
            Algorithm::Sha512 => Hasher::Sha512(sha2::Sha512::new()),
        }
    }

    fn update(&mut self, bytes: &[u8]) {
        match self {
            Hasher::Crc32(hasher) => hasher.update(bytes),
            Hasher::Md5(hasher) => hasher.update(bytes),
            Hasher::Sha1(hasher) => hasher.update(bytes),
            Hasher::Sha256(hasher) => hasher.update(bytes),
            Hasher::Sha512(hasher) => hasher.update(bytes),
        }
    }

    fn finish(self) -> String {
        match self {
            Hasher::Crc32(hasher) => hex(&hasher.finalize().to_be_bytes()),
            Hasher::Md5(hasher) => hex(&hasher.finalize()),
            Hasher::Sha1(hasher) => hex(&hasher.finalize()),
            Hasher::Sha256(hasher) => hex(&hasher.finalize()),
            Hasher::Sha512(hasher) => hex(&hasher.finalize()),
        }
    }
}

/// The hash of a file, as hex.
pub fn hash_file(path: &Path, algorithm: Algorithm) -> Result<String, Error> {
    hash_file_reported(path, algorithm, &|| false, &mut |_| {})
}

/// The hash of a file, read in pieces, reporting how far it has got and
/// stopping when it is asked to.
///
/// The file is measured before and after the read. A file that was replaced,
/// appended to or cut short while it was being read did not produce one hash
/// of one file, so the read fails with [`Error::Changed`] rather than giving
/// an answer that describes neither version. A file of zero bytes is a
/// legitimate file, and its hash is the answer.
pub fn hash_file_reported(
    path: &Path,
    algorithm: Algorithm,
    cancelled: Cancelled,
    report: Reporter,
) -> Result<String, Error> {
    // A folder is refused before it is opened: on Windows a folder cannot be
    // opened at all, and the error would say "path not found" rather than
    // "that is a folder".
    if std::fs::metadata(path)?.is_dir() {
        return Err(Error::NotAFile);
    }
    let file = std::fs::File::open(path)?;
    let before = file.metadata()?;
    let total = before.len();
    let modified = before.modified().ok();
    let mut reader = BufReader::with_capacity(CHUNK, file);
    let mut hasher = Hasher::new(algorithm);
    let mut buffer = vec![0u8; CHUNK];
    let mut bytes = 0u64;
    report(Progress { bytes, total });

    loop {
        if cancelled() {
            return Err(Error::Cancelled);
        }
        let read = reader.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
        bytes += read as u64;
        report(Progress { bytes, total });
    }

    let after = std::fs::metadata(path)?;
    if after.len() != total || bytes != total {
        return Err(Error::Changed);
    }
    if let (Some(before), Some(after)) = (modified, after.modified().ok()) {
        if before != after {
            return Err(Error::Changed);
        }
    }
    Ok(hasher.finish())
}
