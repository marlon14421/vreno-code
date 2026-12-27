//! Driver for Codex. Talks JSON-RPC to `codex app-server`, the interface Codex offers
//! for rich clients. Server requests and client requests use separate id spaces.

use super::{Answers, Driver, Launch, Output, capital, list, skills_prompt, text};
use crate::diff;
use crate::events::*;
use crate::extensions::Transport;
use serde_json::{Value, json};
use std::collections::HashMap;

const MAX_OUTPUT: usize = 20_000;

enum Pending {
    Initialize,
    Models,
    Limits,
    Account,
    Provider,
    Mcp,
    Thread,
    Turn,
    Other,
}

struct Ask {
    id: Value,
    server_tool: bool,
    question: bool,
}

pub struct Codex {
    launch: Launch,
    next_id: u64,
    pending: HashMap<u64, Pending>,
    thread: Option<String>,
    turn: Option<String>,
    queued: Option<(String, TurnConfig)>,
    permissions: HashMap<String, Ask>,
    error: Option<String>,
    config: TurnConfig,
    open_questions: HashMap<String, Vec<String>>,
    waits_for_answer: bool,
}

impl Codex {
    pub fn new(launch: Launch) -> Self {
        Self {
            launch,
            next_id: 0,
            pending: HashMap::new(),
            thread: None,
            turn: None,
            queued: None,
            permissions: HashMap::new(),
            error: None,
            config: TurnConfig::default(),
            open_questions: HashMap::new(),
            waits_for_answer: false,
        }
    }

    fn request(&mut self, method: &str, params: Value, pending: Pending, out: &mut Output) {
        self.next_id += 1;
        self.pending.insert(self.next_id, pending);
        out.send(json!({"id": self.next_id, "method": method, "params": params}));
    }

    fn start_turn(&mut self, input: String, config: TurnConfig, out: &mut Output) {
        let Some(thread) = self.thread.clone() else {
            self.queued = Some((input, config));
            return;
        };
        self.config = config.clone();
        let (approval, sandbox) = match config.mode {
            PermissionMode::Ask => ("untrusted", workspace_write()),
            PermissionMode::Edits => ("on-request", workspace_write()),
            PermissionMode::Plan => ("never", json!({"type": "readOnly", "networkAccess": false})),
            PermissionMode::Full => ("never", json!({"type": "dangerFullAccess"})),
        };
        self.request(
            "turn/start",
            json!({"threadId": thread, "input": [{"type": "text", "text": input}], "model": config.model,
                "effort": config.effort, "approvalPolicy": approval, "sandboxPolicy": sandbox}),
            Pending::Turn,
            out,
        );
    }

    fn ask_beside(&mut self, item: &Value, out: &mut Output) {
        let Some(id) = text(item, "id") else { return };
        if let Some(delta) = text(item, "text") {
            out.emit(AgentEvent::Text { id: id.clone(), delta });
        }
        let questions: Vec<Question> = list(item, "questions")
            .iter()
            .filter_map(|question| {
                let title = text(question, "title").or_else(|| text(question, "question"))?;
                let options = list(question, "options").iter().filter_map(|option| {
                    let label = option.as_str().map(Into::into).or_else(|| text(option, "label"))?;
                    Some(QuestionOption { label, description: text(option, "description") })
                });
                Some(Question {
                    id: title.clone(),
                    header: None,
                    options: options.collect(),
                    text: title,
                    multiple: false,
                    secret: false,
                })
            })
            .collect();
        self.open_questions.insert(id.clone(), questions.iter().map(|question| question.id.clone()).collect());
        out.emit(AgentEvent::Question { request_id: id, questions });
    }

    fn close_questions(&mut self, out: &mut Output) {
        for request_id in std::mem::take(&mut self.open_questions).into_keys() {
            out.emit(AgentEvent::PermissionResolved { request_id });
        }
        self.waits_for_answer = false;
    }

