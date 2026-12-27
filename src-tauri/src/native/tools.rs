//! Tools of the built-in agent: reading, writing and editing files, searching and running
//! commands, on this computer or on a remote one.

use crate::diff;
use crate::environment::Environment;
use crate::events::{FileChange, ToolKind};
use crate::process::Process;
use crate::project;
use crate::remote::{Remote, quote};
use serde_json::{Value, json};
use std::path::{Component, Path, PathBuf};
use std::time::Duration;
use tokio::io::AsyncReadExt;

const MAX_TEXT: usize = 60_000;
const MAX_FILE: u64 = 4 * 1024 * 1024;
const MAX_MATCHES: usize = 200;

pub struct Workplace {
    pub cwd: String,
    pub remote: Option<Remote>,
    pub environment: Environment,
}

pub struct Outcome {
    pub text: String,
    pub change: Option<FileChange>,
}

pub fn definitions() -> Vec<Value> {
    let tool = |name: &str, description: &str, properties: Value, required: &[&str]| {
        json!({"type": "function", "function": {"name": name, "description": description,
            "parameters": {"type": "object", "properties": properties, "required": required}}})
    };
    let path = json!({"type": "string", "description": "Path, relative to the project folder or absolute"});
    let text = |description: &str| json!({"type": "string", "description": description});
    vec![
        tool(
            "read_file",
            "Read a text file. Returns numbered lines.",
            json!({"path": path, "start_line": {"type": "integer"}, "line_count": {"type": "integer"}}),
            &["path"],
        ),
        tool(
            "list_files",
            "List the files of a folder and its subfolders, without ignored files.",
            json!({"path": path}),
            &[],
        ),
        tool(
            "search",
            "Search file contents for a text, ignoring case.",
            json!({"text": text("Text to find"), "path": path}),
            &["text"],
        ),
        tool(
            "write_file",
            "Create a file or replace its whole content.",
            json!({"path": path, "content": text("New content")}),
            &["path", "content"],
        ),
        tool(
            "edit_file",
            "Replace an exact text in a file. The text must occur once unless replace_all is true.",
            json!({"path": path, "old_text": text("Exact text to replace"), "new_text": text("Replacement"),
                "replace_all": {"type": "boolean"}}),
            &["path", "old_text", "new_text"],
        ),
        tool(
            "run_command",
            "Run a shell command in the project folder and return its output.",
            json!({"command": text("Command"), "timeout_seconds": {"type": "integer"}}),
            &["command"],
        ),
        tool(
            "ask_user",
            "Ask the user a question with a few possible answers when a decision is theirs to make.",
            json!({"question": text("Question"), "options": {"type": "array", "items": {"type": "string"}},
                "multiple": {"type": "boolean"}}),
            &["question", "options"],
        ),
    ]
}

pub fn kind(name: &str) -> ToolKind {
    match name {
        "read_file" | "list_files" => ToolKind::Read,
        "search" => ToolKind::Search,
        "write_file" | "edit_file" => ToolKind::Edit,
        "run_command" => ToolKind::Command,
        _ => ToolKind::Other,
    }
}

pub fn title(name: &str, input: &Value) -> String {
    let key = match name {
        "search" => "text",
        "run_command" => "command",
        "ask_user" => "question",
        _ => "path",
    };
    input[key].as_str().unwrap_or(".").into()
}

impl Workplace {
    pub fn is_inside(&self, path: &str) -> bool {
        let root = self.remote.as_ref().map_or(self.cwd.as_str(), |remote| remote.path.as_str());
        let target = normalize(&Path::new(root).join(path));
        if !target.starts_with(normalize(Path::new(root))) {
            return false;
        }
        if self.remote.is_some() {
            return true;
        }
        let existing = target.ancestors().find_map(|part| part.canonicalize().ok());
        matches!((existing, Path::new(root).canonicalize()), (Some(part), Ok(root)) if part.starts_with(&root))
    }

    pub async fn preview(&self, name: &str, input: &Value) -> Result<Option<FileChange>, String> {
        let path = input["path"].as_str().unwrap_or_default();
        match name {
            "write_file" => {
                let old = self.read(path).await.unwrap_or_default();
                Ok(Some(diff::from_texts(path, &old, input["content"].as_str().unwrap_or_default())))
            }
            "edit_file" => {
                let old = self.read(path).await?;
                Ok(Some(diff::from_texts(path, &old, &replace(&old, input)?)))
            }
            _ => Ok(None),
        }
    }

    pub async fn run(&self, name: &str, input: &Value) -> Result<Outcome, String> {
        let path = input["path"].as_str().filter(|path| !path.is_empty()).unwrap_or(".");
        let text = match name {
            "read_file" => numbered(&self.read(path).await?, input),
            "list_files" => self.list(path).await?,
            "search" => self.search(input["text"].as_str().unwrap_or_default(), path).await?,
            "run_command" => return self.command(input).await.map(|text| Outcome { text, change: None }),
            "write_file" | "edit_file" => {
                let old = self.read(path).await;
                let new = if name == "write_file" {
                    input["content"].as_str().ok_or("The content is missing")?.to_string()
                } else {
                    replace(old.as_ref().map_err(Clone::clone)?, input)?
                };
                self.write(path, &new).await?;
                let change = diff::from_texts(path, &old.unwrap_or_default(), &new);
                return Ok(Outcome { text: "Saved".into(), change: Some(change) });
            }
            _ => return Err(format!("Unknown tool: {name}")),
        };
        Ok(Outcome { text: diff::clip(&text, MAX_TEXT), change: None })
    }

