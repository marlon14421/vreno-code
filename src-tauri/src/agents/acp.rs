//! Driver for every agent that speaks the open Agent Client Protocol (ACP), such as
//! Gemini CLI, Qwen Code, OpenCode, Kimi Code, Goose and many others.

use super::{Driver, Launch, Output, list, skills_prompt, text};
use crate::diff;
use crate::events::*;
use crate::extensions::{Server, Transport};
use serde_json::{Value, json};
use std::collections::HashMap;

const MAX_OUTPUT: usize = 20_000;

enum Pending {
    Initialize,
    Session,
    Setting { required: bool },
    Prompt,
}

#[derive(Default)]
struct Options {
    models: Vec<Model>,
    model_option: Option<String>,
    current_model: Option<String>,
    modes: Vec<String>,
    mode_option: Option<String>,
    current_mode: Option<String>,
    effort_option: Option<String>,
    current_effort: Option<String>,
}

pub struct Acp {
    launch: Launch,
    next_id: u64,
    pending: HashMap<u64, Pending>,
    session: Option<String>,
    options: Options,
    queued: Option<(String, TurnConfig)>,
    settings_left: usize,
    replaying: bool,
    running: bool,
    interrupted: bool,
    auto_approve: bool,
    always: Vec<String>,
    hinted: bool,
    tools: HashMap<String, Tool>,
    permissions: HashMap<String, Value>,
    segment: u64,
    last_kind: &'static str,
}

impl Acp {
    pub fn new(launch: Launch) -> Self {
        Self {
            launch,
            next_id: 0,
            pending: HashMap::new(),
            session: None,
            options: Options::default(),
            queued: None,
            settings_left: 0,
            replaying: false,
            running: false,
            interrupted: false,
            auto_approve: false,
            always: vec![],
            hinted: false,
            tools: HashMap::new(),
            permissions: HashMap::new(),
            segment: 0,
            last_kind: "",
        }
    }

    fn request(&mut self, method: &str, params: Value, pending: Pending, out: &mut Output) {
        self.next_id += 1;
        self.pending.insert(self.next_id, pending);
        out.send(json!({"jsonrpc": "2.0", "id": self.next_id, "method": method, "params": params}));
    }

    fn setting(
        &mut self,
        option: Option<String>,
        method: &str,
        key: &str,
        value: &str,
        required: bool,
        out: &mut Output,
    ) {
        let session = self.session.clone();
        self.settings_left += 1;
        match option {
            Some(option) => self.request(
                "session/set_config_option",
                json!({"sessionId": session, "configId": option, "value": value}),
                Pending::Setting { required },
                out,
            ),
            None => self.request(method, json!({"sessionId": session, key: value}), Pending::Setting { required }, out),
        }
    }

    fn apply_config(&mut self, out: &mut Output) {
        let Some((_, config)) = &self.queued else { return };
        let config = config.clone();
        self.auto_approve = config.mode == PermissionMode::Full;
        if let Some(model) = config.model.filter(|model| self.options.current_model.as_ref() != Some(model)) {
            let option = self.options.model_option.clone();
            self.setting(option, "session/set_model", "modelId", &model, true, out);
            self.options.current_model = Some(model);
        }
        if let Some(mode) =
            mode_id(&self.options.modes, config.mode).filter(|m| self.options.current_mode.as_ref() != Some(m))
        {
            let option = self.options.mode_option.clone();
            self.setting(option, "session/set_mode", "modeId", &mode, true, out);
            self.options.current_mode = Some(mode);
        }
        if let (Some(option), Some(effort)) = (self.options.effort_option.clone(), config.effort)
            && self.options.current_effort.as_ref() != Some(&effort)
        {
            self.setting(Some(option), "", "", &effort, false, out);
            self.options.current_effort = Some(effort);
        }
        self.send_when_ready(out);
    }

    fn send_when_ready(&mut self, out: &mut Output) {
        if self.settings_left > 0 || self.session.is_none() {
            return;
        }
        if let Some((mut prompt, _)) = self.queued.take() {
            self.running = true;
            if !self.hinted && self.launch.resume.is_none() {
                prompt.push_str(&skills_prompt(&self.launch.skills));
            }
            self.hinted = true;
            let params = json!({"sessionId": self.session, "prompt": [{"type": "text", "text": prompt}]});
            self.request("session/prompt", params, Pending::Prompt, out);
        }
    }

