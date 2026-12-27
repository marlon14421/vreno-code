//! Driver for Claude Code. Runs the unmodified `claude` program in streaming JSON mode
//! and answers its permission requests. Sign-in stays entirely inside Claude Code.

use super::{Answers, Driver, Launch, Output, capital, list, skills_prompt, text};
use crate::diff;
use crate::events::*;
use crate::extensions::{Server, Transport};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};

const MAX_OUTPUT: usize = 20_000;

pub struct Claude {
    launch: Launch,
    message_id: String,
    streamed: HashSet<String>,
    tools: HashMap<String, Tool>,
    permissions: HashMap<String, Value>,
    always: Vec<(Value, Value)>,
    interrupted: bool,
    used: u64,
}

impl Claude {
    pub fn new(launch: Launch) -> Self {
        Self {
            launch,
            message_id: String::new(),
            streamed: HashSet::new(),
            tools: HashMap::new(),
            permissions: HashMap::new(),
            always: vec![],
            interrupted: false,
            used: 0,
        }
    }

    pub fn args(launch: &Launch) -> Vec<String> {
        let mut args: Vec<String> = [
            "-p",
            "--input-format",
            "stream-json",
            "--output-format",
            "stream-json",
            "--verbose",
            "--include-partial-messages",
            "--permission-prompt-tool",
            "stdio",
        ]
        .map(String::from)
        .into();
        let extensions = &launch.extensions;
        let mut blocked: Vec<String> =
            extensions.disabled_skills.iter().map(|skill| format!("Skill({})", skill.name)).collect();
        blocked.extend(extensions.disabled_servers.iter().map(|name| format!("mcp__{}", tool_name(name))));
        if launch.stage {
            blocked.push("ExitPlanMode".into());
        }
        if !blocked.is_empty() {
            args.push("--disallowedTools".into());
            args.extend(blocked);
        }
        let mut settings = serde_json::Map::new();
        if !extensions.disabled_plugins.is_empty() {
            let plugins = extensions.disabled_plugins.iter().map(|id| (id.clone(), json!(false)));
            settings.insert("enabledPlugins".into(), Value::Object(plugins.collect()));
        }
        if !extensions.disabled_skills.is_empty() {
            let skills = extensions.disabled_skills.iter().map(|skill| (skill.name.clone(), json!("off")));
            settings.insert("skillOverrides".into(), Value::Object(skills.collect()));
        }
        if !settings.is_empty() {
            args.push("--settings".into());
            args.push(Value::Object(settings).to_string());
        }
        args.push("--permission-mode".into());
        args.push(
            match launch.config.mode {
                PermissionMode::Ask => "manual",
                PermissionMode::Edits => "acceptEdits",
                PermissionMode::Plan => "plan",
                PermissionMode::Full => "bypassPermissions",
            }
            .into(),
        );
        for (flag, value) in
            [("--model", &launch.config.model), ("--effort", &launch.config.effort), ("--resume", &launch.resume)]
        {
            if let Some(value) = value {
                args.push(flag.into());
                args.push(value.clone());
            }
        }
        args
    }

    fn control(&self, id: &str, subtype: &str, out: &mut Output) {
        out.send(json!({"type": "control_request", "request_id": id, "request": {"subtype": subtype}}));
    }

    fn stream(&mut self, event: &Value, out: &mut Output) {
        match event["type"].as_str() {
            Some("message_start") => {
                self.message_id = text(&event["message"], "id").unwrap_or_default();
            }
            Some("content_block_delta") => {
                let id = format!("{}:{}", self.message_id, event["index"]);
                let delta = &event["delta"];
                if let Some(delta) = text(delta, "text") {
                    self.streamed.insert(self.message_id.clone());
                    out.emit(AgentEvent::Text { id, delta });
                } else if let Some(delta) = text(delta, "thinking") {
                    out.emit(AgentEvent::Thinking { id, delta });
                }
            }
            Some("message_delta") => {
                let usage = &event["usage"];
                let used = ["input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens", "output_tokens"]
                    .iter()
                    .filter_map(|key| usage[*key].as_u64())
                    .sum();
                if used > 0 {
                    self.used = used;
                    out.emit(AgentEvent::Usage { used, window: None });
                }
            }
            _ => {}
        }
    }