    async fn read(&self, path: &str) -> Result<String, String> {
        if let Some(remote) = &self.remote {
            return remote.output(&format!("head -c {MAX_FILE} -- {}", quote(path))).await;
        }
        let path = Path::new(&self.cwd).join(path);
        let size = tokio::fs::metadata(&path).await.map_err(|error| error.to_string())?.len();
        if size > MAX_FILE {
            return Err("This file is too large".into());
        }
        let bytes = tokio::fs::read(&path).await.map_err(|error| error.to_string())?;
        if bytes.contains(&0) {
            Err("This is not a text file".into())
        } else {
            Ok(String::from_utf8_lossy(&bytes).into())
        }
    }

    async fn write(&self, path: &str, content: &str) -> Result<(), String> {
        if let Some(remote) = &self.remote {
            let path = quote(path);
            let script = format!("mkdir -p -- \"$(dirname -- {path})\" && cat > {path}");
            let finished = remote.run(&script, Some(content.as_bytes()), Duration::from_secs(60)).await?;
            return if finished.code == Some(0) { Ok(()) } else { Err(finished.stderr) };
        }
        let path = Path::new(&self.cwd).join(path);
        if let Some(parent) = path.parent() {
            tokio::fs::create_dir_all(parent).await.map_err(|error| error.to_string())?;
        }
        tokio::fs::write(&path, content).await.map_err(|error| error.to_string())
    }

    async fn list(&self, path: &str) -> Result<String, String> {
        if let Some(remote) = &self.remote {
            return remote.output(&format!("cd {} && {}", quote(path), project::REMOTE_FILES)).await;
        }
        let root = Path::new(&self.cwd).join(path);
        let files =
            tokio::task::spawn_blocking(move || project::files(&root)).await.map_err(|error| error.to_string())?;
        Ok(files.iter().filter(|file| !file.is_folder).map(|file| file.path.as_str()).collect::<Vec<_>>().join("\n"))
    }

    async fn search(&self, text: &str, path: &str) -> Result<String, String> {
        if text.is_empty() {
            return Err("The text to search for is missing".into());
        }
        if let Some(remote) = &self.remote {
            let script = format!(
                "grep -rniIF --exclude-dir=.git --exclude-dir=node_modules -e {} -- {} | head -n {MAX_MATCHES}",
                quote(text),
                quote(path)
            );
            return remote
                .output(&script)
                .await
                .map(|found| if found.is_empty() { "Nothing found".into() } else { found });
        }
        let root = Path::new(&self.cwd).join(path);
        let needle = text.to_lowercase();
        tokio::task::spawn_blocking(move || search_files(&root, &needle)).await.map_err(|error| error.to_string())
    }

    async fn command(&self, input: &Value) -> Result<String, String> {
        let command = input["command"].as_str().ok_or("The command is missing")?;
        let timeout = Duration::from_secs(input["timeout_seconds"].as_u64().unwrap_or(120).clamp(1, 1800));
        if let Some(remote) = &self.remote {
            let finished = remote.run(&format!("sh -c {} 2>&1", quote(command)), None, timeout).await?;
            let text = diff::clip(&finished.stdout, MAX_TEXT);
            return if finished.code == Some(0) { Ok(text) } else { Err(format!("The command failed\n{text}")) };
        }
        let (program, args) = shell(command);
        let mut process = Process::spawn(Path::new(program), &args, &self.cwd, &self.environment)
            .map_err(|error| error.to_string())?;
        drop(process.child.stdin.take());
        let mut stdout = process.child.stdout.take().expect("stdout is piped");
        let mut stderr = process.child.stderr.take().expect("stderr is piped");
        let (mut out, mut err) = (Vec::new(), Vec::new());
        let work = async {
            let _ = tokio::join!(stdout.read_to_end(&mut out), stderr.read_to_end(&mut err));
            process.child.wait().await
        };
        let status = tokio::time::timeout(timeout, work)
            .await
            .map_err(|_| format!("The command was stopped after {} seconds", timeout.as_secs()))?
            .map_err(|error| error.to_string())?;
        let text = [out, err].map(|bytes| String::from_utf8_lossy(&bytes).trim_end().to_string());
        let text =
            diff::clip(&text.into_iter().filter(|text| !text.is_empty()).collect::<Vec<_>>().join("\n"), MAX_TEXT);
        match status.code() {
            Some(0) => Ok(if text.is_empty() { "Done without output".into() } else { text }),
            code => Err(format!("Exit code {}\n{text}", code.unwrap_or(-1))),
        }
    }
}

