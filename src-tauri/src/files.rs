//! Access to project files for the file browser and the editor. Every path is resolved first
//! and must stay inside the project folder, so links cannot lead outside. A file is only
//! saved if nobody changed it since it was read, for example an agent.

use crate::remote::{Remote, quote};
use serde::Serialize;
use std::fs::{self, File};
use std::hash::{DefaultHasher, Hash, Hasher};
use std::io::{self, ErrorKind, Read};
use std::path::{Path, PathBuf};
use std::time::Duration;

const MAX_ENTRIES: usize = 2_000;
const MAX_BYTES: u64 = 2 * 1024 * 1024;
const OUTSIDE: &str = "This path is outside the project folder";
const EXISTS: &str = "Something with this name already exists";
pub const CHANGED: &str = "changed-on-disk";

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
    writable: bool,
    stamp: String,
}

fn stamp(text: &str) -> String {
    let mut hasher = DefaultHasher::new();
    text.hash(&mut hasher);
    format!("{:x}", hasher.finish())
}

fn text_file(text: String, truncated: bool, is_exact: bool) -> TextFile {
    TextFile { stamp: stamp(&text), writable: is_exact && !truncated, text, truncated }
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
    let truncated = size > MAX_BYTES;
    Ok(match String::from_utf8(bytes) {
        Ok(text) => text_file(text, truncated, true),
        Err(error) => text_file(String::from_utf8_lossy(error.as_bytes()).into_owned(), truncated, false),
    })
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
    if truncated {
        return Ok(text_file(crate::diff::clip(&text, MAX_BYTES as usize), true, false));
    }
    let is_exact = !text.contains(char::REPLACEMENT_CHARACTER);
    Ok(text_file(text, false, is_exact))
}

fn check(current: Result<TextFile, String>, expected: &str) -> Result<(), String> {
    match current {
        Ok(file) if file.stamp == expected => Ok(()),
        _ => Err(CHANGED.into()),
    }
}

pub fn write(root: &str, path: &str, text: &str, expected: Option<&str>) -> Result<String, String> {
    let file = if Path::new(path).exists() { inside(root, path) } else { place(root, path) }.map_err(describe)?;
    if let Some(expected) = expected {
        check(read(root, path).map_err(describe), expected)?;
    }
    fs::write(file, text).map_err(describe)?;
    Ok(stamp(text))
}

pub fn create(root: &str, path: &str, is_folder: bool) -> Result<(), String> {
    let target = place(root, path).map_err(describe)?;
    if fs::symlink_metadata(&target).is_ok() {
        return Err(EXISTS.into());
    }
    if is_folder { fs::create_dir(target) } else { File::create_new(target).map(drop) }.map_err(describe)
}

pub fn rename(root: &str, from: &str, to: &str) -> Result<(), String> {
    let (source, target) = (place(root, from).map_err(describe)?, place(root, to).map_err(describe)?);
    let is_same = fs::canonicalize(&source).ok().is_some_and(|path| fs::canonicalize(&target).ok() == Some(path));
    if !is_same && fs::symlink_metadata(&target).is_ok() {
        return Err(EXISTS.into());
    }
    fs::rename(source, target).map_err(describe)
}

pub fn delete(root: &str, path: &str) -> Result<(), String> {
    let target = place(root, path).map_err(describe)?;
    trash::delete(target).map_err(|error| format!("It could not be moved to the trash: {error}"))
}

pub fn times(root: &str, paths: &[String]) -> Vec<String> {
    let time = |path: &String| {
        let details = inside(root, path).and_then(fs::metadata).ok()?;
        let changed = details.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?;
        Some(format!("{}-{}", changed.as_nanos(), details.len()))
    };
    paths.iter().map(|path| time(path).unwrap_or_default()).collect()
}

pub async fn write_remote(remote: &Remote, path: &str, text: &str, expected: Option<&str>) -> Result<String, String> {
    let file = remote_place(remote, path)?;
    if let Some(expected) = expected {
        check(read_remote(remote, path).await, expected)?;
    }
    let (file, part) = (quote(&file), quote(&format!("{file}.vreno-part")));
    let script = format!(
        "cat > {part} && [ \"$(wc -c < {part})\" -eq {} ] && cat {part} > {file} && rm -f -- {part}",
        text.len()
    );
    let finished = remote.run(&script, Some(text.as_bytes()), Duration::from_secs(60)).await?;
    if finished.code != Some(0) {
        return Err(format!("The file could not be saved: {}", finished.stderr));
    }
    Ok(stamp(text))
}