    fn assistant(&mut self, message: &Value, out: &mut Output) {
        let message_id = text(message, "id").unwrap_or_default();
        for (index, block) in list(message, "content").iter().enumerate() {
            match block["type"].as_str() {
                Some("text") if !self.streamed.contains(&message_id) => {
                    if let Some(delta) = text(block, "text") {
                        out.emit(AgentEvent::Text { id: format!("{message_id}:{index}"), delta });
                    }
                }
                Some("tool_use") if block["name"] == "AskUserQuestion" => {}
                Some("tool_use") => {
                    let tool = describe(block);
                    self.tools.insert(tool.id.clone(), tool.clone());
                    out.emit(AgentEvent::Tool { tool });
                }
                _ => {}
            }
        }
    }

    fn results(&mut self, message: &Value, out: &mut Output) {
        for block in list(&message["message"], "content") {
            let Some(mut tool) = text(block, "tool_use_id").and_then(|id| self.tools.remove(&id)) else {
                continue;
            };
            let failed = block["is_error"].as_bool().unwrap_or(false);
            tool.status = if failed { ToolStatus::Failed } else { ToolStatus::Done };
            if failed {
                tool.files.clear();
            } else if let Some(change) = applied_change(&message["tool_use_result"]) {
                tool.files = vec![change];
            }
            tool.output = content_text(&block["content"]).map(|output| diff::clip(&output, MAX_OUTPUT));
            out.emit(AgentEvent::Tool { tool });
        }
    }

    fn control_response(&mut self, response: &Value, out: &mut Output) {
        let body = &response["response"];
        match response["request_id"].as_str() {
            Some("init") => {
                if response["subtype"] == "error" {
                    out.fatal = Some(text(response, "error").unwrap_or_else(|| "Claude Code could not start".into()));
                    return;
                }
                out.emit(account(&body["account"]));
                let models = list(body, "models").iter().filter_map(model).collect();
                out.emit(AgentEvent::Catalog {
                    models,
                    modes: vec![PermissionMode::Ask, PermissionMode::Edits, PermissionMode::Plan, PermissionMode::Full],
                });
                self.control("usage", "get_usage", out);
                self.control("mcp", "mcp_status", out);
            }
            Some("usage") => {
                let limits = &body["rate_limits"];
                let five_hour = limit(&limits["five_hour"]);
                let weekly = limit(&limits["seven_day"]);
                if five_hour.is_some() || weekly.is_some() {
                    out.emit(AgentEvent::Limits { five_hour, weekly });
                }
            }
            Some("mcp") => {
                let servers = list(body, "mcpServers")
                    .iter()
                    .filter_map(|server| {
                        Some(McpServer {
                            name: text(server, "name")?,
                            status: text(server, "status").unwrap_or_default(),
                        })
                    })
                    .collect();
                out.emit(AgentEvent::Mcp { servers });
                out.probe_done = true;
            }
            _ => {}
        }
    }

    fn ask(&mut self, message: &Value, out: &mut Output) {
        let Some(request_id) = text(message, "request_id") else { return };
        let request = &message["request"];
        if request["subtype"] != "can_use_tool" {
            out.send(json!({"type": "control_response", "response": {
                "subtype": "error", "request_id": request_id, "error": "Not supported by Vreno Code"}}));
            return;
        }
        if request["tool_name"] == "AskUserQuestion" {
            let questions = list(&request["input"], "questions").iter().filter_map(question).collect();
            out.emit(AgentEvent::Question { request_id: request_id.clone(), questions });
            self.permissions.insert(request_id, request.clone());
            return;
        }
        if self.always.contains(&(request["tool_name"].clone(), request["input"].clone())) {
            self.permissions.insert(request_id.clone(), request.clone());
            self.decide(&request_id, "allow", out);
            return;
        }
        let name = text(request, "display_name").or_else(|| text(request, "tool_name")).unwrap_or_default();
        let input = &request["input"];
        let detail = text(input, "command")
            .or_else(|| text(input, "file_path"))
            .or_else(|| text(input, "url"))
            .or_else(|| text(input, "plan"))
            .or_else(|| text(request, "description"));
        out.emit(AgentEvent::Permission {
            request_id: request_id.clone(),
            title: format!("Allow {name}?"),
            detail,
            tool_id: text(request, "tool_use_id"),
            choices: standard_choices(),
        });
        self.permissions.insert(request_id, request.clone());
    }

