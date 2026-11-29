//! The job that can be handed to another client.

use super::*;
use crate::bencode::{bencode_encode, BencodeValue};
use crate::util::sha1_bytes;

/// A torrent of one four-byte file, with one tracker.
fn a_torrent() -> Vec<u8> {
    let content = b"abcd";
    let info = BencodeValue::Dict(vec![
        ("length".into(), BencodeValue::Integer(4)),
        ("name".into(), BencodeValue::Bytes(b"Example.bin".to_vec())),
        ("piece length".into(), BencodeValue::Integer(4)),
        (
            "pieces".into(),
            BencodeValue::Bytes(sha1_bytes(content).to_vec()),
        ),
    ]);
    bencode_encode(&BencodeValue::Dict(vec![
        (
            "announce".into(),
            BencodeValue::Bytes(b"udp://tracker.example:6969".to_vec()),
        ),
        ("info".into(), info),
    ]))
}

#[tokio::test]
async fn a_jobs_torrent_is_written_back_whole() {
    let folder = std::env::temp_dir().join("idm-torrent-export-7c2e");
    let _ = std::fs::remove_dir_all(&folder);
    let client = TorrentClient::new();
    let mut request = JobRequest::torrent(&a_torrent(), folder.clone());
    // Nothing is fetched: the point of the test is the file the job came
    // from, and a running job would ask its tracker for peers.
    request.start_paused = true;
    let id = client.add_job(request).await.expect("a job");

    let bytes = client.torrent_bytes(&id).expect("the torrent");
    let path = folder.join("again.torrent");
    std::fs::write(&path, &bytes).expect("the file");
    let again =
        parse_torrent(&std::fs::read(&path).expect("the written file")).expect("a torrent again");

    assert_eq!(again.info_hash, id, "the file keeps the job's info hash");
    assert_eq!(again.name, "Example.bin");
    assert_eq!(again.total_length, 4);
    assert_eq!(again.pieces.len(), 1);
    assert_eq!(again.trackers, vec!["udp://tracker.example:6969"]);

    client.remove(&id, false).await.expect("the removal");
    let _ = std::fs::remove_dir_all(&folder);
}

#[tokio::test]
async fn a_magnet_with_no_file_list_has_no_torrent_yet() {
    let folder = std::env::temp_dir().join("idm-torrent-export-empty-7c2e");
    let _ = std::fs::remove_dir_all(&folder);
    let client = TorrentClient::new();
    let mut request = JobRequest::magnet(
        "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=Waiting",
        folder.clone(),
    );
    request.start_paused = true;
    let id = client.add_job(request).await.expect("a job");

    let refused = client.torrent_bytes(&id);
    assert!(
        refused.is_err(),
        "a magnet with no metadata cannot be exported"
    );

    client.remove(&id, false).await.expect("the removal");
    let _ = std::fs::remove_dir_all(&folder);
}