    fn response(&mut self, message: &Value, out: &mut Output) {
        let Some(pending) = message["id"].as_u64().and_then(|id| self.pending.remove(&id)) else { return };
        let result = &message["result"];
        if let Some(error) = text(&message["error"], "message") {
            match pending {
                Pending::Initialize | Pending::Thread | Pending::Models => out.fatal = Some(error),
                Pending::Turn => out.emit(AgentEvent::TurnDone { status: TurnStatus::Failed, error: Some(error) }),
                Pending::Mcp => out.probe_done = true,
                _ => {}
            }
            return;
        }
        match pending {
            Pending::Initialize => {
                out.send(json!({"method": "initialized"}));
                if self.launch.probe {
                    self.request("model/list", json!({}), Pending::Models, out);
                    self.request("account/read", json!({}), Pending::Account, out);
                    self.request("account/rateLimits/read", json!({}), Pending::Limits, out);
                    self.request("mcpServerStatus/list", json!({}), Pending::Mcp, out);
                    return;
                }
                let cwd = self.launch.cwd.clone();
                let config = overrides(&self.launch);
                let hint = Some(skills_prompt(&self.launch.skills)).filter(|hint| !hint.is_empty());
                match self.launch.resume.clone() {
                    Some(id) => self.request(
                        "thread/resume",
                        json!({"threadId": id, "cwd": cwd, "excludeTurns": true, "config": config, "developerInstructions": hint}),
                        Pending::Thread,
                        out,
                    ),
                    None => self.request("thread/start", json!({"cwd": cwd, "config": config, "developerInstructions": hint}), Pending::Thread, out),
                }
            }
            Pending::Models => out.emit(AgentEvent::Catalog {
                models: list(result, "data").iter().filter_map(model).collect(),
                modes: vec![PermissionMode::Ask, PermissionMode::Edits, PermissionMode::Plan, PermissionMode::Full],
            }),
            Pending::Account => match result["account"]["type"].as_str() {
                Some("chatgpt") => {
                    let plan = text(&result["account"], "planType").map(|plan| format!("ChatGPT {}", capital(&plan)));
                    out.emit(AgentEvent::Account { kind: AccountKind::Plan, label: plan });
                }
                Some(_) => out.emit(AgentEvent::Account { kind: AccountKind::Api, label: None }),
                None => self.request("config/read", json!({}), Pending::Provider, out),
            },
            Pending::Provider => {
                let config = &result["config"];
                let name = text(config, "model_provider").unwrap_or_default();
                let provider = &config["model_providers"][&name];
                let host = text(provider, "base_url").and_then(|url| tauri::Url::parse(&url).ok());
                let local = host.and_then(|url| url.host_str().map(crate::native::is_local)).unwrap_or(false);
                let kind = if local { AccountKind::Local } else { AccountKind::Api };
                out.emit(AgentEvent::Account {
                    kind,
                    label: text(provider, "name").or(Some(name)).filter(|n| !n.is_empty()),
                });
            }
            Pending::Limits => limits(&result["rateLimits"], out),
            Pending::Mcp => {
                let servers = list(result, "data")
                    .iter()
                    .filter_map(|server| {
                        let failed = server["toolsError"].is_string();
                        Some(McpServer {
                            name: text(server, "name")?,
                            status: if failed { "failed" } else { "connected" }.into(),
                        })
                    })
                    .collect();
                out.emit(AgentEvent::Mcp { servers });
                out.probe_done = true;
            }
            Pending::Thread => {
                if let Some(id) = text(&result["thread"], "id") {
                    self.thread = Some(id.clone());
                    out.emit(AgentEvent::Session { session_id: id });
                }
                if let Some((input, config)) = self.queued.take() {
                    self.start_turn(input, config, out);
                }
            }
            Pending::Turn => self.turn = text(&result["turn"], "id"),
            Pending::Other => {}
        }
    }