    fn finish(&mut self, message: &Value, out: &mut Output) {
        let window = message["modelUsage"]
            .as_object()
            .and_then(|models| models.values().filter_map(|usage| usage["contextWindow"].as_u64()).max());
        if self.used > 0 {
            out.emit(AgentEvent::Usage { used: self.used, window });
        }
        let failed = message["is_error"].as_bool().unwrap_or(false) || message["subtype"] != "success";
        let status = if self.interrupted {
            TurnStatus::Interrupted
        } else if failed {
            TurnStatus::Failed
        } else {
            TurnStatus::Completed
        };
        let error = (status == TurnStatus::Failed).then(|| {
            text(message, "result")
                .or_else(|| list(message, "errors").first().and_then(Value::as_str).map(Into::into))
                .unwrap_or_else(|| "Claude Code stopped with an error".into())
        });
        self.interrupted = false;
        self.streamed.clear();
        self.tools.clear();
        out.emit(AgentEvent::TurnDone { status, error });
        self.control("usage", "get_usage", out);
        self.control("mcp", "mcp_status", out);
    }
}

impl Driver for Claude {
    fn open(&mut self, out: &mut Output) {
        let hint = skills_prompt(&self.launch.skills);
        let mut hello = json!({"subtype": "initialize"});
        if !hint.is_empty() {
            hello["appendSystemPrompt"] = json!(hint.trim_start());
        }
        out.send(json!({"type": "control_request", "request_id": "init", "request": hello}));
        if !self.launch.shared_servers.is_empty() {
            let servers: serde_json::Map<String, Value> =
                self.launch.shared_servers.iter().map(|server| (server.name.clone(), server_config(server))).collect();
            out.send(json!({"type": "control_request", "request_id": "servers",
                "request": {"subtype": "mcp_set_servers", "servers": servers}}));
        }
    }

    fn prompt(&mut self, text: String, config: TurnConfig, out: &mut Output) {
        self.launch.config = config;
        self.interrupted = false;
        out.send(json!({"type": "user", "session_id": "", "parent_tool_use_id": null,
            "message": {"role": "user", "content": text}}));
    }

    fn decide(&mut self, request_id: &str, choice_id: &str, out: &mut Output) {
        let Some(request) = self.permissions.remove(request_id) else { return };
        let response = match choice_id {
            "allow" => json!({"behavior": "allow", "updatedInput": request["input"]}),
            "always" if list(&request, "permission_suggestions").is_empty() => {
                self.always.push((request["tool_name"].clone(), request["input"].clone()));
                json!({"behavior": "allow", "updatedInput": request["input"]})
            }
            "always" => json!({"behavior": "allow", "updatedInput": request["input"],
                "updatedPermissions": request["permission_suggestions"]}),
            _ => json!({"behavior": "deny", "message": "The user denied this action."}),
        };
        out.send(json!({"type": "control_response", "response": {
            "subtype": "success", "request_id": request_id, "response": response}}));
        out.emit(AgentEvent::PermissionResolved { request_id: request_id.into() });
    }

    fn answer(&mut self, request_id: &str, answers: Answers, out: &mut Output) {
        let Some(request) = self.permissions.remove(request_id) else { return };
        let given: serde_json::Map<String, Value> = answers
            .into_iter()
            .filter(|(_, values)| !values.is_empty())
            .map(|(question, values)| (question, json!(values.join(", "))))
            .collect();
        let response = if given.is_empty() {
            json!({"behavior": "deny", "message": "The user did not answer. Decide yourself or ask in your reply."})
        } else {
            let mut input = request["input"].clone();
            input["answers"] = given.into();
            json!({"behavior": "allow", "updatedInput": input})
        };
        out.send(json!({"type": "control_response", "response": {
            "subtype": "success", "request_id": request_id, "response": response}}));
        out.emit(AgentEvent::PermissionResolved { request_id: request_id.into() });
    }

    fn interrupt(&mut self, out: &mut Output) {
        self.interrupted = true;
        let pending: Vec<String> = self.permissions.keys().cloned().collect();
        for request_id in pending {
            self.decide(&request_id, "deny", out);
        }
        self.control("interrupt", "interrupt", out);
    }

