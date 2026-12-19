//! A release serves the validated public files directly from memory.
use crate::protocol::capabilities::RELEASE_VERSION;
use axum::{
    body::Bytes,
    http::{HeaderMap, StatusCode, Uri, header},
    response::{IntoResponse, Response},
};
use flate2::read::GzDecoder;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs::File,
    io::{self, Read},
    path::Path,
};

#[derive(Deserialize)]
struct Manifest {
    format: u32,
    version: String,
    files: HashMap<String, String>,
}

pub(super) struct Resources(HashMap<String, (Bytes, String)>);

// Only page routes may fall back to the app shell. A missing module must be a 404.
pub(super) fn is_page(path: &str) -> bool {
    path != "assets" && !path.starts_with("assets/") && Path::new(path).extension().is_none()
}

fn invalid() -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, "Invalid frontend resource pack")
}

impl Resources {
    pub(super) fn open(path: &Path) -> io::Result<Self> {
        Self::read(File::open(path)?)
    }

    fn read(input: impl Read) -> io::Result<Self> {
        // Read through the gzip checksum and bound the entire tar, including metadata.
        const LIMIT: u64 = 64 * 1024 * 1024;
        let mut raw = Vec::new();
        GzDecoder::new(input)
            .take(LIMIT + 1)
            .read_to_end(&mut raw)?;
        if raw.len() as u64 > LIMIT {
            return Err(invalid());
        }
        let mut archive = tar::Archive::new(raw.as_slice());
        let mut manifest = None;
        let mut files = HashMap::new();
        for item in archive.entries()? {
            let mut entry = item?;
            if entry.header().entry_type().is_dir() {
                continue;
            }
            if !entry.header().entry_type().is_file() || entry.size() > LIMIT {
                return Err(invalid());
            }
            let name = String::from_utf8(entry.path_bytes().into_owned()).map_err(|_| invalid())?;
            if name == "manifest.json" && manifest.is_none() {
                manifest = Some(serde_json::from_reader::<_, Manifest>(entry)?);
                continue;
            }
            let path = name.strip_prefix("dist/").ok_or_else(invalid)?;
            if path.contains('\\') || path.split('/').any(|s| matches!(s, "" | "." | "..")) {
                return Err(invalid());
            }
            let mut bytes = Vec::new();
            entry.read_to_end(&mut bytes)?;
            let hash = format!("{:x}", Sha256::digest(&bytes));
            if files
                .insert(path.to_owned(), (Bytes::from(bytes), hash))
                .is_some()
            {
                return Err(invalid());
            }
        }
        let manifest = manifest.ok_or_else(invalid)?;
        if manifest.version != RELEASE_VERSION {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                format!(
                    "Frontend version {} does not match server {RELEASE_VERSION}",
                    manifest.version
                ),
            ));
        }
        if manifest.format != 1
            || manifest.files.len() != files.len()
            || !files.contains_key("index.html")
            || !files.contains_key("licenses/index.json")
            || files
                .iter()
                .any(|(name, (_, hash))| manifest.files.get(&format!("dist/{name}")) != Some(hash))
        {
            return Err(invalid());
        }
        Ok(Self(files))
    }

    pub(super) fn serve(&self, uri: Uri, headers: HeaderMap) -> Response {
        let Ok(decoded) = percent_encoding::percent_decode_str(uri.path()).decode_utf8() else {
            return StatusCode::BAD_REQUEST.into_response();
        };
        let mut path = decoded.trim_start_matches('/');
        if !self.0.contains_key(path) && is_page(path) {
            path = "index.html";
        }
        let Some((bytes, hash)) = self.0.get(path) else {
            return StatusCode::NOT_FOUND.into_response();
        };
        let etag = format!("\"{hash}\"");
        if headers
            .get(header::IF_NONE_MATCH)
            .is_some_and(|value| value == etag.as_str())
        {
            return (StatusCode::NOT_MODIFIED, [(header::ETAG, etag)]).into_response();
        }
        let mime = mime_guess::from_path(path).first_or_octet_stream();
        let headers_out = [
            (header::CONTENT_TYPE, mime.as_ref()),
            (header::ETAG, &etag),
            (header::ACCEPT_RANGES, "bytes"),
        ];
        if let Some(range) = headers.get(header::RANGE) {
            let len = bytes.len() as u64;
            let ranges = range
                .to_str()
                .ok()
                .filter(|_| len > 0)
                .and_then(|value| http_range_header::parse_range_header(value).ok())
                .and_then(|parsed| parsed.validate(len).ok());
            let Some([range]) = ranges.as_deref() else {
                return (
                    StatusCode::RANGE_NOT_SATISFIABLE,
                    [(header::CONTENT_RANGE, format!("bytes */{len}"))],
                )
                    .into_response();
            };
            let (start, end) = (*range.start() as usize, *range.end() as usize);
            return (
                StatusCode::PARTIAL_CONTENT,
                headers_out,
                [(header::CONTENT_RANGE, format!("bytes {start}-{end}/{len}"))],
                bytes.slice(start..=end),
            )
                .into_response();
        }
        (headers_out, bytes.clone()).into_response()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::{Compression, write::GzEncoder};

    fn pack(version: &str, content: &[u8]) -> Vec<u8> {
        let files = [
            ("dist/index.html", b"home".as_slice()),
            ("dist/licenses/index.json", b"{}".as_slice()),
        ];
        let hashes: HashMap<_, _> = files
            .iter()
            .map(|(path, data)| (*path, format!("{:x}", Sha256::digest(data))))
            .collect();
        let manifest =
            serde_json::json!({"format": 1, "version": version, "files": hashes}).to_string();
        let mut archive = tar::Builder::new(GzEncoder::new(Vec::new(), Compression::fast()));
        for (name, bytes) in [
            ("manifest.json", manifest.as_bytes()),
            (files[0].0, content),
            files[1],
        ] {
            let mut header = tar::Header::new_gnu();
            header.set_size(bytes.len() as u64);
            header.set_cksum();
            archive.append_data(&mut header, name, bytes).unwrap();
        }
        archive.into_inner().unwrap().finish().unwrap()
    }

    #[test]
    fn only_loads_complete_matching_resources() {
        let valid = pack(RELEASE_VERSION, b"home");
        assert!(Resources::read(valid.as_slice()).is_ok());
        assert!(Resources::read(&valid[..valid.len() - 1]).is_err());
        assert!(Resources::read(pack(RELEASE_VERSION, b"changed").as_slice()).is_err());
        assert!(Resources::read(pack("other-version", b"home").as_slice()).is_err());
    }
}