    fn server_request(&mut self, method: &str, message: &Value, out: &mut Output) {
        let params = &message["params"];
        if method == "item/tool/requestUserInput" {
            let request_id = message["id"].to_string();
            let questions = list(params, "questions").iter().filter_map(question).collect();
            self.permissions
                .insert(request_id.clone(), Ask { id: message["id"].clone(), server_tool: false, question: true });
            out.emit(AgentEvent::Question { request_id, questions });
            return;
        }
        let server_tool = method == "mcpServer/elicitation/request";
        let (title, detail) = match method {
            "mcpServer/elicitation/request" if params["_meta"]["codex_approval_kind"] == "mcp_tool_call" => {
                let arguments = &params["_meta"]["tool_params"];
                let shown = arguments.as_object().is_some_and(|map| !map.is_empty()).then(|| arguments.to_string());
                let name = |value: &Value, key: &str| text(value, key).unwrap_or_default();
                let tool = format!("{}: {}", name(params, "serverName"), name(&params["_meta"], "tool_name"));
                ("Allow this MCP tool?", Some(shown.map_or(tool.clone(), |shown| format!("{tool}\n{shown}"))))
            }
            "mcpServer/elicitation/request" => {
                let result = json!({"action": "decline", "content": null, "_meta": null});
                out.send(json!({"id": message["id"], "result": result}));
                return;
            }
            "item/commandExecution/requestApproval" => (
                "Allow this command?",
                list(params, "commandActions")
                    .first()
                    .and_then(|a| text(a, "command"))
                    .or_else(|| text(params, "command")),
            ),
            "item/fileChange/requestApproval" => ("Allow these file changes?", text(params, "reason")),
            _ => {
                out.send(
                    json!({"id": message["id"], "error": {"code": -32601, "message": "Not supported by Vreno Code"}}),
                );
                return;
            }
        };
        let request_id = message["id"].to_string();
        self.permissions.insert(request_id.clone(), Ask { id: message["id"].clone(), server_tool, question: false });
        out.emit(AgentEvent::Permission {
            request_id,
            title: title.into(),
            detail,
            tool_id: text(params, "itemId"),
            choices: standard_choices(),
        });
    }

    fn notification(&mut self, method: &str, params: &Value, out: &mut Output) {
        if method == "serverRequest/resolved" {
            let request_id = params["requestId"].to_string();
            if self.permissions.remove(&request_id).is_some() {
                out.emit(AgentEvent::PermissionResolved { request_id });
            }
            return;
        }
        if params["threadId"].is_string() && params["threadId"].as_str() != self.thread.as_deref() {
            return;
        }
        let item_id = || text(params, "itemId").unwrap_or_default();
        match method {
            "turn/started" => self.turn = text(&params["turn"], "id"),
            "item/agentMessage/delta" => {
                if let Some(delta) = text(params, "delta") {
                    out.emit(AgentEvent::Text { id: item_id(), delta });
                }
            }
            "item/reasoning/textDelta" | "item/reasoning/summaryTextDelta" => {
                if let Some(delta) = text(params, "delta") {
                    out.emit(AgentEvent::Thinking { id: item_id(), delta });
                }
            }
            "item/commandExecution/outputDelta" => {
                if let Some(delta) = text(params, "delta") {
                    out.emit(AgentEvent::ToolOutput { id: item_id(), delta });
                }
            }
            "item/started" if !list(&params["item"], "questions").is_empty() => self.ask_beside(&params["item"], out),
            "item/started" | "item/completed" => {
                if let Some(tool) = tool(&params["item"]) {
                    out.emit(AgentEvent::Tool { tool });
                }
            }
            "thread/tokenUsage/updated" => {
                let usage = &params["tokenUsage"];
                if let Some(used) = usage["last"]["totalTokens"].as_u64() {
                    out.emit(AgentEvent::Usage { used, window: usage["modelContextWindow"].as_u64() });
                }
            }
            "account/rateLimits/updated" => limits(&params["rateLimits"], out),
            "error" if params["willRetry"] != true => self.error = text(&params["error"], "message"),
            "turn/completed" => {
                let turn = &params["turn"];
                self.turn = None;
                if turn["status"] == "completed" && !self.open_questions.is_empty() {
                    self.waits_for_answer = true;
                    return;
                }
                self.close_questions(out);
                let status = match turn["status"].as_str() {
                    Some("completed") => TurnStatus::Completed,
                    Some("interrupted") => TurnStatus::Interrupted,
                    _ => TurnStatus::Failed,
                };
                let last = self.error.take();
                let error = (status == TurnStatus::Failed).then(|| {
                    text(&turn["error"], "message").or(last).unwrap_or_else(|| "Codex stopped with an error".into())
                });
                self.turn = None;
                out.emit(AgentEvent::TurnDone { status, error });
            }
            _ => {}
        }
    }
}