    fn done(&mut self, status: TurnStatus, error: Option<String>, out: &mut Output) {
        self.running = false;
        self.interrupted = false;
        self.queued = None;
        self.tools.clear();
        out.emit(AgentEvent::TurnDone { status, error });
    }

    fn response(&mut self, message: &Value, out: &mut Output) {
        let Some(pending) = message["id"].as_u64().and_then(|id| self.pending.remove(&id)) else { return };
        let result = &message["result"];
        let error = message.get("error").filter(|e| !e.is_null()).map(|error| {
            text(&error["data"], "details").or_else(|| text(error, "message")).unwrap_or_else(|| "Unknown error".into())
        });
        match (pending, error) {
            (Pending::Initialize, None) => {
                let capabilities = &result["agentCapabilities"];
                let support = &capabilities["mcpCapabilities"];
                let servers: Vec<Value> =
                    self.launch.shared_servers.iter().filter_map(|server| server_config(server, support)).collect();
                let mut params = json!({"cwd": self.launch.cwd, "mcpServers": servers});
                let method = match &self.launch.resume {
                    Some(id) if capabilities["sessionCapabilities"]["resume"].is_object() => {
                        params["sessionId"] = json!(id);
                        "session/resume"
                    }
                    Some(id) if capabilities["loadSession"] == true => {
                        params["sessionId"] = json!(id);
                        self.replaying = true;
                        "session/load"
                    }
                    _ => {
                        self.launch.resume = None;
                        "session/new"
                    }
                };
                self.request(method, params, Pending::Session, out);
            }
            (Pending::Session, None) => {
                self.replaying = false;
                self.session = text(result, "sessionId").or_else(|| self.launch.resume.clone());
                self.options = options(result);
                let current = list(&result["models"], "availableModels")
                    .iter()
                    .find(|model| text(model, "modelId") == self.options.current_model);
                let address = current.and_then(|model| text(&model["_meta"], "baseUrl"));
                if let Some(url) = address.and_then(|address| tauri::Url::parse(&address).ok()) {
                    let local = url.host_str().is_some_and(crate::native::is_local);
                    let kind = if local { AccountKind::Local } else { AccountKind::Api };
                    out.emit(AgentEvent::Account { kind, label: url.host_str().map(Into::into) });
                }
                if let Some(session_id) = self.session.clone() {
                    out.emit(AgentEvent::Session { session_id });
                }
                let mut modes = vec![PermissionMode::Ask];
                for mode in [PermissionMode::Edits, PermissionMode::Plan] {
                    if mode_id(&self.options.modes, mode).is_some() {
                        modes.push(mode);
                    }
                }
                modes.push(PermissionMode::Full);
                out.emit(AgentEvent::Catalog { models: self.options.models.clone(), modes });
                out.probe_done = true;
                self.apply_config(out);
            }
            (Pending::Initialize | Pending::Session, Some(error)) => out.fatal = Some(error),
            (Pending::Setting { required }, error) => {
                self.settings_left -= 1;
                match error {
                    Some(error) if required => {
                        self.options.current_mode = None;
                        self.options.current_model = None;
                        if self.queued.is_some() {
                            self.done(TurnStatus::Failed, Some(format!("The agent rejected a setting: {error}")), out);
                        }
                    }
                    _ => self.send_when_ready(out),
                }
            }
            (Pending::Prompt, None) => {
                if let Some(used) = result["usage"]["totalTokens"].as_u64() {
                    out.emit(AgentEvent::Usage { used, window: self.window() });
                }
                let cancelled = self.interrupted || result["stopReason"] == "cancelled";
                let status = if cancelled { TurnStatus::Interrupted } else { TurnStatus::Completed };
                self.done(status, None, out);
            }
            (Pending::Prompt, Some(error)) if self.interrupted => {
                let _ = error;
                self.done(TurnStatus::Interrupted, None, out);
            }
            (Pending::Prompt, Some(error)) => self.done(TurnStatus::Failed, Some(error), out),
        }
    }

