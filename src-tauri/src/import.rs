//! Brings chats that were started in the agents themselves into the app. Agents are asked
//! through their own interfaces where possible. Their files are only read, never changed.

use crate::agents::{self, Driver, Launch, Output, Protocol, claude::Claude, codex, list, text};
use crate::desktop;
use crate::events::AgentEvent;
use crate::process::Process;
use crate::providers::Provider;
use crate::session;
use serde::Serialize;
use serde_json::{Value, json};
use std::fs::{self, File};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::time::{Duration, UNIX_EPOCH};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, Lines};
use tokio::process::{ChildStdin, ChildStdout};

const MAX_CHATS: usize = 500;
const TIMEOUT: Duration = Duration::from_secs(60);
const HEAD_LINES: usize = 400;

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FoundChat {
    session_id: String,
    title: String,
    cwd: String,
    updated_at: i64,
}

#[derive(Debug, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Entry {
    User { text: String },
    Event { event: AgentEvent },
}

struct Link {
    _process: Process,
    stdin: ChildStdin,
    lines: Lines<tokio::io::BufReader<ChildStdout>>,
    next: u64,
}

impl Link {
    fn open(provider: &Provider, cwd: String) -> Result<Self, String> {
        let mut process = session::start(provider, &Launch { cwd, ..Default::default() })?;
        let stdin = process.child.stdin.take().expect("stdin is piped");
        let lines = tokio::io::BufReader::new(process.child.stdout.take().expect("stdout is piped")).lines();
        process.ignore_errors();
        Ok(Self { _process: process, stdin, lines, next: 0 })
    }

    async fn send(&mut self, message: Value) -> Result<(), String> {
        let line = format!("{message}\n");
        self.stdin.write_all(line.as_bytes()).await.map_err(|error| error.to_string())?;
        self.stdin.flush().await.map_err(|error| error.to_string())
    }

    async fn request(&mut self, method: &str, params: Value, mut other: impl FnMut(&Value)) -> Result<Value, String> {
        self.next += 1;
        let id = self.next;
        self.send(json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params})).await?;
        loop {
            let line = self.lines.next_line().await.map_err(|error| error.to_string())?;
            let line = line.ok_or("The agent closed the connection")?;
            let Ok(mut message) = serde_json::from_str::<Value>(&line) else { continue };
            if message["id"] != id || message["method"].is_string() {
                other(&message);
                continue;
            }
            return match text(&message["error"], "message") {
                Some(error) => Err(error),
                None => Ok(message["result"].take()),
            };
        }
    }

    async fn hello(&mut self, protocol: Protocol) -> Result<Value, String> {
        let info = json!({"name": "vreno_code", "title": "Vreno Code", "version": env!("CARGO_PKG_VERSION")});
        let params = json!({"clientInfo": info, "protocolVersion": 1,
            "clientCapabilities": {"fs": {"readTextFile": false, "writeTextFile": false}, "terminal": false}});
        let result = self.request("initialize", params, |_| {}).await?;
        if protocol == Protocol::Codex {
            self.send(json!({"method": "initialized"})).await?;
        }
        Ok(result)
    }
}

fn claude_folder(provider: &Provider, home: &Path) -> PathBuf {
    let folder = if desktop::is_desktop(provider) { desktop::folder(home) } else { home.join(".claude") };
    folder.join("projects")
}

pub async fn chats(provider: &'static Provider, home: &Path) -> Result<Vec<FoundChat>, String> {
    if provider.protocol == Protocol::Claude {
        let folder = claude_folder(provider, home);
        return tokio::task::spawn_blocking(move || claude_chats(&folder)).await.map_err(|error| error.to_string());
    }
    let work = async {
        let mut link = Link::open(provider, home.to_string_lossy().into())?;
        let hello = link.hello(provider.protocol).await?;
        let codex = provider.protocol == Protocol::Codex;
        if !codex && !hello["agentCapabilities"]["sessionCapabilities"]["list"].is_object() {
            return Err(format!("{} does not offer its chats to other apps yet", provider.name));
        }
        let mut found = vec![];
        let mut cursor = Value::Null;
        while found.len() < MAX_CHATS {
            let (method, key, params) = if codex {
                ("thread/list", "data", json!({"limit": 100, "cursor": cursor}))
            } else if cursor.is_null() {
                ("session/list", "sessions", json!({}))
            } else {
                ("session/list", "sessions", json!({"cursor": cursor}))
            };
            let mut page = link.request(method, params, |_| {}).await?;
            found.extend(list(&page, key).iter().filter_map(if codex { codex_chat } else { acp_chat }));
            cursor = page["nextCursor"].take();
            if cursor.is_null() {
                break;
            }
        }
        Ok(found)
    };
    tokio::time::timeout(TIMEOUT, work).await.map_err(|_| format!("{} did not answer in time", provider.name))?
}