impl Driver for Codex {
    fn open(&mut self, out: &mut Output) {
        let client = json!({"name": "vreno_code", "title": "Vreno Code", "version": env!("CARGO_PKG_VERSION")});
        self.request("initialize", json!({"clientInfo": client}), Pending::Initialize, out);
    }

    fn prompt(&mut self, text: String, config: TurnConfig, out: &mut Output) {
        self.start_turn(text, config, out);
    }

    fn decide(&mut self, request_id: &str, choice_id: &str, out: &mut Output) {
        let Some(ask) = self.permissions.remove(request_id) else { return };
        if ask.question {
            self.permissions.insert(request_id.into(), ask);
            return self.answer(request_id, Answers::default(), out);
        }
        let result = match (ask.server_tool, choice_id) {
            (false, "allow") => json!({"decision": "accept"}),
            (false, "always") => json!({"decision": "acceptForSession"}),
            (false, _) => json!({"decision": "decline"}),
            (true, "allow") => json!({"action": "accept", "content": {}, "_meta": null}),
            (true, "always") => json!({"action": "accept", "content": {}, "_meta": {"persist": "session"}}),
            (true, _) => json!({"action": "decline", "content": null, "_meta": null}),
        };
        out.send(json!({"id": ask.id, "result": result}));
        out.emit(AgentEvent::PermissionResolved { request_id: request_id.into() });
    }

    fn answer(&mut self, request_id: &str, mut answers: Answers, out: &mut Output) {
        if let Some(titles) = self.open_questions.remove(request_id) {
            let lines: Vec<String> = titles
                .iter()
                .map(|title| {
                    let given = answers.remove(title).unwrap_or_default().join(", ");
                    format!("{title} {}", if given.is_empty() { "Decide yourself." } else { &given })
                })
                .collect();
            out.emit(AgentEvent::PermissionResolved { request_id: request_id.into() });
            let reply = lines.join("\n");
            if let (Some(thread), Some(turn)) = (&self.thread, &self.turn) {
                let params = json!({"threadId": thread, "expectedTurnId": turn,
                    "input": [{"type": "text", "text": reply}]});
                self.request("turn/steer", params, Pending::Other, out);
            } else {
                self.waits_for_answer = false;
                self.start_turn(reply, self.config.clone(), out);
            }
            return;
        }
        let Some(ask) = self.permissions.remove(request_id) else { return };
        let answers: serde_json::Map<String, Value> =
            answers.into_iter().map(|(id, values)| (id, json!({"answers": values}))).collect();
        out.send(json!({"id": ask.id, "result": {"answers": answers}}));
        out.emit(AgentEvent::PermissionResolved { request_id: request_id.into() });
    }

    fn interrupt(&mut self, out: &mut Output) {
        if self.queued.take().is_some() {
            out.emit(AgentEvent::TurnDone { status: TurnStatus::Interrupted, error: None });
            return;
        }
        if self.waits_for_answer {
            self.close_questions(out);
            out.emit(AgentEvent::TurnDone { status: TurnStatus::Interrupted, error: None });
            return;
        }
        let pending: Vec<String> = self.permissions.keys().cloned().collect();
        for request_id in pending {
            self.decide(&request_id, "deny", out);
        }
        if let (Some(thread), Some(turn)) = (self.thread.clone(), self.turn.clone()) {
            self.request("turn/interrupt", json!({"threadId": thread, "turnId": turn}), Pending::Other, out);
        }
    }

    fn receive(&mut self, message: Value, out: &mut Output) {
        match text(&message, "method") {
            Some(method) if !message["id"].is_null() => self.server_request(&method, &message, out),
            Some(method) => self.notification(&method, &message["params"], out),
            None => self.response(&message, out),
        }
    }
}

