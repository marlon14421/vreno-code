//! The driver contract shared by all agent protocols. Drivers are pure state machines:
//! they consume commands and JSON messages and push JSON lines and events into `Output`.

pub mod acp;
pub mod claude;
pub mod codex;

use crate::environment::Environment;
use crate::events::{AgentEvent, TurnConfig};
use crate::extensions::{Selection, Server};
use serde::Deserialize;
use serde_json::Value;
use std::collections::HashMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Protocol {
    Claude,
    Codex,
    Acp,
}

pub type Answers = HashMap<String, Vec<String>>;

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct SkillHint {
    pub name: String,
    pub description: String,
    pub path: String,
}

impl SkillHint {
    pub fn contains(&self, path: &str) -> bool {
        let folder = self.path.replace('\\', "/");
        let folder = folder.trim_end_matches("SKILL.md");
        let path = path.replace('\\', "/");
        !folder.is_empty() && path.starts_with(folder) && !path.contains("..")
    }
}

pub fn skills_prompt(skills: &[SkillHint]) -> String {
    if skills.is_empty() {
        return String::new();
    }
    let list: Vec<String> = skills
        .iter()
        .map(|skill| {
            let short: String = skill.description.chars().take(140).collect();
            format!("- {}: {} ({})", skill.name, short.replace('\n', " "), skill.path)
        })
        .collect();
    format!(
        "\n\nMore skills are available as instruction files. When a task matches one, read its file first and follow it:\n{}",
        list.join("\n")
    )
}

#[derive(Debug, Clone, Default)]
pub struct Launch {
    pub cwd: String,
    pub resume: Option<String>,
    pub config: TurnConfig,
    pub extensions: Selection,
    pub shared_servers: Vec<Server>,
    pub environment: Environment,
    pub skills: Vec<SkillHint>,
    pub stage: bool,
    pub probe: bool,
}

#[derive(Debug, Default)]
pub struct Output {
    pub lines: Vec<Value>,
    pub events: Vec<AgentEvent>,
    pub probe_done: bool,
    pub fatal: Option<String>,
}

impl Output {
    pub fn send(&mut self, line: Value) {
        self.lines.push(line);
    }

    pub fn emit(&mut self, event: AgentEvent) {
        self.events.push(event);
    }
}

pub trait Driver: Send {
    fn open(&mut self, out: &mut Output);
    fn prompt(&mut self, text: String, config: TurnConfig, out: &mut Output);
    fn decide(&mut self, request_id: &str, choice_id: &str, out: &mut Output);
    fn answer(&mut self, _request_id: &str, _answers: Answers, _out: &mut Output) {}
    fn interrupt(&mut self, out: &mut Output);
    fn receive(&mut self, message: Value, out: &mut Output);
}

pub fn driver(protocol: Protocol, launch: Launch) -> Box<dyn Driver> {
    match protocol {
        Protocol::Claude => Box::new(claude::Claude::new(launch)),
        Protocol::Codex => Box::new(codex::Codex::new(launch)),
        Protocol::Acp => Box::new(acp::Acp::new(launch)),
    }
}

pub fn text(value: &Value, key: &str) -> Option<String> {
    value.get(key).and_then(Value::as_str).filter(|s| !s.is_empty()).map(Into::into)
}

pub fn capital(word: &str) -> String {
    let mut letters = word.chars();
    letters.next().map(|first| first.to_uppercase().chain(letters).collect()).unwrap_or_default()
}

pub fn list<'a>(value: &'a Value, key: &str) -> &'a [Value] {
    value.get(key).and_then(Value::as_array).map(Vec::as_slice).unwrap_or_default()
}