pub async fn messages(provider: &'static Provider, home: &Path, id: &str, cwd: &str) -> Result<Vec<Entry>, String> {
    if provider.protocol == Protocol::Claude {
        let folder = claude_folder(provider, home);
        let id = id.to_string();
        return tokio::task::spawn_blocking(move || claude_messages(&folder, &id))
            .await
            .map_err(|error| error.to_string())?;
    }
    let cwd = if Path::new(cwd).is_dir() { cwd.to_string() } else { home.to_string_lossy().into() };
    let work = async {
        let mut link = Link::open(provider, cwd.clone())?;
        link.hello(provider.protocol).await?;
        if provider.protocol == Protocol::Codex {
            let thread = link.request("thread/read", json!({"threadId": id, "includeTurns": true}), |_| {}).await?;
            let turns = list(&thread["thread"], "turns");
            return Ok(turns.iter().flat_map(|turn| list(turn, "items")).filter_map(codex_entry).collect());
        }
        let mut replay = Replay::new();
        let params = json!({"sessionId": id, "cwd": cwd, "mcpServers": []});
        link.request("session/load", params, |message| replay.add(message)).await?;
        Ok(replay.entries)
    };
    tokio::time::timeout(TIMEOUT, work).await.map_err(|_| format!("{} did not answer in time", provider.name))?
}

struct Replay {
    driver: Box<dyn Driver>,
    entries: Vec<Entry>,
}

impl Replay {
    fn new() -> Self {
        Self { driver: agents::driver(Protocol::Acp, Launch::default()), entries: vec![] }
    }

    fn add(&mut self, message: &Value) {
        let update = &message["params"]["update"];
        if update["sessionUpdate"] == "user_message_chunk" {
            let Some(chunk) = text(&update["content"], "text") else { return };
            match self.entries.last_mut() {
                Some(Entry::User { text }) => text.push_str(&chunk),
                _ => self.entries.push(Entry::User { text: chunk }),
            }
            return;
        }
        let mut out = Output::default();
        self.driver.receive(message.clone(), &mut out);
        self.entries.extend(out.events.into_iter().filter(is_content).map(|event| Entry::Event { event }));
    }
}

fn is_content(event: &AgentEvent) -> bool {
    matches!(event, AgentEvent::Text { .. } | AgentEvent::Thinking { .. } | AgentEvent::Tool { .. })
}

fn title(text: &str) -> String {
    let line = text.trim().lines().next().unwrap_or_default();
    let short: String = line.chars().take(60).collect();
    if short.is_empty() { "Untitled chat".into() } else { short }
}

fn codex_chat(thread: &Value) -> Option<FoundChat> {
    if thread["ephemeral"] == true || thread["parentThreadId"].is_string() {
        return None;
    }
    let preview = text(thread, "preview");
    Some(FoundChat {
        session_id: text(thread, "id")?,
        title: title(&text(thread, "name").or(preview)?),
        cwd: text(thread, "cwd").unwrap_or_default(),
        updated_at: thread["updatedAt"].as_i64().unwrap_or_default() * 1000,
    })
}

fn acp_chat(session: &Value) -> Option<FoundChat> {
    let updated = text(session, "updatedAt").and_then(|time| milliseconds(&time)).unwrap_or_default();
    Some(FoundChat {
        session_id: text(session, "sessionId")?,
        title: title(&text(session, "title").unwrap_or_default()),
        cwd: text(session, "cwd").unwrap_or_default(),
        updated_at: updated,
    })
}