pub async fn create_remote(remote: &Remote, path: &str, is_folder: bool) -> Result<(), String> {
    let path = quote(&remote_place(remote, path)?);
    let command = if is_folder { "mkdir --" } else { ": >" };
    remote.output(&format!("if [ -e {path} ]; then echo '{EXISTS}' >&2; exit 1; fi; {command} {path}")).await.map(drop)
}

pub async fn rename_remote(remote: &Remote, from: &str, to: &str) -> Result<(), String> {
    let (from, to) = (quote(&remote_place(remote, from)?), quote(&remote_place(remote, to)?));
    remote.output(&format!("if [ -e {to} ]; then echo '{EXISTS}' >&2; exit 1; fi; mv -- {from} {to}")).await.map(drop)
}

pub async fn delete_remote(remote: &Remote, path: &str) -> Result<(), String> {
    let path = quote(&remote_place(remote, path)?);
    remote.output(&format!("rm -rf -- {path}")).await.map(drop)
}

fn remote_place(remote: &Remote, address: &str) -> Result<String, String> {
    let path = remote_path(address);
    let root = remote.path.trim_end_matches('/');
    let rest = path.strip_prefix(root).and_then(|rest| rest.strip_prefix('/')).unwrap_or_default();
    let is_plain = |part: &str| !matches!(part, "" | "." | "..");
    if rest.split('/').all(is_plain) { Ok(path.into()) } else { Err(OUTSIDE.into()) }
}

fn describe(error: io::Error) -> String {
    error.to_string()
}

fn remote_path(address: &str) -> &str {
    let rest = address.strip_prefix("ssh://").unwrap_or(address);
    rest.find('/').map_or("/", |index| &rest[index..])
}

fn place(root: &str, path: &str) -> io::Result<PathBuf> {
    let path = Path::new(path);
    let denied = || io::Error::new(ErrorKind::PermissionDenied, OUTSIDE);
    let (Some(parent), Some(name)) = (path.parent(), path.file_name()) else { return Err(denied()) };
    let target = inside(root, &parent.to_string_lossy())?.join(name);
    if target == fs::canonicalize(root)? { Err(denied()) } else { Ok(target) }
}

fn inside(root: &str, path: &str) -> io::Result<PathBuf> {
    let resolved = fs::canonicalize(path)?;
    if resolved.starts_with(fs::canonicalize(root)?) {
        Ok(resolved)
    } else {
        Err(io::Error::new(ErrorKind::PermissionDenied, OUTSIDE))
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
    fn saves_only_files_nobody_else_changed() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_str().unwrap();
        let path = dir.path().join("a.txt");
        let name = path.to_str().unwrap();
        fs::write(&path, "one\r\n").unwrap();
        let first = read(root, name).unwrap();
        assert!(first.writable);
        let second = write(root, name, "two", Some(&first.stamp)).unwrap();
        assert_eq!(write(root, name, "three", Some(&first.stamp)).unwrap_err(), CHANGED);
        write(root, name, "three", Some(&second)).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "three");
        fs::write(&path, [b'a', 0xff]).unwrap();
        assert!(!read(root, name).unwrap().writable);
    }

    #[test]
    fn creates_renames_and_never_overwrites() {
        let dir = tempfile::tempdir().unwrap();
        let project = dir.path().join("project");
        fs::create_dir(&project).unwrap();
        let root = project.to_str().unwrap();
        let at = |name: &str| project.join(name).to_string_lossy().into_owned();
        create(root, &at("src"), true).unwrap();
        create(root, &at("src/a.ts"), false).unwrap();
        assert!(create(root, &at("src/a.ts"), false).is_err());
        create(root, &at("b.ts"), false).unwrap();
        assert!(rename(root, &at("b.ts"), &at("src/a.ts")).is_err());
        rename(root, &at("b.ts"), &at("src/c.ts")).unwrap();
        rename(root, &at("src/c.ts"), &at("src/C.ts")).unwrap();
        for outside in [at("../x.ts"), at("missing/x.ts"), root.to_string()] {
            assert!(create(root, &outside, false).is_err(), "{outside}");
            assert!(write(root, &outside, "x", None).is_err(), "{outside}");
            assert!(delete(root, &outside).is_err(), "{outside}");
        }
        let times = times(root, &[at("src/a.ts"), at("none")]);
        assert!(!times[0].is_empty() && times[1].is_empty());
    }

    #[test]
    fn keeps_remote_changes_inside_the_project() {
        let remote = Remote::parse("ssh://box/srv/app").unwrap();
        assert_eq!(remote_place(&remote, "ssh://box/srv/app/src/a.ts").unwrap(), "/srv/app/src/a.ts");
        for path in ["ssh://box/srv/app", "ssh://box/srv/app/", "ssh://box/srv/app/../x", "ssh://box/srv/application/x"]
        {
            assert!(remote_place(&remote, path).is_err(), "{path}");
        }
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
