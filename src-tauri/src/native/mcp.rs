//! Small Model Context Protocol client for the built-in agent. Supports servers started as
//! a program and servers reached over HTTP.

use crate::environment::Environment;
use crate::extensions::{Server, Transport};
use crate::process::Process;
use crate::providers::locate_program;
use serde_json::{Value, json};
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines};
use tokio::process::{ChildStdin, ChildStdout};

const START_TIMEOUT: Duration = Duration::from_secs(40);
const CALL_TIMEOUT: Duration = Duration::from_secs(300);
const VERSION: &str = "2025-06-18";

enum Link {
    Program { _process: Box<Process>, stdin: Box<ChildStdin>, lines: Box<Lines<BufReader<ChildStdout>>> },
    Http { client: reqwest::Client, url: String, headers: Vec<(String, String)>, session: Option<String> },
}

pub struct Client {
    pub name: String,
    pub tools: Vec<Value>,
    link: Link,
    next: u64,
}

impl Client {
    pub async fn connect(server: &Server, cwd: &str) -> Result<Self, String> {
        let link = match &server.transport {
            Transport::Stdio { command, args, env } => {
                let program = locate_program(command).ok_or_else(|| format!("{command} was not found"))?;
                let environment = Environment { variables: env.clone(), ..Default::default() };
                let mut process =
                    Process::spawn(&program, args, cwd, &environment).map_err(|error| error.to_string())?;
                let stdin = Box::new(process.child.stdin.take().expect("stdin is piped"));
                let lines = BufReader::new(process.child.stdout.take().expect("stdout is piped")).lines();
                let lines = Box::new(lines);
                process.ignore_errors();
                Link::Program { _process: Box::new(process), stdin, lines }
            }
            Transport::Http { sse: true, .. } => return Err("Older SSE servers are not supported here".into()),
            Transport::Http { url, headers, .. } => Link::Http {
                client: reqwest::Client::new(),
                url: url.clone(),
                headers: headers.iter().map(|(name, value)| (name.clone(), value.clone())).collect(),
                session: None,
            },
        };
        let mut client = Self { name: server.name.clone(), tools: vec![], link, next: 0 };
        let start = async {
            let info = json!({"name": "vreno-code", "version": env!("CARGO_PKG_VERSION")});
            let hello = json!({"protocolVersion": VERSION, "capabilities": {}, "clientInfo": info});
            client.request("initialize", hello).await?;
            client.send(json!({"jsonrpc": "2.0", "method": "notifications/initialized"})).await?;
            let mut result = client.request("tools/list", json!({})).await?;
            Ok::<_, String>(result["tools"].take())
        };
        let tools = tokio::time::timeout(START_TIMEOUT, start).await.map_err(|_| "It did not answer in time")??;
        client.tools = tools.as_array().cloned().unwrap_or_default();
        Ok(client)
    }

    pub async fn call(&mut self, tool: &str, arguments: &Value) -> Result<String, String> {
        let call = self.request("tools/call", json!({"name": tool, "arguments": arguments}));
        let result =
            tokio::time::timeout(CALL_TIMEOUT, call).await.map_err(|_| "The tool did not answer in time")??;
        let parts: Vec<&str> =
            result["content"].as_array().into_iter().flatten().filter_map(|part| part["text"].as_str()).collect();
        let text = if parts.is_empty() { result["structuredContent"].to_string() } else { parts.join("\n") };
        if result["isError"] == true { Err(text) } else { Ok(text) }
    }

    async fn request(&mut self, method: &str, params: Value) -> Result<Value, String> {
        self.next += 1;
        let id = self.next;
        let mut answer = self.send(json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params})).await?;
        while answer["id"] != id || answer["method"].is_string() {
            answer = self.receive().await?;
        }
        match answer["error"]["message"].as_str() {
            Some(error) => Err(error.into()),
            None => Ok(answer["result"].take()),
        }
    }

    async fn receive(&mut self) -> Result<Value, String> {
        let Link::Program { lines, .. } = &mut self.link else { return Err("The server sent no answer".into()) };
        loop {
            let line = lines.next_line().await.map_err(|error| error.to_string())?.ok_or("The server has stopped")?;
            if let Ok(message) = serde_json::from_str(&line) {
                return Ok(message);
            }
        }
    }

    async fn send(&mut self, message: Value) -> Result<Value, String> {
        match &mut self.link {
            Link::Program { stdin, .. } => {
                stdin.write_all(format!("{message}\n").as_bytes()).await.map_err(|error| error.to_string())?;
                stdin.flush().await.map_err(|error| error.to_string())?;
                Ok(Value::Null)
            }
            Link::Http { client, url, headers, session } => {
                let mut request = client
                    .post(url.as_str())
                    .header("Accept", "application/json, text/event-stream")
                    .header("MCP-Protocol-Version", VERSION);
                for (name, value) in headers.iter() {
                    request = request.header(name, value);
                }
                if let Some(session) = session.as_ref() {
                    request = request.header("Mcp-Session-Id", session);
                }
                let response = request.json(&message).send().await.map_err(|error| error.without_url().to_string())?;
                if let Some(id) = response.headers().get("mcp-session-id").and_then(|id| id.to_str().ok()) {
                    *session = Some(id.into());
                }
                let response = response.error_for_status().map_err(|error| error.without_url().to_string())?;
                let text = response.text().await.map_err(|error| error.without_url().to_string())?;
                Ok(find_answer(&text, &message["id"]))
            }
        }
    }
}

fn find_answer(text: &str, id: &Value) -> Value {
    if let Ok(answer) = serde_json::from_str(text) {
        return answer;
    }
    text.lines()
        .filter_map(|line| serde_json::from_str::<Value>(line.strip_prefix("data:")?.trim()).ok())
        .find(|message| &message["id"] == id && message["method"].is_null())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_answer_in_an_event_stream() {
        let text = "event: message\ndata: {\"id\":1,\"method\":\"ping\"}\n\ndata: {\"id\":1,\"result\":{\"a\":1}}\n\n";
        assert_eq!(find_answer(text, &json!(1))["result"]["a"], 1);
        assert_eq!(find_answer("{\"id\":2,\"result\":3}", &json!(2))["result"], 3);
    }
}
