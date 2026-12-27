//! Skills added in this app. They live in `~/.vreno-code/skills`, so every agent can use them
//! and no folder of an agent is changed. Skills come from a folder on this computer, from a
//! Git repository or from the form in the settings.

use crate::environment::Environment;
use crate::extensions::{OWN_SKILLS, front_matter, read_start};
use crate::process::Process;
use crate::providers::locate_program;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

const MAX_DEPTH: usize = 6;
const MAX_FOUND: usize = 500;
const MAX_FILES: usize = 3000;
const MAX_BYTES: u64 = 100 * 1024 * 1024;
const TIMEOUT: Duration = Duration::from_secs(90);
const SKIPPED: &[&str] = &[".git", "node_modules"];

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FoundSkill {
    name: String,
    description: String,
    folder: String,
}

#[derive(Debug, PartialEq)]
struct Repository {
    address: String,
    branch: Option<String>,
    folder: Option<String>,
}

pub async fn find(home: &Path, source: &str) -> Result<Vec<FoundSkill>, String> {
    let source = source.trim().trim_matches('"');
    let local = Path::new(source);
    let root = if local.is_absolute() {
        let is_file = local.file_name().is_some_and(|name| name == "SKILL.md");
        if is_file { local.parent().unwrap_or(local).into() } else { local.to_path_buf() }
    } else {
        download(home, &parse(source).ok_or("Enter a folder, owner/repository or an https address")?).await?
    };
    if !root.is_dir() {
        return Err("This folder does not exist".into());
    }
    let mut found = vec![];
    collect(&root, MAX_DEPTH, &mut found);
    found.sort_by_cached_key(|skill| skill.name.to_lowercase());
    if found.is_empty() {
        Err("No skill was found there. A skill is a folder with a SKILL.md file.".into())
    } else {
        Ok(found)
    }
}

pub fn add(home: &Path, folders: &[String]) -> Result<(), String> {
    for folder in folders {
        let source = Path::new(folder);
        let target = target(home, &skill(source).ok_or("This folder has no SKILL.md file")?.name)?;
        let (mut files, mut bytes) = (0, 0);
        if let Err(error) = copy(source, &target, &mut files, &mut bytes) {
            let _ = fs::remove_dir_all(&target);
            return Err(error);
        }
    }
    let _ = fs::remove_dir_all(staging(home));
    Ok(())
}

pub fn create(home: &Path, name: &str, description: &str, instructions: &str) -> Result<(), String> {
    let folder = target(home, name)?;
    let quoted =
        |text: &str| serde_json::Value::from(text.split_whitespace().collect::<Vec<_>>().join(" ")).to_string();
    let text =
        format!("---\nname: {}\ndescription: {}\n---\n\n{}\n", quoted(name), quoted(description), instructions.trim());
    fs::create_dir_all(&folder).and_then(|()| fs::write(folder.join("SKILL.md"), text)).map_err(describe)
}

pub fn remove(home: &Path, file: &str) -> Result<(), String> {
    let library = fs::canonicalize(home.join(OWN_SKILLS)).map_err(describe)?;
    let file = fs::canonicalize(file).map_err(describe)?;
    let folder = file.parent().filter(|folder| folder.parent() == Some(&library));
    let folder = folder.ok_or("This skill was not added in Vreno Code")?;
    fs::remove_dir_all(folder).map_err(describe)
}

fn describe(error: std::io::Error) -> String {
    error.to_string()
}

fn staging(home: &Path) -> PathBuf {
    home.join(".vreno-code/download")
}

fn target(home: &Path, name: &str) -> Result<PathBuf, String> {
    let words = name.to_lowercase();
    let words: Vec<&str> = words.split(|c: char| !c.is_alphanumeric()).filter(|word| !word.is_empty()).collect();
    let folder: String = words.join("-").chars().take(64).collect();
    if folder.is_empty() {
        return Err("The skill needs a name".into());
    }
    let path = home.join(OWN_SKILLS).join(&folder);
    if path.exists() { Err(format!("You already added a skill named {folder}")) } else { Ok(path) }
}

fn parse(source: &str) -> Option<Repository> {
    let source = source.trim_end_matches('/');
    let Some(rest) = source.strip_prefix("https://") else {
        let is_name = |part: &&str| {
            !part.is_empty()
                && !part.starts_with(['-', '.'])
                && part.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c))
        };
        let parts: Vec<&str> = source.split('/').filter(is_name).collect();
        let is_short = parts.len() == 2 && source.matches('/').count() == 1;
        let address = format!("https://github.com/{source}");
        return is_short.then_some(Repository { address, branch: None, folder: None });
    };
    let parts: Vec<&str> = rest.split('/').collect();
    let kind = parts.iter().position(|part| matches!(*part, "tree" | "blob")).filter(|index| *index >= 3);
    let Some(kind) = kind else {
        return (parts.len() > 1).then(|| Repository { address: source.into(), branch: None, folder: None });
    };
    let repository: Vec<&str> = parts[..kind].iter().filter(|part| **part != "-").copied().collect();
    let folder = parts.get(kind + 2..).unwrap_or_default().join("/");
    let folder = folder.trim_end_matches("SKILL.md").trim_matches('/').to_string();
    let is_safe = !folder.split('/').any(|part| part == "..");
    is_safe.then(|| Repository {
        address: format!("https://{}", repository.join("/")),
        branch: parts.get(kind + 1).map(|branch| branch.to_string()),
        folder: Some(folder).filter(|folder| !folder.is_empty()),
    })
}

