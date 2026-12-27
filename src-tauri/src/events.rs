//! Provider-neutral event model. Every agent protocol is translated into these types,
//! so the user interface never has to know which agent is running.

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PermissionMode {
    #[default]
    Ask,
    Edits,
    Plan,
    Full,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TurnConfig {
    pub model: Option<String>,
    pub effort: Option<String>,
    pub mode: PermissionMode,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Model {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub efforts: Vec<String>,
    pub default_effort: Option<String>,
    pub context_window: Option<u64>,
    pub is_default: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Limit {
    pub percent: f64,
    pub resets_at: Option<Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServer {
    pub name: String,
    pub status: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ToolKind {
    Edit,
    Command,
    Read,
    Search,
    Web,
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ToolStatus {
    Running,
    Done,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileChange {
    pub path: String,
    pub added: usize,
    pub removed: usize,
    pub diff: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", content = "name", rename_all = "camelCase")]
pub enum Used {
    Skill(String),
    Server(String),
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Tool {
    pub id: String,
    pub kind: ToolKind,
    pub title: String,
    pub status: ToolStatus,
    pub files: Vec<FileChange>,
    pub output: Option<String>,
    pub used: Option<Used>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ChoiceKind {
    Allow,
    AllowAlways,
    Deny,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Choice {
    pub id: String,
    pub label: String,
    pub kind: ChoiceKind,
}

pub fn standard_choices() -> Vec<Choice> {
    [
        ("deny", "No", ChoiceKind::Deny),
        ("allow", "Allow once", ChoiceKind::Allow),
        ("always", "Always allow", ChoiceKind::AllowAlways),
    ]
    .map(|(id, label, kind)| Choice { id: id.into(), label: label.into(), kind })
    .into()
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuestionOption {
    pub label: String,
    pub description: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Question {
    pub id: String,
    pub header: Option<String>,
    pub text: String,
    pub options: Vec<QuestionOption>,
    pub multiple: bool,
    pub secret: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum AccountKind {
    Plan,
    Api,
    Local,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum TurnStatus {
    Completed,
    Interrupted,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum AgentEvent {
    Session {
        session_id: String,
    },
    Catalog {
        models: Vec<Model>,
        modes: Vec<PermissionMode>,
    },
    Text {
        id: String,
        delta: String,
    },
    Thinking {
        id: String,
        delta: String,
    },
    Tool {
        tool: Tool,
    },
    ToolOutput {
        id: String,
        delta: String,
    },
    Permission {
        request_id: String,
        title: String,
        detail: Option<String>,
        tool_id: Option<String>,
        choices: Vec<Choice>,
    },
    Question {
        request_id: String,
        questions: Vec<Question>,
    },
    Account {
        kind: AccountKind,
        label: Option<String>,
    },
    PermissionResolved {
        request_id: String,
    },
    Usage {
        used: u64,
        window: Option<u64>,
    },
    Limits {
        five_hour: Option<Limit>,
        weekly: Option<Limit>,
    },
    Mcp {
        servers: Vec<McpServer>,
    },
    TurnDone {
        status: TurnStatus,
        error: Option<String>,
    },
    Closed {
        error: Option<String>,
    },
}
