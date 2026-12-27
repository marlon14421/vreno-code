//! Git branches, isolated workspaces and the file list of a project. Workspaces are Git
//! worktrees with their own branch, so an agent can work without touching the main folder.
//! Branches on GitHub or another host are read live and only downloaded when picked.

use crate::environment::Environment;
use crate::process::Process;
use crate::providers::locate_program;
use crate::remote::{Remote, quote};
use ignore::WalkBuilder;
use serde::Serialize;
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

const MAX_FILES: usize = 20_000;
const MAX_BRANCHES: usize = 200;
const ONLINE_TIMEOUT: Duration = Duration::from_secs(60);
pub const NOT_HOSTED: &str = "This project is not connected to GitHub or another server";

pub const REMOTE_FILES: &str = "{ git ls-files -co --exclude-standard 2>/dev/null || \
    find . -type f -not -path '*/.git/*' -not -path '*/node_modules/*' | sed 's|^\\./||'; } | head -n 20000";

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Branches {
    pub current: Option<String>,
    pub names: Vec<String>,
    pub host: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Workspace {
    pub path: String,
    pub branch: String,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFile {
    pub path: String,
    pub is_folder: bool,
}

pub fn branches(project: &Path) -> Branches {
    let format = "--format=%(refname:short)";
    let Ok(names) = git(project, &["for-each-ref", "--sort=-committerdate", format, "refs/heads"]) else {
        return Branches::default();
    };
    let current = git(project, &["branch", "--show-current"]).ok().filter(|name| !name.is_empty());
    let host = origin(&git(project, &["remote", "-v"]).unwrap_or_default()).map(|(_, host)| host);
    Branches { current, names: names.lines().take(MAX_BRANCHES).map(Into::into).collect(), host }
}

pub async fn remote_branches(remote: &Remote) -> Branches {
    let script = "git for-each-ref --sort=-committerdate --format='%(refname:short)' refs/heads \
        && echo -- && git branch --show-current && echo -- && git remote -v";
    let output = remote.output(script).await.unwrap_or_default();
    let mut parts = output.split("--\n");
    let mut next = || parts.next().unwrap_or_default().trim();
    let names = next().lines().take(MAX_BRANCHES).map(Into::into).collect();
    let current = Some(next()).filter(|name| !name.is_empty()).map(Into::into);
    Branches { current, names, host: origin(next()).map(|(_, host)| host) }
}

pub async fn hosted_branches(project: &str) -> Result<Vec<String>, String> {
    let (name, _) = origin(&online(project, &["remote", "-v"]).await?).ok_or(NOT_HOSTED)?;
    let output = online(project, &["ls-remote", "--heads", "--", &name]).await?;
    Ok(output.lines().filter_map(|line| line.split_once("\trefs/heads/")).map(|(_, name)| name.into()).collect())
}

pub async fn fetch_branch(project: &str, branch: &str, switch: bool) -> Result<String, String> {
    online(project, &["check-ref-format", "--branch", branch]).await?;
    let (name, _) = origin(&online(project, &["remote", "-v"]).await?).ok_or(NOT_HOSTED)?;
    let reference = format!("{name}/{branch}");
    let source = format!("+refs/heads/{branch}:refs/remotes/{reference}");
    online(project, &["fetch", "-q", "--no-tags", "--", &name, &source]).await?;
    if switch {
        let created = online(project, &["switch", "-q", "-c", branch, "--track", &reference]).await;
        if created.is_err() {
            online(project, &["switch", "-q", "-c", branch, "--no-track", &reference]).await?;
        }
    }
    Ok(reference)
}

pub async fn online(project: &str, args: &[&str]) -> Result<String, String> {
    if let Some(remote) = Remote::parse(project) {
        let words: Vec<String> = args.iter().map(|arg| quote(arg)).collect();
        return remote.output(&format!("GIT_TERMINAL_PROMPT=0 git {}", words.join(" "))).await;
    }
    let git = locate_program("git").ok_or("Git is not installed")?;
    let args: Vec<String> = args.iter().map(|arg| arg.to_string()).collect();
    let mut environment = Environment::default();
    for (name, value) in [("GIT_TERMINAL_PROMPT", "0"), ("GCM_INTERACTIVE", "never")] {
        environment.variables.insert(name.into(), value.into());
    }
    let process = Process::spawn(&git, &args, project, &environment).map_err(|error| error.to_string())?;
    let finished = process.finish(None, ONLINE_TIMEOUT).await?;
    if finished.code == Some(0) {
        return Ok(finished.stdout);
    }
    Err(if finished.stderr.is_empty() { finished.stdout.trim().into() } else { finished.stderr })
}

pub fn origin(remotes: &str) -> Option<(String, String)> {
    let mut lines = remotes.lines().filter_map(|line| line.split_once('\t'));
    let first = lines.clone().next();
    let (name, address) = lines.find(|(name, _)| *name == "origin").or(first)?;
    let address = address.split_whitespace().next().unwrap_or_default().to_lowercase();
    let known = [("github", "GitHub"), ("gitlab", "GitLab"), ("bitbucket", "Bitbucket")];
    let host = known.iter().find(|(part, _)| address.contains(part)).map_or("Server", |(_, name)| name);
    Some((name.into(), host.into()))
}

pub async fn remote_switch(remote: &Remote, branch: &str) -> Result<(), String> {
    let reference = quote(&format!("refs/heads/{branch}"));
    let script = format!("git show-ref --verify --quiet {reference} && git switch -q --no-guess {}", quote(branch));
    remote.output(&script).await.map(drop)
}

pub async fn remote_files(remote: &Remote) -> Result<Vec<ProjectFile>, String> {
    let output = remote.output(REMOTE_FILES).await?;
    let mut folders = BTreeSet::new();
    let mut files: Vec<ProjectFile> =
        output.lines().map(|path| ProjectFile { path: path.into(), is_folder: false }).collect();
    for file in &files {
        folders.extend(file.path.match_indices('/').map(|(index, _)| file.path[..index].to_string()));
    }
    files.extend(folders.into_iter().map(|path| ProjectFile { path, is_folder: true }));
    sort(&mut files);
    Ok(files)
}

fn sort(files: &mut [ProjectFile]) {
    files.sort_by_cached_key(|file| (file.path.matches('/').count(), !file.is_folder, file.path.to_lowercase()));
}

pub fn switch(project: &Path, branch: &str) -> Result<(), String> {
    known(project, branch)?;
    git(project, &["switch", "--no-guess", branch]).map(drop)
}

pub fn create_workspace(project: &Path, base: &str, name: &str, folder: &Path) -> Result<Workspace, String> {
    let base = match known(project, base) {
        Ok(()) => base.to_string(),
        Err(error) => {
            let reference = format!("refs/remotes/{base}");
            git(project, &["show-ref", "--verify", "--quiet", &reference]).map_err(|_| error)?;
            reference
        }
    };
    let slug = slug(name);
    let project_name = project.file_name().unwrap_or_default().to_string_lossy();
    let parent = folder.join(self::slug(&project_name));
    std::fs::create_dir_all(&parent).map_err(|error| error.to_string())?;
    for number in 1..100 {
        let id = if number == 1 { slug.clone() } else { format!("{slug}-{number}") };
        let branch = format!("vreno/{id}");
        let path = parent.join(&id);
        let taken = git(project, &["show-ref", "--verify", "--quiet", &format!("refs/heads/{branch}")]).is_ok();
        if taken || path.exists() {
            continue;
        }
        let target = path.to_string_lossy();
        git(project, &["worktree", "add", "--no-track", "-b", &branch, &target, &base])?;
        return Ok(Workspace { path: target.into_owned(), branch });
    }
    Err("No free name was found for the workspace".into())
}

pub fn remove_workspace(project: &Path, path: &Path, folder: &Path) -> Result<(), String> {
    if !path.starts_with(folder) || path.components().any(|part| part.as_os_str() == "..") {
        return Err("This folder is not a workspace of Vreno Code".into());
    }
    git(project, &["worktree", "remove", &path.to_string_lossy()]).map(drop)
}

pub fn files(root: &Path) -> Vec<ProjectFile> {
    let mut files: Vec<ProjectFile> = WalkBuilder::new(root)
        .hidden(false)
        .require_git(false)
        .filter_entry(|entry| entry.file_name() != ".git")
        .build()
        .flatten()
        .filter(|entry| entry.depth() > 0)
        .take(MAX_FILES)
        .filter_map(|entry| {
            Some(ProjectFile {
                path: entry.path().strip_prefix(root).ok()?.to_string_lossy().replace('\\', "/"),
                is_folder: entry.file_type()?.is_dir(),
            })
        })
        .collect();
    sort(&mut files);
    files
}

fn known(project: &Path, branch: &str) -> Result<(), String> {
    let reference = format!("refs/heads/{branch}");
    git(project, &["show-ref", "--verify", "--quiet", &reference])
        .map(drop)
        .map_err(|_| format!("The branch {branch} does not exist"))
}

fn slug(name: &str) -> String {
    let words: Vec<String> = name
        .to_lowercase()
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|word| !word.is_empty())
        .take(5)
        .map(Into::into)
        .collect();
    let mut slug = words.join("-");
    slug.truncate(40);
    let slug = slug.trim_matches('-');
    if slug.is_empty() { "workspace".into() } else { slug.into() }
}

fn git(folder: &Path, args: &[&str]) -> Result<String, String> {
    let mut command = Command::new("git");
    command.arg("-C").arg(folder).args(args).env("GIT_TERMINAL_PROMPT", "0").stdin(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let output = command.output().map_err(|error| format!("Git could not be started: {error}"))?;
    if output.status.success() {
        return Ok(String::from_utf8_lossy(&output.stdout).trim().into());
    }
    let error = String::from_utf8_lossy(&output.stderr);
    let error = error.trim();
    Err(if error.is_empty() { "Git reported an error".into() } else { error.into() })
}

pub fn workspace_folder(home: &Path) -> PathBuf {
    home.join(".vreno-code").join("workspaces")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn repository() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let project = dir.path().join("My App");
        fs::create_dir(&project).unwrap();
        fs::write(project.join("a.txt"), "one").unwrap();
        for args in [
            vec!["init", "-q", "-b", "main"],
            vec!["config", "user.email", "test@example.com"],
            vec!["config", "user.name", "Test"],
            vec!["add", "."],
            vec!["commit", "-q", "-m", "first"],
            vec!["branch", "feature"],
        ] {
            git(&project, &args).unwrap();
        }
        dir
    }

    #[test]
    fn lists_and_switches_branches() {
        let dir = repository();
        let project = dir.path().join("My App");
        let found = branches(&project);
        assert_eq!(found.current.as_deref(), Some("main"));
        assert_eq!(found.names.len(), 2);
        switch(&project, "feature").unwrap();
        assert_eq!(branches(&project).current.as_deref(), Some("feature"));
        assert!(switch(&project, "--detach").is_err());
        assert!(branches(dir.path()).names.is_empty());
    }

    #[tokio::test]
    async fn downloads_hosted_branches_only_when_picked() {
        let dir = repository();
        let server = dir.path().join("My App");
        let project = dir.path().join("clone");
        let address = server.to_string_lossy().into_owned();
        git(dir.path(), &["clone", "-q", "--single-branch", &address, &project.to_string_lossy()]).unwrap();
        let folder = project.to_string_lossy().into_owned();
        assert_eq!(branches(&project).names, ["main"]);
        assert_eq!(branches(&project).host.as_deref(), Some("Server"));
        assert_eq!(hosted_branches(&folder).await.unwrap(), ["feature", "main"]);
        assert_eq!(fetch_branch(&folder, "feature", false).await.unwrap(), "origin/feature");
        assert_eq!(branches(&project).names, ["main"]);
        let workspace = create_workspace(&project, "origin/feature", "x", &dir.path().join("w")).unwrap();
        assert!(Path::new(&workspace.path).join("a.txt").exists());
        fetch_branch(&folder, "feature", true).await.unwrap();
        assert_eq!(branches(&project).current.as_deref(), Some("feature"));
        for name in ["--upload-pack=x", "missing", "a b"] {
            assert!(fetch_branch(&folder, name, true).await.is_err(), "{name}");
        }
        assert!(hosted_branches(&address).await.is_err());
    }

    #[test]
    fn recognizes_the_host_of_a_project() {
        let remotes = "fork\tgit@gitlab.com:a/b.git (fetch)\norigin\thttps://github.com/a/b (fetch)\n";
        assert_eq!(origin(remotes), Some(("origin".into(), "GitHub".into())));
        assert_eq!(origin(""), None);
    }

    #[test]
    fn creates_separate_workspaces_and_keeps_changed_ones() {
        let dir = repository();
        let project = dir.path().join("My App");
        let folder = dir.path().join("workspaces");
        let first = create_workspace(&project, "feature", "Fix: the Login!", &folder).unwrap();
        let second = create_workspace(&project, "main", "fix the login", &folder).unwrap();
        assert_eq!((first.branch.as_str(), second.branch.as_str()), ("vreno/fix-the-login", "vreno/fix-the-login-2"));
        assert!(Path::new(&first.path).join("a.txt").exists());
        assert_eq!(branches(&project).current.as_deref(), Some("main"));
        fs::write(Path::new(&first.path).join("new.txt"), "x").unwrap();
        assert!(remove_workspace(&project, Path::new(&first.path), &folder).is_err());
        remove_workspace(&project, Path::new(&second.path), &folder).unwrap();
        assert!(Path::new(&first.path).exists() && !Path::new(&second.path).exists());
        assert!(remove_workspace(&project, &project, &folder).is_err());
    }

    #[test]
    fn lists_files_without_ignored_ones() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("src/deep")).unwrap();
        fs::create_dir(dir.path().join("dist")).unwrap();
        for (path, text) in [(".gitignore", "dist"), ("b.txt", ""), ("src/deep/a.rs", ""), ("dist/x.js", "")] {
            fs::write(dir.path().join(path), text).unwrap();
        }
        let paths: Vec<String> = files(dir.path()).into_iter().map(|file| file.path).collect();
        assert_eq!(paths, ["src", ".gitignore", "b.txt", "src/deep", "src/deep/a.rs"]);
    }

    #[test]
    fn makes_safe_names() {
        assert_eq!(slug("../../Über uns; rm -rf /"), "ber-uns-rm-rf");
        assert_eq!(slug("日本"), "workspace");
    }
}