    fn window(&self) -> Option<u64> {
        let current = self.options.current_model.as_ref()?;
        self.options.models.iter().find(|model| &model.id == current)?.context_window
    }

    fn segment(&mut self, kind: &'static str) -> String {
        if self.last_kind != kind {
            self.segment += 1;
            self.last_kind = kind;
        }
        format!("s{}", self.segment)
    }

    fn update(&mut self, update: &Value, out: &mut Output) {
        if self.replaying {
            return;
        }
        match update["sessionUpdate"].as_str() {
            Some("agent_message_chunk") => {
                if let Some(delta) = text(&update["content"], "text") {
                    let id = self.segment("text");
                    out.emit(AgentEvent::Text { id, delta });
                }
            }
            Some("agent_thought_chunk") => {
                if let Some(delta) = text(&update["content"], "text") {
                    let id = self.segment("thinking");
                    out.emit(AgentEvent::Thinking { id, delta });
                }
            }
            Some("tool_call" | "tool_call_update") => {
                self.last_kind = "tool";
                self.tool(update, out);
            }
            Some("usage_update") => {
                if let Some(used) = update["used"].as_u64() {
                    out.emit(AgentEvent::Usage { used, window: update["size"].as_u64() });
                }
            }
            Some("current_mode_update") => self.options.current_mode = text(update, "currentModeId"),
            _ => {}
        }
    }

    fn tool(&mut self, update: &Value, out: &mut Output) -> Option<String> {
        let id = text(update, "toolCallId")?;
        let tool = self.tools.entry(id.clone()).or_insert_with(|| Tool {
            id: id.clone(),
            kind: ToolKind::Other,
            title: "Tool".into(),
            status: ToolStatus::Running,
            files: vec![],
            output: None,
            used: None,
        });
        if let Some(kind) = update["kind"].as_str() {
            tool.kind = match kind {
                "edit" | "delete" | "move" => ToolKind::Edit,
                "execute" => ToolKind::Command,
                "read" => ToolKind::Read,
                "search" => ToolKind::Search,
                "fetch" => ToolKind::Web,
                _ => ToolKind::Other,
            };
        }
        if let Some(title) = text(&update["rawInput"], "command").or_else(|| text(update, "title")) {
            tool.used = server_of(&title).map(Used::Server).or(tool.used.take());
            tool.title = title;
        }
        match update["status"].as_str() {
            Some("completed") => tool.status = ToolStatus::Done,
            Some("failed") => tool.status = ToolStatus::Failed,
            _ => {}
        }
        let mut files = vec![];
        let mut output = vec![];
        for content in list(update, "content") {
            match content["type"].as_str() {
                Some("diff") => files.push(diff::from_texts(
                    content["path"].as_str().unwrap_or_default(),
                    content["oldText"].as_str().unwrap_or_default(),
                    content["newText"].as_str().unwrap_or_default(),
                )),
                Some("content") => output.extend(text(&content["content"], "text")),
                _ => {}
            }
        }
        if !files.is_empty() {
            tool.files = files;
        }
        if !output.is_empty() {
            tool.output = Some(diff::clip(&output.join("\n"), MAX_OUTPUT));
        }
        if tool.status == ToolStatus::Failed {
            tool.files.clear();
        }
        out.emit(AgentEvent::Tool { tool: tool.clone() });
        Some(id)
    }