fn question(value: &Value) -> Option<Question> {
    Some(Question {
        id: text(value, "id")?,
        header: text(value, "header"),
        text: text(value, "question")?,
        options: list(value, "options")
            .iter()
            .filter_map(|option| {
                Some(QuestionOption { label: text(option, "label")?, description: text(option, "description") })
            })
            .collect(),
        multiple: false,
        secret: value["isSecret"] == true,
    })
}

fn overrides(launch: &Launch) -> Value {
    let mut config = serde_json::Map::new();
    config.insert("features".into(), json!({"default_mode_request_user_input": true}));
    let extensions = &launch.extensions;
    if !extensions.disabled_skills.is_empty() {
        let skills: Vec<Value> =
            extensions.disabled_skills.iter().map(|skill| json!({"path": skill.path, "enabled": false})).collect();
        config.insert("skills".into(), json!({"config": skills}));
    }
    if !extensions.disabled_plugins.is_empty() {
        let plugins: serde_json::Map<String, Value> =
            extensions.disabled_plugins.iter().map(|id| (id.clone(), json!({"enabled": false}))).collect();
        config.insert("plugins".into(), plugins.into());
    }
    let mut servers = serde_json::Map::new();
    for name in &extensions.disabled_servers {
        servers.insert(name.clone(), json!({"enabled": false}));
    }
    for server in &launch.shared_servers {
        let settings = match &server.transport {
            Transport::Stdio { command, args, env } => json!({"command": command, "args": args, "env": env}),
            Transport::Http { url, headers, .. } => json!({"url": url, "http_headers": headers}),
        };
        servers.insert(server.name.clone(), settings);
    }
    if !servers.is_empty() {
        config.insert("mcp_servers".into(), servers.into());
    }
    config.into()
}

fn workspace_write() -> Value {
    json!({"type": "workspaceWrite", "writableRoots": [], "networkAccess": false,
        "excludeTmpdirEnvVar": false, "excludeSlashTmp": false})
}

fn model(value: &Value) -> Option<Model> {
    if value["hidden"] == true {
        return None;
    }
    let id = text(value, "model").or_else(|| text(value, "id"))?;
    Some(Model {
        name: text(value, "displayName").unwrap_or_else(|| id.clone()),
        id,
        description: text(value, "description"),
        efforts: list(value, "supportedReasoningEfforts").iter().filter_map(|e| text(e, "reasoningEffort")).collect(),
        default_effort: text(value, "defaultReasoningEffort"),
        context_window: None,
        is_default: value["isDefault"] == true,
    })
}

fn limits(value: &Value, out: &mut Output) {
    let window = |minutes: std::ops::Range<u64>| {
        [&value["primary"], &value["secondary"]].into_iter().find_map(|limit| {
            minutes.contains(&limit["windowDurationMins"].as_u64()?).then_some(())?;
            Some(Limit { percent: limit["usedPercent"].as_f64()?, resets_at: limit.get("resetsAt").cloned() })
        })
    };
    let (five_hour, weekly) = (window(1..1440), window(1440..u64::MAX));
    if five_hour.is_some() || weekly.is_some() {
        out.emit(AgentEvent::Limits { five_hour, weekly });
    }
}