    fn receive(&mut self, message: Value, out: &mut Output) {
        let nested = message["parent_tool_use_id"].is_string();
        match message["type"].as_str() {
            Some("system") if message["subtype"] == "init" => {
                if let Some(session_id) = text(&message, "session_id") {
                    out.emit(AgentEvent::Session { session_id });
                }
            }
            Some("stream_event") if !nested => self.stream(&message["event"], out),
            Some("assistant") if !nested => self.assistant(&message["message"], out),
            Some("user") if !nested => self.results(&message, out),
            Some("control_response") => self.control_response(&message["response"], out),
            Some("control_request") => self.ask(&message, out),
            Some("control_cancel_request") => {
                if let Some(request_id) = text(&message, "request_id") {
                    self.permissions.remove(&request_id);
                    out.emit(AgentEvent::PermissionResolved { request_id });
                }
            }
            Some("result") => self.finish(&message, out),
            _ => {}
        }
    }
}

fn tool_name(server: &str) -> String {
    server.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' { c } else { '_' }).collect()
}

fn server_config(server: &Server) -> Value {
    match &server.transport {
        Transport::Stdio { command, args, env } => {
            json!({"type": "stdio", "command": command, "args": args, "env": env})
        }
        Transport::Http { url, headers, sse } => {
            json!({"type": if *sse { "sse" } else { "http" }, "url": url, "headers": headers})
        }
    }
}

fn question(value: &Value) -> Option<Question> {
    let text_of = text(value, "question")?;
    Some(Question {
        id: text_of.clone(),
        header: text(value, "header"),
        text: text_of,
        options: list(value, "options")
            .iter()
            .filter_map(|option| {
                Some(QuestionOption { label: text(option, "label")?, description: text(option, "description") })
            })
            .collect(),
        multiple: value["multiSelect"] == true,
        secret: false,
    })
}

fn account(value: &Value) -> AgentEvent {
    let own_login =
        !["ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_API_KEY", "apiKeyHelper"].iter().any(|s| value["tokenSource"] == *s);
    match text(value, "subscriptionType") {
        Some(plan) if own_login => {
            let plan = plan.strip_prefix("Claude ").unwrap_or(&plan);
            AgentEvent::Account { kind: AccountKind::Plan, label: Some(format!("Claude {}", capital(plan))) }
        }
        _ => {
            let label = text(value, "apiProvider").filter(|name| name != "firstParty").map(|name| capital(&name));
            AgentEvent::Account { kind: AccountKind::Api, label }
        }
    }
}

fn model(value: &Value) -> Option<Model> {
    let id = text(value, "value")?;
    let description = text(value, "description");
    let resolved = description.as_deref().and_then(|d| d.split_once(" · ")).map(|(name, _)| name);
    let name = text(value, "displayName").unwrap_or_else(|| id.clone());
    Some(Model {
        name: match resolved {
            Some(resolved) if id != "default" => resolved.into(),
            _ => name,
        },
        efforts: list(value, "supportedEffortLevels").iter().filter_map(Value::as_str).map(Into::into).collect(),
        default_effort: None,
        context_window: None,
        is_default: id == "default",
        description,
        id,
    })
}

fn limit(value: &Value) -> Option<Limit> {
    Some(Limit { percent: value["utilization"].as_f64()?, resets_at: value.get("resets_at").cloned() })
}

fn describe(block: &Value) -> Tool {
    let name = text(block, "name").unwrap_or_default();
    let input = &block["input"];
    let path = text(input, "file_path").or_else(|| text(input, "notebook_path")).unwrap_or_default();
    let (kind, title) = match name.as_str() {
        "Edit" | "Write" | "MultiEdit" | "NotebookEdit" => (ToolKind::Edit, path.clone()),
        "Bash" | "PowerShell" => (ToolKind::Command, text(input, "command").unwrap_or_default()),
        "Read" => (ToolKind::Read, path.clone()),
        "Grep" | "Glob" => (ToolKind::Search, text(input, "pattern").unwrap_or_default()),
        "WebFetch" => (ToolKind::Web, text(input, "url").unwrap_or_default()),
        "WebSearch" => (ToolKind::Web, text(input, "query").unwrap_or_default()),
        "Skill" => (ToolKind::Other, format!("skill {}", text(input, "skill").unwrap_or_default())),
        _ if name.starts_with("mcp__") => (ToolKind::Other, name[5..].replacen("__", ": ", 1)),
        _ => (ToolKind::Other, text(input, "description").map_or(name.clone(), |d| format!("{name}: {d}"))),
    };
    let used = match name.strip_prefix("mcp__") {
        Some(rest) => rest.split("__").next().map(|server| Used::Server(server.into())),
        None if name == "Skill" => text(input, "skill").map(Used::Skill),
        None => None,
    };
    let files = match name.as_str() {
        "Write" => vec![diff::from_texts(&path, "", input["content"].as_str().unwrap_or_default())],
        "Edit" => vec![diff::from_texts(
            &path,
            input["old_string"].as_str().unwrap_or_default(),
            input["new_string"].as_str().unwrap_or_default(),
        )],
        _ => vec![],
    };
    Tool {
        id: text(block, "id").unwrap_or_default(),
        kind,
        title,
        status: ToolStatus::Running,
        files,
        output: None,
        used,
    }
}