    fn ask(&mut self, message: &Value, out: &mut Output) {
        let params = &message["params"];
        let tool_id = self.tool(&params["toolCall"], out);
        let option = |kind: &str| {
            let found = list(params, "options").iter().find(|option| option["kind"] == kind);
            found.and_then(|option| text(option, "optionId"))
        };
        let title = text(&params["toolCall"]["rawInput"], "command").or_else(|| text(&params["toolCall"], "title"));
        let ids = json!({"id": message["id"], "title": title, "allow": option("allow_once"),
            "always": option("allow_always").or_else(|| option("allow_once")),
            "deny": option("reject_once").or_else(|| option("reject_always"))});
        let request_id = message["id"].to_string();
        let choice = if ids["allow"].is_null() { "always" } else { "allow" };
        self.permissions.insert(request_id.clone(), ids);
        if self.auto_approve || title.is_some_and(|title| self.always.contains(&title)) {
            self.decide(&request_id, choice, out);
            return;
        }
        let tool = tool_id.as_ref().and_then(|id| self.tools.get(id));
        out.emit(AgentEvent::Permission {
            request_id,
            title: match tool.map(|tool| tool.kind) {
                Some(ToolKind::Command) => "Allow this command?",
                Some(ToolKind::Edit) => "Allow these file changes?",
                _ => "Allow this action?",
            }
            .into(),
            detail: tool.map(|tool| tool.title.clone()),
            tool_id,
            choices: standard_choices(),
        });
    }

    fn cancel_permissions(&mut self, out: &mut Output) {
        for (request_id, ids) in std::mem::take(&mut self.permissions) {
            out.send(json!({"jsonrpc": "2.0", "id": ids["id"], "result": {"outcome": {"outcome": "cancelled"}}}));
            out.emit(AgentEvent::PermissionResolved { request_id });
        }
    }
}

impl Driver for Acp {
    fn open(&mut self, out: &mut Output) {
        let params = json!({"protocolVersion": 1,
            "clientCapabilities": {"fs": {"readTextFile": false, "writeTextFile": false}, "terminal": false},
            "clientInfo": {"name": "vreno-code", "title": "Vreno Code", "version": env!("CARGO_PKG_VERSION")}});
        self.request("initialize", params, Pending::Initialize, out);
    }

    fn prompt(&mut self, text: String, config: TurnConfig, out: &mut Output) {
        self.last_kind = "";
        self.interrupted = false;
        self.queued = Some((text, config));
        if self.session.is_some() {
            self.apply_config(out);
        }
    }

    fn decide(&mut self, request_id: &str, choice_id: &str, out: &mut Output) {
        let Some(ids) = self.permissions.remove(request_id) else { return };
        if choice_id == "always" {
            self.always.extend(text(&ids, "title"));
        }
        let outcome = match text(&ids, choice_id) {
            Some(option) => json!({"outcome": "selected", "optionId": option}),
            None => json!({"outcome": "cancelled"}),
        };
        out.send(json!({"jsonrpc": "2.0", "id": ids["id"], "result": {"outcome": outcome}}));
        out.emit(AgentEvent::PermissionResolved { request_id: request_id.into() });
    }

    fn interrupt(&mut self, out: &mut Output) {
        if self.queued.is_some() {
            self.done(TurnStatus::Interrupted, None, out);
        } else if self.running {
            self.interrupted = true;
            out.send(json!({"jsonrpc": "2.0", "method": "session/cancel", "params": {"sessionId": self.session}}));
            self.cancel_permissions(out);
        }
    }

    fn receive(&mut self, message: Value, out: &mut Output) {
        match (text(&message, "method").as_deref(), message["id"].is_null()) {
            (Some("session/update"), _) => self.update(&message["params"]["update"], out),
            (Some("session/request_permission"), false) => self.ask(&message, out),
            (Some(_), false) => out.send(json!({"jsonrpc": "2.0", "id": message["id"],
                "error": {"code": -32601, "message": "Method not found"}})),
            (Some(_), true) => {}
            (None, _) => self.response(&message, out),
        }
    }
}

fn server_config(server: &Server, support: &Value) -> Option<Value> {
    let pairs = |map: &std::collections::BTreeMap<String, String>| -> Vec<Value> {
        map.iter().map(|(name, value)| json!({"name": name, "value": value})).collect()
    };
    match &server.transport {
        Transport::Stdio { command, args, env } => {
            Some(json!({"name": server.name, "command": command, "args": args, "env": pairs(env)}))
        }
        Transport::Http { url, headers, sse } => {
            let kind = if *sse { "sse" } else { "http" };
            (support[kind] == true)
                .then(|| json!({"type": kind, "name": server.name, "url": url, "headers": pairs(headers)}))
        }
    }
}