pub fn tool(item: &Value) -> Option<Tool> {
    let mut files = vec![];
    let mut output = None;
    let mut used = None;
    let (kind, title) = match item["type"].as_str()? {
        "commandExecution" => {
            output = text(item, "aggregatedOutput").map(|o| diff::clip(&o, MAX_OUTPUT));
            let actions: Vec<String> = list(item, "commandActions").iter().filter_map(|a| text(a, "command")).collect();
            let command = if actions.is_empty() { text(item, "command")? } else { actions.join(" && ") };
            (ToolKind::Command, command)
        }
        "fileChange" => {
            files = list(item, "changes").iter().filter_map(file_change).collect();
            (ToolKind::Edit, files.iter().map(|f| f.path.as_str()).collect::<Vec<_>>().join(", "))
        }
        "mcpToolCall" => {
            let parts: Vec<String> =
                list(&item["result"], "content").iter().filter_map(|part| text(part, "text")).collect();
            output = text(&item["error"], "message")
                .or_else(|| (!parts.is_empty()).then(|| diff::clip(&parts.join("\n"), MAX_OUTPUT)));
            used = text(item, "server").map(Used::Server);
            (ToolKind::Other, format!("{}: {}", text(item, "server")?, text(item, "tool")?))
        }
        "dynamicToolCall" => (ToolKind::Other, text(item, "tool")?),
        "webSearch" => (ToolKind::Web, text(item, "query").unwrap_or_else(|| "Web search".into())),
        "imageView" => (ToolKind::Read, text(item, "path")?),
        "contextCompaction" => (ToolKind::Other, "Compacted the conversation".into()),
        _ => return None,
    };
    let done = !item["completedAtMs"].is_null();
    let status = match item["status"].as_str() {
        Some("failed" | "declined") => ToolStatus::Failed,
        Some("inProgress") => ToolStatus::Running,
        Some(_) => ToolStatus::Done,
        None if done => ToolStatus::Done,
        None => ToolStatus::Running,
    };
    if status == ToolStatus::Failed {
        files.clear();
    }
    Some(Tool { id: text(item, "id")?, kind, title, status, files, output, used })
}