fn codex_entry(item: &Value) -> Option<Entry> {
    let id = text(item, "id").unwrap_or_default();
    let event = match item["type"].as_str()? {
        "userMessage" => {
            let parts: Vec<String> = list(item, "content").iter().filter_map(|part| text(part, "text")).collect();
            return Some(Entry::User { text: parts.join("\n") });
        }
        "agentMessage" => AgentEvent::Text { id, delta: text(item, "text")? },
        "reasoning" => {
            let parts: Vec<&str> =
                list(item, "summary").iter().chain(list(item, "content")).filter_map(Value::as_str).collect();
            AgentEvent::Thinking { id, delta: Some(parts.join("\n")).filter(|text| !text.is_empty())? }
        }
        _ => AgentEvent::Tool { tool: codex::tool(item)? },
    };
    Some(Entry::Event { event })
}

fn milliseconds(time: &str) -> Option<i64> {
    let number = |range: std::ops::Range<usize>| time.get(range)?.parse::<i64>().ok();
    let (year, month, day) = (number(0..4)?, number(5..7)?, number(8..10)?);
    let seconds = number(11..13)? * 3600 + number(14..16)? * 60 + number(17..19)?;
    let shifted = if month <= 2 { year - 1 } else { year };
    let era = shifted.div_euclid(400);
    let of_era = shifted.rem_euclid(400);
    let of_year = (153 * (month + if month > 2 { -3 } else { 9 }) + 2) / 5 + day - 1;
    let days = era * 146_097 + of_era * 365 + of_era / 4 - of_era / 100 + of_year - 719_468;
    Some((days * 86_400 + seconds) * 1000)
}

fn claude_files(folder: &Path) -> Vec<(i64, PathBuf)> {
    let projects = fs::read_dir(folder).into_iter().flatten().flatten();
    let files = projects.flat_map(|project| fs::read_dir(project.path()).into_iter().flatten().flatten());
    let mut files: Vec<(i64, PathBuf)> = files
        .map(|file| file.path())
        .filter(|path| path.extension().is_some_and(|kind| kind == "jsonl"))
        .filter_map(|path| {
            let changed = path.metadata().ok()?.modified().ok()?.duration_since(UNIX_EPOCH).ok()?;
            Some((changed.as_millis() as i64, path))
        })
        .collect();
    files.sort_by_key(|(changed, _)| std::cmp::Reverse(*changed));
    files
}

fn claude_chats(folder: &Path) -> Vec<FoundChat> {
    let files = claude_files(folder).into_iter().take(MAX_CHATS);
    files.filter_map(|(changed, path)| claude_chat(&path, changed)).collect()
}

fn claude_chat(path: &Path, updated_at: i64) -> Option<FoundChat> {
    let lines = BufReader::new(File::open(path).ok()?).lines().take(HEAD_LINES).map_while(Result::ok);
    let (mut named, mut first, mut cwd) = (None, None, None);
    for line in lines.filter(|line| line.contains("custom-title") || line.contains("\"type\":\"user\"")) {
        let Ok(record) = serde_json::from_str::<Value>(&line) else { continue };
        if record["type"] == "custom-title" {
            named = text(&record, "customTitle");
        } else if record["isSidechain"] == true {
            return None;
        } else if let Some(prompt) = claude_prompt(&record) {
            cwd = cwd.or_else(|| text(&record, "cwd"));
            first.get_or_insert(prompt);
        }
        if named.is_some() && first.is_some() {
            break;
        }
    }
    let prompt = first?;
    Some(FoundChat {
        session_id: path.file_stem()?.to_string_lossy().into_owned(),
        title: title(&named.unwrap_or(prompt)),
        cwd: cwd.unwrap_or_default(),
        updated_at,
    })
}

fn claude_prompt(record: &Value) -> Option<String> {
    if record["type"] != "user" || record["isMeta"] == true || record["isSidechain"] == true {
        return None;
    }
    let content = &record["message"]["content"];
    let prompt = match content.as_str() {
        Some(prompt) => prompt.to_string(),
        None => {
            let parts: Vec<String> = list(&record["message"], "content")
                .iter()
                .filter(|part| part["type"] == "text")
                .filter_map(|part| text(part, "text"))
                .collect();
            parts.join("\n")
        }
    };
    let prompt = prompt.trim();
    (!prompt.is_empty() && !prompt.starts_with('<') && !prompt.starts_with("[Request interrupted"))
        .then(|| prompt.into())
}

