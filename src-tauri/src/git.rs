//! Source control for the code mode: changed files, staging, commits, push and pull. Works on
//! this computer and over SSH with the `git` program of that computer.

use crate::project::{NOT_HOSTED, online, origin};
use serde::{Deserialize, Serialize};

const MAX_FILES: usize = 3000;

#[derive(Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    branch: Option<String>,
    upstream: Option<String>,
    ahead: u32,
    behind: u32,
    files: Vec<Change>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    path: String,
    kind: &'static str,
    staged: bool,
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Action {
    Stage,
    Unstage,
    Discard,
    Push,
    Pull,
}

pub async fn status(project: &str) -> Result<Option<Status>, String> {
    let Ok(prefix) = online(project, &["rev-parse", "--show-prefix"]).await else { return Ok(None) };
    let args = ["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all", "--", "."];
    Ok(Some(parse(&online(project, &args).await?, prefix.trim())))
}

fn parse(output: &str, prefix: &str) -> Status {
    let mut status = Status::default();
    let mut records = output.split('\0');
    while let Some(record) = records.next() {
        let (kind, rest) = record.split_once(' ').unwrap_or((record, ""));
        let path = |fields: usize| rest.splitn(fields, ' ').last().unwrap_or_default();
        match kind {
            "#" => header(&mut status, rest),
            "1" => add(&mut status, prefix, path(8), rest),
            "2" => {
                add(&mut status, prefix, path(9), rest);
                records.next();
            }
            "u" => push(&mut status, prefix, path(10), "conflict", false),
            "?" => push(&mut status, prefix, rest, "new", false),
            _ => {}
        }
    }
    status
}

fn header(status: &mut Status, line: &str) {
    match line.split_once(' ') {
        Some(("branch.head", name)) if name != "(detached)" => status.branch = Some(name.into()),
        Some(("branch.upstream", name)) => status.upstream = Some(name.into()),
        Some(("branch.ab", counts)) => {
            let mut counts = counts.split(' ').map(|count| count[1..].parse().unwrap_or(0));
            status.ahead = counts.next().unwrap_or(0);
            status.behind = counts.next().unwrap_or(0);
        }
        _ => {}
    }
}

fn add(status: &mut Status, prefix: &str, path: &str, rest: &str) {
    let mut codes = rest.chars();
    for staged in [true, false] {
        let kind = match codes.next() {
            Some('A') => "new",
            Some('D') => "deleted",
            Some('R' | 'C') => "renamed",
            Some('M' | 'T') => "changed",
            _ => continue,
        };
        push(status, prefix, path, kind, staged);
    }
}

fn push(status: &mut Status, prefix: &str, path: &str, kind: &'static str, staged: bool) {
    if let Some(path) = path.strip_prefix(prefix).filter(|_| status.files.len() < MAX_FILES) {
        status.files.push(Change { path: path.into(), kind, staged });
    }
}

pub async fn original(project: &str, path: &str) -> Result<String, String> {
    Ok(online(project, &["show", &format!("HEAD:./{path}")]).await.unwrap_or_default())
}

pub async fn commit(project: &str, message: &str) -> Result<(), String> {
    let message = message.trim();
    if message.is_empty() {
        return Err("Write a message first".into());
    }
    let files = status(project).await?.unwrap_or_default().files;
    if files.iter().any(|file| file.kind == "conflict") {
        return Err("Solve the conflicts first".into());
    }
    if !files.iter().any(|file| file.staged) {
        online(project, &["add", "-A", "--", "."]).await?;
    }
    online(project, &["commit", "-q", "-m", message]).await.map(drop)
}