fn file_change(change: &Value) -> Option<FileChange> {
    let path = text(change, "path")?;
    let body = change["diff"].as_str().unwrap_or_default();
    Some(match change["kind"]["type"].as_str() {
        Some("add") => diff::from_texts(&path, "", body),
        Some("delete") => diff::from_texts(&path, body, ""),
        _ => diff::from_unified(&path, body),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ready() -> Codex {
        let mut driver = Codex::new(Launch { cwd: "/tmp".into(), ..Default::default() });
        let mut out = Output::default();
        driver.open(&mut out);
        driver.receive(json!({"id": 1, "result": {}}), &mut out);
        driver.receive(json!({"id": 2, "result": {"thread": {"id": "main"}}}), &mut out);
        driver
    }

    #[test]
    fn queues_prompt_until_thread_exists() {
        let mut driver = Codex::new(Launch::default());
        let mut out = Output::default();
        driver.open(&mut out);
        driver.prompt("hello".into(), TurnConfig::default(), &mut out);
        assert_eq!(out.lines.len(), 1);
        driver.receive(json!({"id": 1, "result": {}}), &mut out);
        driver.receive(json!({"id": 2, "result": {"thread": {"id": "t"}}}), &mut out);
        let turn = out.lines.last().unwrap();
        assert_eq!(turn["method"], "turn/start");
        assert_eq!(turn["params"]["approvalPolicy"], "untrusted");
    }

    #[test]
    fn server_request_ids_do_not_clash_with_responses() {
        let mut driver = ready();
        let mut out = Output::default();
        driver.prompt("hi".into(), TurnConfig::default(), &mut out);
        driver.receive(
            json!({"id": 3, "method": "item/fileChange/requestApproval", "params": {"itemId": "f"}}),
            &mut out,
        );
        assert!(matches!(&out.events[0], AgentEvent::Permission { request_id, .. } if request_id == "3"));
        driver.decide("3", "allow", &mut out);
        assert_eq!(out.lines.last().unwrap(), &json!({"id": 3, "result": {"decision": "accept"}}));
        assert!(driver.pending.contains_key(&3));
    }

    #[test]
    fn ignores_other_threads() {
        let mut driver = ready();
        let mut out = Output::default();
        driver.receive(
            json!({"method": "item/agentMessage/delta", "params": {"threadId": "sub", "itemId": "a", "delta": "x"}}),
            &mut out,
        );
        driver.receive(
            json!({"method": "item/agentMessage/delta", "params": {"threadId": "main", "itemId": "a", "delta": "y"}}),
            &mut out,
        );
        assert_eq!(out.events, [AgentEvent::Text { id: "a".into(), delta: "y".into() }]);
    }

    #[test]
    fn new_file_counts_added_lines() {
        let change = file_change(&json!({"path": "a", "kind": {"type": "add"}, "diff": "one\ntwo\n"})).unwrap();
        assert_eq!((change.added, change.removed), (2, 0));
    }

    #[test]
    fn maps_limits_by_window_length() {
        let mut out = Output::default();
        limits(&json!({"primary": {"usedPercent": 5, "windowDurationMins": 10080}, "secondary": null}), &mut out);
        assert!(matches!(&out.events[0], AgentEvent::Limits { five_hour: None, weekly: Some(l) } if l.percent == 5.0));
    }

    #[test]
    fn asks_before_calling_a_server_tool() {
        let mut driver = ready();
        let mut out = Output::default();
        let request = json!({"id": 5, "method": "mcpServer/elicitation/request", "params": {"serverName": "docs",
            "_meta": {"codex_approval_kind": "mcp_tool_call", "tool_name": "find", "tool_params": {"q": "x"}}}});
        driver.receive(request.clone(), &mut out);
        assert!(
            matches!(&out.events[0], AgentEvent::Permission { detail: Some(d), .. } if d == "docs: find\n{\"q\":\"x\"}")
        );
        driver.decide("5", "always", &mut out);
        assert_eq!(out.lines[0]["result"]["_meta"]["persist"], "session");
        driver.receive(request, &mut out);
        driver.decide("5", "deny", &mut out);
        assert_eq!(out.lines[1]["result"]["action"], "decline");
    }

    #[test]
    fn keeps_the_turn_open_for_questions_asked_beside_the_work() {
        let mut driver = ready();
        let mut out = Output::default();
        driver.prompt("hi".into(), TurnConfig::default(), &mut out);
        driver
            .receive(json!({"method": "turn/started", "params": {"threadId": "main", "turn": {"id": "1"}}}), &mut out);
        let item = json!({"type": "agentMessage", "id": "q", "text": "Which?", "questions": [{"title": "Which?", "options": ["A", "B"]}]});
        driver.receive(json!({"method": "item/started", "params": {"threadId": "main", "item": item}}), &mut out);
        assert!(
            matches!(out.events.last(), Some(AgentEvent::Question { questions, .. }) if questions[0].options.len() == 2)
        );
        let done = json!({"method": "turn/completed", "params": {"threadId": "main", "turn": {"status": "completed"}}});
        driver.receive(done.clone(), &mut out);
        assert!(!out.events.iter().any(|event| matches!(event, AgentEvent::TurnDone { .. })));
        driver.answer("q", [("Which?".into(), vec!["B".into()])].into(), &mut out);
        let next = out.lines.last().unwrap();
        assert_eq!(
            (next["method"].as_str(), next["params"]["input"][0]["text"].as_str()),
            (Some("turn/start"), Some("Which? B"))
        );
        driver.receive(done, &mut out);
        assert!(matches!(out.events.last(), Some(AgentEvent::TurnDone { status: TurnStatus::Completed, .. })));
    }

    #[test]
    fn answers_questions_by_id() {
        let mut driver = ready();
        let mut out = Output::default();
        driver.receive(
            json!({"id": 8, "method": "item/tool/requestUserInput", "params": {"questions": [
            {"id": "db", "header": "DB", "question": "Which?", "options": [{"label": "A", "description": "x"}]}]}}),
            &mut out,
        );
        assert!(matches!(&out.events[0], AgentEvent::Question { questions, .. } if questions[0].id == "db"));
        driver.answer("8", [("db".into(), vec!["A".into()])].into(), &mut out);
        assert_eq!(out.lines[0], json!({"id": 8, "result": {"answers": {"db": {"answers": ["A"]}}}}));
    }

    #[test]
    fn declines_other_server_questions() {
        let mut driver = ready();
        let mut out = Output::default();
        driver
            .receive(json!({"id": 6, "method": "mcpServer/elicitation/request", "params": {"mode": "url"}}), &mut out);
        assert_eq!(out.lines[0]["result"]["action"], "decline");
        assert!(out.events.is_empty());
    }

    #[test]
    fn rejects_unknown_server_requests() {
        let mut driver = ready();
        let mut out = Output::default();
        driver.receive(json!({"id": 9, "method": "item/tool/call", "params": {}}), &mut out);
        assert_eq!(out.lines[0]["error"]["code"], -32601);
    }
}
