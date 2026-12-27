//! Read-only access to project files for the file browser. Every path is resolved first and
//! must stay inside the project folder, so links cannot lead outside.

use crate::remote::{Remote, quote};
use serde::Serialize;
use std::fs::{self, File};
use std::io::{self, ErrorKind, Read};
use std::path::{Path, PathBuf};

const MAX_ENTRIES: usize = 2_000;
const MAX_BYTES: u64 = 512 * 1024;

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    name: String,
    path: String,
    is_folder: bool,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextFile {
    text: String,
    truncated: bool,
}

pub fn list(root: &str, path: &str) -> io::Result<Vec<Entry>> {
    let folder = inside(root, path)?;
    let mut entries: Vec<Entry> = fs::read_dir(folder)?
        .flatten()
        .filter(|entry| entry.file_name() != ".git")
        .take(MAX_ENTRIES)
        .map(|entry| Entry {
            name: entry.file_name().to_string_lossy().into_owned(),
            path: Path::new(path).join(entry.file_name()).to_string_lossy().into_owned(),
            is_folder: entry.path().is_dir(),
        })
        .collect();
    entries.sort_by_cached_key(|entry| (!entry.is_folder, entry.name.to_lowercase()));
    Ok(entries)
}

pub fn read(root: &str, path: &str) -> io::Result<TextFile> {
    let file = File::open(inside(root, path)?)?;
    let size = file.metadata()?.len();
    let mut bytes = Vec::new();
    file.take(MAX_BYTES).read_to_end(&mut bytes)?;
    if bytes.contains(&0) {
        return Err(io::Error::new(ErrorKind::InvalidData, "This file cannot be shown as text"));
    }
    Ok(TextFile { text: String::from_utf8_lossy(&bytes).into_owned(), truncated: size > MAX_BYTES })
}

pub async fn list_remote(remote: &Remote, path: &str) -> Result<Vec<Entry>, String> {
    let output = remote.output(&format!("ls -1ALp -- {}", quote(remote_path(path)))).await?;
    let mut entries: Vec<Entry> = output
        .lines()
        .filter(|line| !matches!(*line, "" | ".git/"))
        .take(MAX_ENTRIES)
        .map(|line| {
            let name = line.trim_end_matches('/');
            Entry {
                name: name.into(),
                path: format!("{}/{name}", path.trim_end_matches('/')),
                is_folder: line.ends_with('/'),
            }
        })
        .collect();
    entries.sort_by_cached_key(|entry| (!entry.is_folder, entry.name.to_lowercase()));
    Ok(entries)
}

pub async fn read_remote(remote: &Remote, path: &str) -> Result<TextFile, String> {
    let text = remote.output(&format!("head -c {} -- {}", MAX_BYTES + 1, quote(remote_path(path)))).await?;
    if text.contains('\0') {
        return Err("This file cannot be shown as text".into());
    }
    let truncated = text.len() as u64 > MAX_BYTES;
    Ok(TextFile { text: crate::diff::clip(&text, MAX_BYTES as usize), truncated })
}

fn remote_path(address: &str) -> &str {
    let rest = address.strip_prefix("ssh://").unwrap_or(address);
    rest.find('/').map_or("/", |index| &rest[index..])
}

fn inside(root: &str, path: &str) -> io::Result<PathBuf> {
    let resolved = fs::canonicalize(path)?;
    if resolved.starts_with(fs::canonicalize(root)?) {
        Ok(resolved)
    } else {
        Err(io::Error::new(ErrorKind::PermissionDenied, "This path is outside the project folder"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_folders_first_and_hides_git() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join(".git")).unwrap();
        fs::create_dir(dir.path().join("src")).unwrap();
        fs::write(dir.path().join("a.txt"), "hi").unwrap();
        let root = dir.path().to_str().unwrap();
        let names: Vec<String> = list(root, root).unwrap().into_iter().map(|entry| entry.name).collect();
        assert_eq!(names, ["src", "a.txt"]);
    }

    #[test]
    fn refuses_paths_outside_the_project() {
        let dir = tempfile::tempdir().unwrap();
        let project = dir.path().join("project");
        fs::create_dir(&project).unwrap();
        fs::write(dir.path().join("secret.txt"), "x").unwrap();
        let outside = project.join("..").join("secret.txt");
        let error = read(project.to_str().unwrap(), outside.to_str().unwrap()).unwrap_err();
        assert_eq!(error.kind(), ErrorKind::PermissionDenied);
    }

    #[test]
    fn rejects_binary_files_and_limits_size() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_str().unwrap();
        let binary = dir.path().join("a.bin");
        fs::write(&binary, [1, 0, 2]).unwrap();
        assert!(read(root, binary.to_str().unwrap()).is_err());
        let large = dir.path().join("large.txt");
        fs::write(&large, "a".repeat(MAX_BYTES as usize + 1)).unwrap();
        let file = read(root, large.to_str().unwrap()).unwrap();
        assert!(file.truncated && file.text.len() == MAX_BYTES as usize);
    }
}