pub async fn act(project: &str, action: Action, paths: &[String]) -> Result<(), String> {
    let on_paths = |command: &[&str]| -> Vec<String> {
        let command = ["--literal-pathspecs"].iter().chain(command).chain(&["--"]).map(|word| word.to_string());
        command.chain(paths.iter().map(|path| format!("./{path}"))).collect()
    };
    let needs_paths = matches!(action, Action::Stage | Action::Unstage | Action::Discard);
    if needs_paths && paths.is_empty() {
        return Ok(());
    }
    let args = match action {
        Action::Stage => on_paths(&["add", "-A"]),
        Action::Discard => on_paths(&["restore"]),
        Action::Unstage if online(project, &["rev-parse", "--verify", "-q", "HEAD"]).await.is_ok() => {
            on_paths(&["restore", "--staged"])
        }
        Action::Unstage => on_paths(&["rm", "--cached", "-q", "-r"]),
        Action::Pull => ["pull", "--ff-only", "-q"].map(Into::into).into(),
        Action::Push => {
            let has_upstream = status(project).await?.is_some_and(|status| status.upstream.is_some());
            if has_upstream {
                ["push", "-q"].map(Into::into).into()
            } else {
                let (name, _) = origin(&online(project, &["remote", "-v"]).await?).ok_or(NOT_HOSTED)?;
                vec!["push".into(), "-q".into(), "-u".into(), name, "HEAD".into()]
            }
        }
    };
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    online(project, &args).await.map(drop)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn reads_the_status_format() {
        let output = [
            "# branch.oid abc",
            "# branch.head main",
            "# branch.upstream origin/main",
            "# branch.ab +2 -1",
            "1 MM N... 100644 100644 100644 a b app/src/a b.ts",
            "2 R. N... 100644 100644 100644 a b R100 app/new.ts",
            "app/old.ts",
            "u UU N... 1 2 3 4 a b c app/both.ts",
            "? app/x.txt",
            "? other/y.txt",
        ];
        let status = parse(&output.join("\0"), "app/");
        assert_eq!((status.branch.as_deref(), status.ahead, status.behind), (Some("main"), 2, 1));
        let files: Vec<_> = status.files.iter().map(|f| (f.path.as_str(), f.kind, f.staged)).collect();
        assert_eq!(
            files,
            [
                ("src/a b.ts", "changed", true),
                ("src/a b.ts", "changed", false),
                ("new.ts", "renamed", true),
                ("both.ts", "conflict", false),
                ("x.txt", "new", false)
            ]
        );
    }

    #[tokio::test]
    async fn commits_pushes_and_pulls() {
        let dir = tempfile::tempdir().unwrap();
        let path = |name: &str| dir.path().join(name).to_string_lossy().into_owned();
        let (server, first, second) = (path("server"), path("first"), path("second"));
        let base = dir.path().to_string_lossy().into_owned();
        assert_eq!(status(&base).await.unwrap(), None);
        online(&base, &["init", "-q", "--bare", "-b", "main", &server]).await.unwrap();
        for folder in [&first, &second] {
            online(&base, &["clone", "-q", &server, folder]).await.unwrap();
            online(folder, &["config", "user.name", "Test"]).await.unwrap();
            online(folder, &["config", "user.email", "test@example.com"]).await.unwrap();
        }
        let write = |name: &str, text: &str| fs::write(dir.path().join("first").join(name), text).unwrap();
        write("a.txt", "one\n");
        write("b.txt", "two\n");
        act(&first, Action::Stage, &["a.txt".into()]).await.unwrap();
        act(&first, Action::Unstage, &["a.txt".into()]).await.unwrap();
        act(&first, Action::Stage, &["a.txt".into()]).await.unwrap();
        assert!(commit(&first, " ").await.is_err());
        commit(&first, "Add a").await.unwrap();
        let left = status(&first).await.unwrap().unwrap().files;
        assert_eq!(left, [Change { path: "b.txt".into(), kind: "new", staged: false }]);
        commit(&first, "Add b").await.unwrap();
        act(&first, Action::Push, &[]).await.unwrap();
        act(&second, Action::Pull, &[]).await.unwrap();
        assert!(dir.path().join("second/b.txt").exists());

        write("a.txt", "changed\n");
        assert_eq!(original(&first, "a.txt").await.unwrap().trim(), "one");
        assert_eq!(original(&first, "none.txt").await.unwrap(), "");
        act(&first, Action::Discard, &["a.txt".into()]).await.unwrap();
        assert!(status(&first).await.unwrap().unwrap().files.is_empty());
        assert!(commit(&first, "Nothing").await.is_err());
    }
}