fn server_of(title: &str) -> Option<String> {
    if let Some(rest) = title.strip_prefix("mcp__") {
        return rest.split("__").next().map(Into::into);
    }
    let end = title.find(" MCP Server)")?;
    title[..end].rfind('(').map(|start| title[start + 1..end].into())
}

fn mode_id(modes: &[String], mode: PermissionMode) -> Option<String> {
    let names: &[&str] = match mode {
        PermissionMode::Ask => &["default", "ask", "manual", "normal", "build", "code"],
        PermissionMode::Edits => &["autoedit", "acceptedits", "edit"],
        PermissionMode::Plan => &["plan", "readonly"],
        PermissionMode::Full => &["yolo", "bypasspermissions", "fullaccess", "full"],
    };
    let plain = |id: &str| id.rsplit(['#', '/']).next().unwrap_or(id).to_lowercase().replace(['-', '_'], "");
    names.iter().find_map(|name| modes.iter().find(|id| plain(id) == *name)).cloned()
}

fn options(result: &Value) -> Options {
    let mut options = Options::default();
    let models = &result["models"];
    options.current_model = text(models, "currentModelId");
    options.models = list(models, "availableModels")
        .iter()
        .filter_map(|model| {
            let id = text(model, "modelId")?;
            Some(Model {
                name: text(model, "name").unwrap_or_else(|| id.clone()),
                description: text(model, "description"),
                efforts: vec![],
                default_effort: None,
                context_window: model["_meta"]["contextLimit"].as_u64(),
                is_default: options.current_model.as_ref() == Some(&id),
                id,
            })
        })
        .collect();
    let modes = &result["modes"];
    options.current_mode = text(modes, "currentModeId");
    options.modes = list(modes, "availableModes").iter().filter_map(|mode| text(mode, "id")).collect();

    let mut efforts = vec![];
    for option in list(result, "configOptions") {
        let id = text(option, "id");
        let current = text(option, "currentValue");
        let values = flat_values(option);
        match option["category"].as_str() {
            Some("model") => {
                options.model_option = id;
                options.current_model = current;
                if options.models.is_empty() {
                    options.models = values
                        .into_iter()
                        .map(|(id, name, description)| Model {
                            is_default: options.current_model.as_ref() == Some(&id),
                            id,
                            name,
                            description,
                            efforts: vec![],
                            default_effort: None,
                            context_window: None,
                        })
                        .collect();
                }
            }
            Some("mode") => {
                options.mode_option = id;
                options.current_mode = current;
                options.modes = values.into_iter().map(|(id, ..)| id).collect();
            }
            Some("thought_level") => {
                options.effort_option = id;
                options.current_effort = current;
                efforts = values.into_iter().map(|(id, ..)| id).collect();
            }
            _ => {}
        }
    }
    for model in &mut options.models {
        model.efforts = efforts.clone();
        model.default_effort = options.current_effort.clone();
    }
    options
}

fn flat_values(option: &Value) -> Vec<(String, String, Option<String>)> {
    let mut values = vec![];
    for entry in list(option, "options") {
        let group = list(entry, "options");
        for value in if group.is_empty() { std::slice::from_ref(entry) } else { group } {
            if let Some(id) = text(value, "value") {
                values.push((id.clone(), text(value, "name").unwrap_or(id), text(value, "description")));
            }
        }
    }
    values
}

#[cfg(test)]
mod tests {
    use super::*;

    fn open(driver: &mut Acp) -> Output {
        let mut out = Output::default();
        driver.open(&mut out);
        driver.receive(json!({"id": 1, "result": {"agentCapabilities": {"loadSession": true}}}), &mut out);
        driver.receive(
            json!({"id": 2, "result": {"sessionId": "s", "modes": {"currentModeId": "auto",
                "availableModes": [{"id": "plan"}, {"id": "default"}, {"id": "auto-edit"}, {"id": "auto"}, {"id": "yolo"}]}}}),
            &mut out,
        );
        out
    }

