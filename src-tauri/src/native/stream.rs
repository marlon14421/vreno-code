//! Sends one request to an OpenAI compatible server and reads the streamed answer.

use super::Endpoint;
use crate::events::AgentEvent;
use crate::session::Sink;
use futures_util::StreamExt;
use reqwest::{RequestBuilder, Response, StatusCode};
use serde_json::{Value, json};
use std::time::Duration;

const ATTEMPTS: u32 = 4;
const SILENCE: Duration = Duration::from_secs(300);

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Call {
    pub id: String,
    pub name: String,
    pub arguments: String,
}

#[derive(Debug, Default)]
pub struct Reply {
    pub text: String,
    pub thoughts: String,
    pub calls: Vec<Call>,
}

impl Reply {
    pub fn message(&self) -> Value {
        let mut message = json!({"role": "assistant", "content": self.text});
        if !self.thoughts.is_empty() && !self.calls.is_empty() {
            message["reasoning_content"] = json!(self.thoughts);
        }
        if !self.calls.is_empty() {
            message["tool_calls"] = self
                .calls
                .iter()
                .map(|call| {
                    let arguments = if call.arguments.is_empty() { "{}" } else { &call.arguments };
                    json!({"id": call.id, "type": "function", "function": {"name": call.name, "arguments": arguments}})
                })
                .collect();
        }
        message
    }

    fn apply(&mut self, chunk: &Value, id: &str) -> Vec<AgentEvent> {
        let mut events = vec![];
        if let Some(used) = chunk["usage"]["total_tokens"].as_u64() {
            events.push(AgentEvent::Usage { used, window: None });
        }
        let choice = &chunk["choices"][0];
        let delta = if choice["delta"].is_object() { &choice["delta"] } else { &choice["message"] };
        for key in ["reasoning_content", "reasoning"] {
            if let Some(text) = delta[key].as_str().filter(|text| !text.is_empty()) {
                self.thoughts.push_str(text);
                events.push(AgentEvent::Thinking { id: format!("{id}-t"), delta: text.into() });
                break;
            }
        }
        if let Some(text) = delta["content"].as_str().filter(|text| !text.is_empty()) {
            self.text.push_str(text);
            events.push(AgentEvent::Text { id: id.into(), delta: text.into() });
        }
        for (position, part) in delta["tool_calls"].as_array().into_iter().flatten().enumerate() {
            let index = part["index"].as_u64().map_or(position, |index| index as usize).min(127);
            if self.calls.len() <= index {
                self.calls.resize_with(index + 1, Call::default);
            }
            let call = &mut self.calls[index];
            if let Some(id) = part["id"].as_str().filter(|id| !id.is_empty()) {
                call.id = id.into();
            }
            if let Some(name) = part["function"]["name"].as_str().filter(|name| !name.is_empty()) {
                call.name = name.into();
            }
            match &part["function"]["arguments"] {
                Value::String(text) => call.arguments.push_str(text),
                Value::Null => {}
                object => call.arguments = object.to_string(),
            }
        }
        events
    }

    fn finish(mut self, id: &str) -> Self {
        self.calls.retain(|call| !call.name.is_empty());
        for (index, call) in self.calls.iter_mut().enumerate().filter(|(_, call)| call.id.is_empty()) {
            call.id = format!("call-{id}-{index}");
        }
        self
    }
}

pub fn authorize(request: RequestBuilder, endpoint: &Endpoint) -> RequestBuilder {
    match &endpoint.key {
        Some(key) => request.bearer_auth(key),
        None => request,
    }
}

pub fn connection_error(error: reqwest::Error) -> String {
    let error = error.without_url();
    if error.is_connect() {
        "The server could not be reached. Is it running?".into()
    } else if error.is_timeout() {
        "The server did not answer in time".into()
    } else {
        error.to_string()
    }
}

pub async fn checked(response: Response) -> Result<Response, String> {
    let status = response.status();
    if status.is_success() {
        return Ok(response);
    }
    if status.is_redirection() {
        return Err("The server redirects to another address. Enter the final address instead".into());
    }
    let text = response.text().await.unwrap_or_default();
    let body: Value = serde_json::from_str(&text).unwrap_or_default();
    let detail =
        body["error"]["message"].as_str().or_else(|| body["error"].as_str()).or_else(|| body["message"].as_str());
    let detail = detail.map_or_else(|| text.chars().take(300).collect(), String::from);
    Err(match status {
        StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => format!("The server rejected the API key. {detail}"),
        _ => format!("The server answered with error {}. {detail}", status.as_u16()),
    })
}

pub async fn complete(
    client: &reqwest::Client,
    endpoint: &Endpoint,
    body: &Value,
    id: &str,
    sink: &Sink,
) -> Result<Reply, String> {
    let mut attempt = 1;
    let response = loop {
        let request = client.post(format!("{}/chat/completions", endpoint.base_url)).json(body);
        let result = authorize(request, endpoint).send().await;
        let busy = match &result {
            Ok(response) => response.status() == StatusCode::TOO_MANY_REQUESTS || response.status().is_server_error(),
            Err(error) => error.is_timeout(),
        };
        if !busy || attempt == ATTEMPTS {
            break checked(result.map_err(connection_error)?).await?;
        }
        tokio::time::sleep(Duration::from_secs(2_u64.pow(attempt))).await;
        attempt += 1;
    };
    let mut reply = Reply::default();
    let mut buffer: Vec<u8> = vec![];
    let mut body = response.bytes_stream();
    let mut streamed = false;
    while let Some(bytes) =
        tokio::time::timeout(SILENCE, body.next()).await.map_err(|_| "The server stopped answering")?
    {
        buffer.extend_from_slice(&bytes.map_err(connection_error)?);
        while let Some(end) = buffer.iter().position(|byte| *byte == b'\n') {
            let line: Vec<u8> = buffer.drain(..=end).collect();
            let Some(data) =
                String::from_utf8_lossy(&line).trim().strip_prefix("data:").map(|data| data.trim().to_string())
            else {
                continue;
            };
            streamed = true;
            if data == "[DONE]" {
                return Ok(reply.finish(id));
            }
            let chunk: Value = serde_json::from_str(&data).unwrap_or_default();
            if let Some(error) = chunk["error"]["message"].as_str() {
                return Err(error.into());
            }
            reply.apply(&chunk, id).into_iter().for_each(|event| sink(event));
        }
    }
    if !streamed && let Ok(chunk) = serde_json::from_slice::<Value>(&buffer) {
        reply.apply(&chunk, id).into_iter().for_each(|event| sink(event));
    }
    Ok(reply.finish(id))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn joins_streamed_tool_calls() {
        let mut reply = Reply::default();
        for delta in [
            json!({"reasoning_content": "hm"}),
            json!({"content": "Hi"}),
            json!({"tool_calls": [{"index": 0, "id": "a", "function": {"name": "read_file", "arguments": "{\"pa"}}]}),
            json!({"tool_calls": [{"index": 0, "function": {"arguments": "th\":\"x\"}"}}, {"index": 1, "function": {"name": "search"}}]}),
        ] {
            reply.apply(&json!({"choices": [{"delta": delta}]}), "1");
        }
        let reply = reply.finish("1");
        assert_eq!(reply.text, "Hi");
        assert_eq!(
            reply.calls[0],
            Call { id: "a".into(), name: "read_file".into(), arguments: "{\"path\":\"x\"}".into() }
        );
        assert_eq!(reply.calls[1].id, "call-1-1");
        let message = reply.message();
        assert_eq!(message["tool_calls"][1]["function"]["arguments"], "{}");
        assert_eq!(message["reasoning_content"], "hm");
    }
}
