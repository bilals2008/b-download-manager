//! The checksum tests: the published test vectors, a file bigger than one
//! chunk, a stopped read, and a file that changes under the read.

use super::*;
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;

const FOX: &[u8] = b"The quick brown fox jumps over the lazy dog";
const FOX_SHA256: &str = "d7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592";
const EMPTY_SHA256: &str = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const EMPTY_MD5: &str = "d41d8cd98f00b204e9800998ecf8427e";

/// A file of the given contents, in the system's temporary directory.
fn a_file_with(contents: &[u8]) -> PathBuf {
    static COUNT: AtomicUsize = AtomicUsize::new(0);
    let path = std::env::temp_dir().join(format!(
        "idm-checksum-{}-{}",
        std::process::id(),
        COUNT.fetch_add(1, Ordering::Relaxed)
    ));
    std::fs::write(&path, contents).expect("the file is written");
    path
}

/// A file the test can append to while the read runs.
fn a_mutable_file(contents: &[u8]) -> PathBuf {
    a_file_with(contents)
}

#[test]
fn a_file_hashes_to_what_is_known() {
    let path = a_file_with(FOX);
    let file = &path;
    assert_eq!(
        hash_file(file, Algorithm::Sha256).expect("the file is read"),
        FOX_SHA256
    );
    assert_eq!(
        hash_file(file, Algorithm::Md5).expect("the file is read"),
        "9e107d9d372bb6826bd81d3542a419d6"
    );
    assert_eq!(
        hash_file(file, Algorithm::Sha1).expect("the file is read"),
        "2fd4e1c67a2d28fced849ee1bb76e7391b93eb12"
    );
    assert_eq!(
        hash_file(file, Algorithm::Sha512).expect("the file is read"),
        "07e547d9586f6a73f73fbac0435ed76951218fb7d0c8d788a309d785436bbb642e93a252a954f2\
         3912547d1e8a3b5ed6e1bfd7097821233fa0538f3db854fee6"
    );
    assert_eq!(
        hash_file(file, Algorithm::Crc32).expect("the file is read"),
        "414fa339"
    );
    let _ = std::fs::remove_file(file);
}

#[test]
fn an_empty_file_hashes_to_what_is_known() {
    let path = a_file_with(b"");
    assert_eq!(
        hash_file(&path, Algorithm::Sha256).expect("the file is read"),
        EMPTY_SHA256
    );
    assert_eq!(
        hash_file(&path, Algorithm::Md5).expect("the file is read"),
        EMPTY_MD5
    );
    let _ = std::fs::remove_file(path);
}

#[test]
fn a_file_bigger_than_one_chunk_hashes_the_same_as_the_whole_of_it() {
    // 5 MiB, more than one read, and not a round number of reads.
    let block: Vec<u8> = (0..=255u8).cycle().take(4093).collect();
    let repeats = (5 * 1024 * 1024) / block.len();
    let mut contents = Vec::with_capacity(repeats * block.len());
    for _ in 0..repeats {
        contents.extend_from_slice(&block);
    }
    let path = a_file_with(&contents);

    // The reader's own one-shot hash of the same bytes, so the answer is
    // checked against something other than the loop under test.
    let expected = {
        use sha2::Digest;
        let mut hasher = sha2::Sha256::new();
        hasher.update(&contents);
        hasher
            .finalize()
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect::<String>()
    };

    let seen = Mutex::new(Vec::new());
    let hash = hash_file_reported(
        &path,
        Algorithm::Sha256,
        &|| false,
        &mut |progress| seen.lock().expect("progress lock").push(progress),
    )
    .expect("the file is read");

    assert_eq!(hash, expected);
    let seen = seen.into_inner().expect("progress lock");
    assert!(seen.len() > 2, "the read reports as it goes");
    let last = *seen.last().expect("a last report");
    assert_eq!(last.bytes, contents.len() as u64);
    assert_eq!(last.total, contents.len() as u64);
    let _ = std::fs::remove_file(path);
}

#[test]
fn a_read_can_be_stopped() {
    let path = a_file_with(&vec![7u8; 1024 * 1024]);
    let error = hash_file_reported(&path, Algorithm::Sha256, &|| true, &mut |_| {})
        .expect_err("the read was stopped");
    assert!(matches!(error, Error::Cancelled), "{error}");
    let _ = std::fs::remove_file(path);
}

#[test]
fn a_file_that_grows_mid_read_is_refused() {
    let path = a_mutable_file(&vec![1u8; 512 * 1024]);
    let target = path.clone();
    let once = Mutex::new(false);
    let error = hash_file_reported(
        &path,
        Algorithm::Sha256,
        &|| false,
        &mut |progress| {
            if progress.bytes > 0 {
                let mut guard = once.lock().expect("guard");
                if !*guard {
                    *guard = true;
                    let mut file = std::fs::OpenOptions::new()
                        .append(true)
                        .open(&target)
                        .expect("the file opens");
                    file.write_all(b"more").expect("the file is written");
                }
            }
        },
    )
    .expect_err("the file changed");
    assert!(matches!(error, Error::Changed), "{error}");
    let _ = std::fs::remove_file(path);
}

#[test]
fn a_file_is_verified_against_the_hash_it_was_given() {
    let path = a_file_with(FOX);
    let file = &path;
    let outcome = verify_file(file, Algorithm::Sha256, FOX_SHA256).expect("the file is checked");
    assert_eq!(outcome, Outcome::Matches);
    let outcome =
        verify_file(file, Algorithm::Sha256, &"0".repeat(64)).expect("the file is checked");
    assert_eq!(
        outcome,
        Outcome::Differs {
            expected: "0".repeat(64),
            actual: FOX_SHA256.to_owned(),
        }
    );
    let _ = std::fs::remove_file(file);
}

#[test]
fn a_file_that_is_not_there_is_an_error() {
    let error = hash_file(Path::new("there-is-no-such-file"), Algorithm::Md5)
        .expect_err("the file is not there");
    assert!(matches!(error, Error::Io(_)));
}

#[test]
fn a_folder_is_not_a_file() {
    let error = hash_file(&std::env::temp_dir(), Algorithm::Md5)
        .expect_err("a folder is not a file");
    assert!(matches!(error, Error::NotAFile), "{error}");
}

#[test]
fn an_error_says_what_went_wrong() {
    let error = Error::Length {
        expected: 64,
        found: 32,
    };
    assert!(error.to_string().contains("64"));
    assert!(Error::Cancelled.to_string().contains("stopped"));
    assert!(Error::Changed.to_string().contains("changed"));
}