fn applied_change(result: &Value) -> Option<FileChange> {
    let path = text(result, "filePath")?;
    let hunks = list(result, "structuredPatch");
    if hunks.is_empty() {
        return Some(diff::from_texts(&path, "", result["content"].as_str()?));
    }
    let mut unified = String::new();
    for hunk in hunks {
        unified.push_str(&format!(
            "@@ -{},{} +{},{} @@\n",
            hunk["oldStart"], hunk["oldLines"], hunk["newStart"], hunk["newLines"]
        ));
        for line in list(hunk, "lines").iter().filter_map(Value::as_str) {
            unified.push_str(line);
            unified.push('\n');
        }
    }
    Some(diff::from_unified(&path, &unified))
}

fn content_text(content: &Value) -> Option<String> {
    if let Some(content) = content.as_str() {
        return Some(content.into());
    }
    let parts: Vec<&str> = content.as_array()?.iter().filter_map(|part| part["text"].as_str()).collect();
    (!parts.is_empty()).then(|| parts.join("\n"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn receive(driver: &mut Claude, message: Value) -> Output {
        let mut out = Output::default();
        driver.receive(message, &mut out);
        out
    }

    #[test]
    fn streams_text_once() {
        let mut driver = Claude::new(Launch::default());
        receive(
            &mut driver,
            json!({"type": "stream_event", "event": {"type": "message_start", "message": {"id": "m"}}}),
        );
        let out = receive(
            &mut driver,
            json!({"type": "stream_event", "event": {
            "type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": "Hi"}}}),
        );
        assert_eq!(out.events, [AgentEvent::Text { id: "m:0".into(), delta: "Hi".into() }]);
        let out = receive(
            &mut driver,
            json!({"type": "assistant", "message": {"id": "m",
            "content": [{"type": "text", "text": "Hi"}]}}),
        );
        assert!(out.events.is_empty());
    }

    #[test]
    fn reports_applied_edit_with_line_counts() {
        let mut driver = Claude::new(Launch::default());
        receive(
            &mut driver,
            json!({"type": "assistant", "message": {"id": "m", "content": [
            {"type": "tool_use", "id": "t", "name": "Edit", "input": {"file_path": "a.rs", "old_string": "a", "new_string": "b"}}]}}),
        );
        let out = receive(
            &mut driver,
            json!({"type": "user", "message": {"content": [
            {"type": "tool_result", "tool_use_id": "t", "content": "ok"}]},
            "tool_use_result": {"filePath": "a.rs", "structuredPatch": [
                {"oldStart": 1, "oldLines": 1, "newStart": 1, "newLines": 2, "lines": ["-a", "+b", "+c"]}]}}),
        );
        let AgentEvent::Tool { tool } = &out.events[0] else { panic!("expected a tool") };
        assert_eq!(tool.status, ToolStatus::Done);
        assert_eq!((tool.files[0].added, tool.files[0].removed), (2, 1));
    }

    #[test]
    fn answers_permission_with_original_input() {
        let mut driver = Claude::new(Launch::default());
        let out = receive(
            &mut driver,
            json!({"type": "control_request", "request_id": "r", "request": {
            "subtype": "can_use_tool", "tool_name": "Bash", "input": {"command": "ls"}, "tool_use_id": "t"}}),
        );
        assert!(matches!(&out.events[0], AgentEvent::Permission { choices, .. } if choices.len() == 3));
        let mut out = Output::default();
        driver.decide("r", "allow", &mut out);
        assert_eq!(
            out.lines[0]["response"]["response"],
            json!({"behavior": "allow", "updatedInput": {"command": "ls"}})
        );
    }

    #[test]
    fn interrupt_denies_pending_permissions() {
        let mut driver = Claude::new(Launch::default());
        receive(
            &mut driver,
            json!({"type": "control_request", "request_id": "r", "request": {
            "subtype": "can_use_tool", "tool_name": "Bash", "input": {}}}),
        );
        let mut out = Output::default();
        driver.interrupt(&mut out);
        assert_eq!(out.lines[0]["response"]["response"]["behavior"], "deny");
        assert_eq!(out.lines[1]["request"]["subtype"], "interrupt");
        let out =
            receive(&mut driver, json!({"type": "result", "subtype": "error_during_execution", "is_error": true}));
        assert_eq!(out.events[0], AgentEvent::TurnDone { status: TurnStatus::Interrupted, error: None });
    }

    #[test]
    fn names_models_by_version_when_known() {
        let name = |description: &str| {
            model(&json!({"value": "opus", "displayName": "Opus", "description": description})).unwrap().name
        };
        assert_eq!(name("Opus 5.6 · Best for complex tasks"), "Opus 5.6");
        assert_eq!(name("Custom Opus model"), "Opus");
    }

    #[test]
    fn turns_off_extensions_for_this_session_only() {
        let extensions = crate::extensions::Selection {
            disabled_skills: vec![crate::extensions::SkillRef { name: "a:b".into(), path: String::new() }],
            disabled_servers: vec!["my server".into()],
            disabled_plugins: vec!["p@m".into()],
            shared_servers: vec![],
        };
        let args = Claude::args(&Launch { extensions, ..Default::default() }).join(" ");
        assert!(args.contains("--disallowedTools Skill(a:b) mcp__my_server --settings"), "{args}");
        assert!(args.contains(r#"{"enabledPlugins":{"p@m":false},"skillOverrides":{"a:b":"off"}}"#), "{args}");
    }

    #[test]
    fn recognizes_used_skills_and_servers() {
        let tool = |name: &str, input: Value| describe(&json!({"id": "t", "name": name, "input": input}));
        assert_eq!(tool("Skill", json!({"skill": "pdf"})).used, Some(Used::Skill("pdf".into())));
        let server = tool("mcp__my_docs__find_page", json!({}));
        assert_eq!((server.title.as_str(), server.used), ("my_docs: find_page", Some(Used::Server("my_docs".into()))));
        assert_eq!(tool("Read", json!({"file_path": "a"})).used, None);
    }

    #[test]
    fn passes_answers_back_to_the_agent() {
        let mut driver = Claude::new(Launch::default());
        let out = receive(
            &mut driver,
            json!({"type": "control_request", "request_id": "q", "request": {
            "subtype": "can_use_tool", "tool_name": "AskUserQuestion", "input": {"questions": [
                {"question": "Which?", "header": "DB", "options": [{"label": "A"}, {"label": "B"}], "multiSelect": true}]}}}),
        );
        assert!(matches!(&out.events[0], AgentEvent::Question { questions, .. } if questions[0].multiple));
        let mut out = Output::default();
        driver.answer("q", [("Which?".into(), vec!["A".into(), "B".into()])].into(), &mut out);
        assert_eq!(out.lines[0]["response"]["response"]["updatedInput"]["answers"]["Which?"], "A, B");
    }

    #[test]
    fn tells_plans_from_api_access() {
        let plan = account(&json!({"subscriptionType": "Claude Team"}));
        assert_eq!(plan, AgentEvent::Account { kind: AccountKind::Plan, label: Some("Claude Team".into()) });
        let api = account(&json!({"tokenSource": "ANTHROPIC_AUTH_TOKEN", "apiProvider": "firstParty"}));
        assert_eq!(api, AgentEvent::Account { kind: AccountKind::Api, label: None });
    }

    #[test]
    fn hides_subagent_messages() {
        let mut driver = Claude::new(Launch::default());
        let out = receive(
            &mut driver,
            json!({"type": "assistant", "parent_tool_use_id": "x", "message": {"id": "m",
            "content": [{"type": "text", "text": "inner"}]}}),
        );
        assert!(out.events.is_empty());
    }
}