fn claude_messages(folder: &Path, id: &str) -> Result<Vec<Entry>, String> {
    let (_, path) = claude_files(folder)
        .into_iter()
        .find(|(_, path)| path.file_stem().is_some_and(|name| name == id))
        .ok_or("This chat no longer exists in Claude Code")?;
    let mut driver = Claude::new(Launch::default());
    let mut entries = vec![];
    for line in BufReader::new(File::open(path).map_err(|error| error.to_string())?).lines().map_while(Result::ok) {
        if !line.contains("\"type\":\"user\"") && !line.contains("\"type\":\"assistant\"") {
            continue;
        }
        let Ok(mut record) = serde_json::from_str::<Value>(&line) else { continue };
        if record["isSidechain"] == true {
            continue;
        }
        if let Some(text) = claude_prompt(&record) {
            entries.push(Entry::User { text });
            continue;
        }
        if let Some(thought) = list(&record["message"], "content").iter().find_map(|part| text(part, "thinking")) {
            let id = text(&record, "uuid").unwrap_or_default();
            entries.push(Entry::Event { event: AgentEvent::Thinking { id, delta: thought } });
        }
        if let Some(unique) = text(&record, "uuid") {
            record["message"]["id"] = json!(unique);
        }
        record["tool_use_result"] = record["toolUseResult"].take();
        let mut out = Output::default();
        driver.receive(record, &mut out);
        entries.extend(out.events.into_iter().filter(is_content).map(|event| Entry::Event { event }));
    }
    Ok(entries)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_times() {
        assert_eq!(milliseconds("1970-01-02T00:00:01Z"), Some(86_401_000));
        assert_eq!(milliseconds("2026-12-27T13:16:10.069Z"), Some(1_798_377_370_000));
        assert_eq!(milliseconds("soon"), None);
    }

    #[test]
    fn reads_claude_chats_without_hidden_messages() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join("p")).unwrap();
        let lines = [
            json!({"type": "user", "isMeta": true, "message": {"content": "hidden"}}),
            json!({"type": "user", "cwd": "/work", "uuid": "1", "message": {"content": "Fix it"}}),
            json!({"type": "assistant", "uuid": "2", "message": {"id": "m", "content": [{"type": "text", "text": "Sure"}]}}),
            json!({"type": "assistant", "uuid": "3", "message": {"id": "m", "content": [
                {"type": "tool_use", "id": "t", "name": "Bash", "input": {"command": "ls"}}]}}),
            json!({"type": "user", "uuid": "4", "message": {"content": [{"type": "tool_result", "tool_use_id": "t", "content": "a"}]}}),
        ];
        let text: Vec<String> = lines.iter().map(Value::to_string).collect();
        fs::write(dir.path().join("p/abc.jsonl"), text.join("\n")).unwrap();
        let found = claude_chats(dir.path());
        assert_eq!(
            (found[0].title.as_str(), found[0].cwd.as_str(), found[0].session_id.as_str()),
            ("Fix it", "/work", "abc")
        );
        let entries = claude_messages(dir.path(), "abc").unwrap();
        assert!(matches!(&entries[0], Entry::User { text } if text == "Fix it"));
        assert!(matches!(&entries[1], Entry::Event { event: AgentEvent::Text { delta, .. } } if delta == "Sure"));
        assert_eq!(entries.len(), 4);
        assert!(claude_messages(dir.path(), "../abc").is_err());
    }

    #[test]
    fn joins_replayed_user_chunks() {
        let mut replay = Replay::new();
        for (kind, word) in
            [("user_message_chunk", "Fix "), ("user_message_chunk", "it"), ("agent_message_chunk", "Ok")]
        {
            replay.add(&json!({"method": "session/update", "params": {"update": {
                "sessionUpdate": kind, "content": {"type": "text", "text": word}}}}));
        }
        assert!(matches!(&replay.entries[0], Entry::User { text } if text == "Fix it"));
        assert_eq!(replay.entries.len(), 2);
    }
}