async fn download(home: &Path, repository: &Repository) -> Result<PathBuf, String> {
    let git = locate_program("git").ok_or("Git is not installed")?;
    let staging = staging(home);
    if staging.exists() {
        fs::remove_dir_all(&staging).map_err(describe)?;
    }
    fs::create_dir_all(&staging).map_err(describe)?;
    let mut args: Vec<String> =
        ["-c", "core.symlinks=false", "clone", "-q", "--depth", "1", "--no-recurse-submodules"].map(Into::into).into();
    if let Some(branch) = &repository.branch {
        args.push(format!("--branch={branch}"));
    }
    args.extend(["--".into(), repository.address.clone(), "repository".into()]);
    let mut environment = Environment::default();
    for (name, value) in [("GIT_TERMINAL_PROMPT", "0"), ("GCM_INTERACTIVE", "never")] {
        environment.variables.insert(name.into(), value.into());
    }
    let process = Process::spawn(&git, &args, &staging.to_string_lossy(), &environment).map_err(describe)?;
    let finished = process.finish(None, TIMEOUT).await?;
    if finished.code != Some(0) {
        return Err(format!("The repository could not be downloaded: {}", finished.stderr));
    }
    let root = staging.join("repository");
    Ok(repository.folder.as_ref().map_or(root.clone(), |folder| root.join(folder)))
}

fn skill(folder: &Path) -> Option<FoundSkill> {
    let header = front_matter(&read_start(&folder.join("SKILL.md"))?);
    let folder_name = folder.file_name().unwrap_or_default().to_string_lossy().into_owned();
    Some(FoundSkill {
        name: header.get("name").filter(|name| !name.is_empty()).cloned().unwrap_or(folder_name),
        description: header.get("description").cloned().unwrap_or_default(),
        folder: folder.to_string_lossy().into_owned(),
    })
}

fn collect(folder: &Path, depth: usize, found: &mut Vec<FoundSkill>) {
    if let Some(skill) = skill(folder) {
        found.push(skill);
        return;
    }
    let Ok(entries) = fs::read_dir(folder) else { return };
    for entry in entries.flatten() {
        let is_skipped = SKIPPED.iter().any(|name| entry.file_name() == *name);
        let is_folder = entry.file_type().is_ok_and(|kind| kind.is_dir());
        if depth > 0 && is_folder && !is_skipped && found.len() < MAX_FOUND {
            collect(&entry.path(), depth - 1, found);
        }
    }
}

fn copy(source: &Path, target: &Path, files: &mut usize, bytes: &mut u64) -> Result<(), String> {
    fs::create_dir_all(target).map_err(describe)?;
    for entry in fs::read_dir(source).map_err(describe)? {
        let entry = entry.map_err(describe)?;
        let kind = entry.file_type().map_err(describe)?;
        let to = target.join(entry.file_name());
        if SKIPPED.iter().any(|name| entry.file_name() == *name) {
            continue;
        }
        if kind.is_dir() {
            copy(&entry.path(), &to, files, bytes)?;
        } else if kind.is_file() {
            *files += 1;
            *bytes += entry.metadata().map_err(describe)?.len();
            if *files > MAX_FILES || *bytes > MAX_BYTES {
                return Err("This skill is too large".into());
            }
            fs::copy(entry.path(), &to).map_err(describe)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn understands_short_names_and_addresses() {
        let repository = |address: &str, branch: Option<&str>, folder: Option<&str>| {
            Some(Repository { address: address.into(), branch: branch.map(Into::into), folder: folder.map(Into::into) })
        };
        assert_eq!(parse("a/b"), repository("https://github.com/a/b", None, None));
        assert_eq!(parse("https://github.com/a/b/"), repository("https://github.com/a/b", None, None));
        assert_eq!(
            parse("https://github.com/a/b/tree/main/skills/x"),
            repository("https://github.com/a/b", Some("main"), Some("skills/x"))
        );
        assert_eq!(
            parse("https://github.com/a/b/blob/main/SKILL.md"),
            repository("https://github.com/a/b", Some("main"), None)
        );
        for source in ["", "a", "a/b/c", "-x/b", "../b", "http://a.b/c", "https://github.com/a/b/tree/main/../../x"] {
            assert_eq!(parse(source), None, "{source}");
        }
    }

    #[tokio::test]
    async fn adds_creates_and_removes_only_own_skills() {
        let dir = tempfile::tempdir().unwrap();
        let (home, source) = (dir.path().join("home"), dir.path().join("pack"));
        fs::create_dir_all(source.join("skills/one/scripts")).unwrap();
        fs::write(source.join("skills/one/SKILL.md"), "---\nname: One Skill\ndescription: First\n---\n").unwrap();
        fs::write(source.join("skills/one/scripts/run.sh"), "x").unwrap();
        let found = find(&home, &source.to_string_lossy()).await.unwrap();
        assert_eq!((found.len(), found[0].name.as_str()), (1, "One Skill"));
        let folders = [found[0].folder.clone()];
        add(&home, &folders).unwrap();
        let library = home.join(OWN_SKILLS);
        assert!(library.join("one-skill/scripts/run.sh").exists());
        assert!(add(&home, &folders).is_err() && library.join("one-skill/SKILL.md").exists());

        create(&home, "My: skill", "Says \"hi\"\nthere", "Do it.").unwrap();
        let file = library.join("my-skill/SKILL.md");
        let header = front_matter(&read_start(&file).unwrap());
        assert_eq!((header["name"].as_str(), header["description"].as_str()), ("My: skill", "Says \"hi\" there"));
        assert!(create(&home, "../..", "", "").is_err());

        assert!(remove(&home, &source.join("skills/one/SKILL.md").to_string_lossy()).is_err());
        remove(&home, &file.to_string_lossy()).unwrap();
        assert!(!file.exists() && source.join("skills/one/SKILL.md").exists());
    }
}