fn shell(command: &str) -> (&'static str, Vec<String>) {
    if cfg!(windows) {
        ("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command].map(Into::into).into())
    } else {
        ("/bin/sh", ["-c", command].map(Into::into).into())
    }
}

fn normalize(path: &Path) -> PathBuf {
    let mut result = PathBuf::new();
    for part in path.components() {
        match part {
            Component::ParentDir => {
                result.pop();
            }
            Component::CurDir => {}
            part => result.push(part),
        }
    }
    result
}

fn replace(old: &str, input: &Value) -> Result<String, String> {
    let find = input["old_text"].as_str().filter(|text| !text.is_empty()).ok_or("The old text is missing")?;
    let with = input["new_text"].as_str().ok_or("The new text is missing")?;
    let windows = old.contains("\r\n") && !find.contains("\r\n");
    let (find, with) =
        if windows { (find.replace('\n', "\r\n"), with.replace('\n', "\r\n")) } else { (find.into(), with.into()) };
    match (old.matches(&find).count(), input["replace_all"] == true) {
        (0, _) => Err("The old text was not found in the file".into()),
        (1, _) | (_, true) => Ok(old.replace(&find, &with)),
        (count, false) => Err(format!("The old text occurs {count} times. Add more lines to make it unique")),
    }
}

fn numbered(text: &str, input: &Value) -> String {
    let start = input["start_line"].as_u64().unwrap_or(1).max(1) as usize;
    let count = input["line_count"].as_u64().unwrap_or(2_000) as usize;
    text.lines()
        .enumerate()
        .skip(start - 1)
        .take(count)
        .map(|(index, line)| format!("{}\t{line}", index + 1))
        .collect::<Vec<_>>()
        .join("\n")
}

fn search_files(root: &Path, needle: &str) -> String {
    let mut found = vec![];
    for file in project::files(root).into_iter().filter(|file| !file.is_folder) {
        let path = root.join(&file.path);
        if path.metadata().is_ok_and(|meta| meta.len() > MAX_FILE) {
            continue;
        }
        let Ok(text) = std::fs::read_to_string(&path) else { continue };
        for (index, line) in text.lines().enumerate().filter(|(_, line)| line.to_lowercase().contains(needle)) {
            found.push(format!("{}:{}: {}", file.path, index + 1, diff::clip(line.trim(), 300)));
            if found.len() == MAX_MATCHES {
                return found.join("\n");
            }
        }
    }
    if found.is_empty() { "Nothing found".into() } else { found.join("\n") }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn workplace(dir: &Path) -> Workplace {
        Workplace { cwd: dir.to_string_lossy().into(), remote: None, environment: Environment::default() }
    }

    #[tokio::test]
    async fn writes_edits_reads_and_searches() {
        let dir = tempfile::tempdir().unwrap();
        let place = workplace(dir.path());
        let written = place.run("write_file", &json!({"path": "src/a.txt", "content": "one\ntwo\n"})).await.unwrap();
        assert_eq!(written.change.unwrap().added, 2);
        let edit = json!({"path": "src/a.txt", "old_text": "two", "new_text": "Three"});
        place.run("edit_file", &edit).await.unwrap();
        assert!(place.run("edit_file", &edit).await.is_err());
        assert_eq!(
            place.run("read_file", &json!({"path": "src/a.txt", "start_line": 2})).await.unwrap().text,
            "2\tThree"
        );
        assert_eq!(place.run("search", &json!({"text": "three"})).await.unwrap().text, "src/a.txt:2: Three");
        assert_eq!(place.run("list_files", &json!({})).await.unwrap().text, "src/a.txt");
    }

    #[tokio::test]
    async fn runs_commands_and_stops_slow_ones() {
        let dir = tempfile::tempdir().unwrap();
        let place = workplace(dir.path());
        assert_eq!(place.run("run_command", &json!({"command": "echo hello"})).await.unwrap().text, "hello");
        assert!(place.run("run_command", &json!({"command": "exit 3"})).await.err().unwrap().contains("Exit code 3"));
        let slow = json!({"command": if cfg!(windows) { "Start-Sleep 20" } else { "sleep 20" }, "timeout_seconds": 1});
        assert!(place.run("run_command", &slow).await.err().unwrap().contains("stopped after 1"));
    }

    #[test]
    fn knows_what_is_inside_the_project() {
        let dir = tempfile::tempdir().unwrap();
        let place = workplace(dir.path());
        assert!(place.is_inside("a/b.txt") && place.is_inside("a/../b.txt"));
        assert!(!place.is_inside("../x") && !place.is_inside("a/../../x"));
    }

    #[test]
    fn keeps_windows_line_endings() {
        let input = json!({"old_text": "a\nb", "new_text": "c\nd"});
        assert_eq!(replace("a\r\nb\r\n", &input).unwrap(), "c\r\nd\r\n");
        assert!(replace("a a", &json!({"old_text": "a", "new_text": "b"})).is_err());
    }
}