    #[test]
    fn sets_safe_mode_before_prompting() {
        let mut driver = Acp::new(Launch::default());
        open(&mut driver);
        let mut out = Output::default();
        driver.prompt("hi".into(), TurnConfig::default(), &mut out);
        assert_eq!(out.lines.len(), 1);
        assert_eq!(out.lines[0]["params"]["modeId"], "default");
        driver.receive(json!({"id": 3, "result": {}}), &mut out);
        assert_eq!(out.lines[1]["method"], "session/prompt");
    }

    #[test]
    fn does_not_prompt_when_mode_is_rejected() {
        let mut driver = Acp::new(Launch::default());
        open(&mut driver);
        let mut out = Output::default();
        driver.prompt("hi".into(), TurnConfig::default(), &mut out);
        driver.receive(json!({"id": 3, "error": {"code": -32000, "message": "no"}}), &mut out);
        assert_eq!(out.lines.len(), 1);
        assert!(matches!(&out.events[0], AgentEvent::TurnDone { status: TurnStatus::Failed, .. }));
    }

    #[test]
    fn hides_history_replay_when_loading() {
        let mut driver = Acp::new(Launch { resume: Some("old".into()), ..Default::default() });
        let mut out = Output::default();
        driver.open(&mut out);
        driver.receive(json!({"id": 1, "result": {"agentCapabilities": {"loadSession": true}}}), &mut out);
        assert_eq!(out.lines[1]["method"], "session/load");
        driver.receive(
            json!({"method": "session/update", "params": {"update": {
            "sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "old"}}}}),
            &mut out,
        );
        assert!(out.events.is_empty());
        driver.receive(json!({"id": 2, "result": {}}), &mut out);
        assert_eq!(out.events[0], AgentEvent::Session { session_id: "old".into() });
    }

    #[test]
    fn full_access_approves_automatically() {
        let mut driver = Acp::new(Launch::default());
        driver.auto_approve = true;
        let mut out = Output::default();
        driver.receive(json!({"id": 7, "method": "session/request_permission", "params": {
            "toolCall": {"toolCallId": "t", "kind": "execute", "title": "ls"},
            "options": [{"optionId": "no", "name": "No", "kind": "reject_once"}, {"optionId": "ok", "name": "Yes", "kind": "allow_once"}]}}), &mut out);
        assert_eq!(out.lines[0]["result"]["outcome"]["optionId"], "ok");
    }

    #[test]
    fn remembers_always_allowed_actions() {
        let mut driver = Acp::new(Launch::default());
        let ask = |id: u64| {
            json!({"id": id, "method": "session/request_permission", "params": {
            "toolCall": {"toolCallId": "t", "kind": "execute", "title": "ls"},
            "options": [{"optionId": "ok", "name": "Yes", "kind": "allow_once"}]}})
        };
        let mut out = Output::default();
        driver.receive(ask(1), &mut out);
        assert!(out.lines.is_empty());
        driver.decide("1", "always", &mut out);
        driver.receive(ask(2), &mut out);
        assert_eq!(out.lines[1]["result"]["outcome"]["optionId"], "ok");
    }

    #[test]
    fn reads_server_names_from_titles() {
        assert_eq!(server_of("find (docs MCP Server): x"), Some("docs".into()));
        assert_eq!(server_of("mcp__docs__find"), Some("docs".into()));
        assert_eq!(server_of("ls (all)"), None);
    }

    #[test]
    fn merges_partial_tool_updates() {
        let mut driver = Acp::new(Launch::default());
        let mut out = Output::default();
        for update in [
            json!({"sessionUpdate": "tool_call", "toolCallId": "t", "kind": "edit", "title": "Edit a.rs"}),
            json!({"sessionUpdate": "tool_call_update", "toolCallId": "t", "status": "completed",
                "content": [{"type": "diff", "path": "a.rs", "oldText": "a\n", "newText": "b\n"}]}),
        ] {
            driver.receive(json!({"method": "session/update", "params": {"update": update}}), &mut out);
        }
        let AgentEvent::Tool { tool } = out.events.last().unwrap() else { panic!("expected a tool") };
        assert_eq!((tool.kind, tool.status, tool.files[0].added), (ToolKind::Edit, ToolStatus::Done, 1));
        assert_eq!(tool.title, "Edit a.rs");
    }
}
