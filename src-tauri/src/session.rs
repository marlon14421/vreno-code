//! Runs one agent process per chat. Connects a protocol driver to the process pipes and
//! forwards commands from the user interface and events back to it.

use crate::agents::{self, Answers, Driver, Launch, Output, Protocol, claude::Claude};
use crate::desktop;
use crate::environment::Environment;
use crate::events::{AgentEvent, TurnConfig, TurnStatus};
use crate::extensions::Selection;
use crate::native::{self, Endpoint};
use crate::process::Process;
use crate::providers::{self, Provider};
use crate::remote::{self, Remote};
use crate::store::Store;
use serde_json::Value;
use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::sync::mpsc;

const PROBE_TIMEOUT: Duration = Duration::from_secs(45);
const STDERR_TAIL: usize = 2_000;

pub type Sink = Arc<dyn Fn(AgentEvent) + Send + Sync>;

pub enum Command {
    Prompt(String, TurnConfig),
    Decide(String, String),
    Answer(String, Answers),
    Interrupt,
}

#[derive(Clone)]
pub enum Agent {
    Installed(&'static Provider),
    Custom(Endpoint),
}

impl Agent {
    fn id(&self) -> &str {
        match self {
            Self::Installed(provider) => provider.id,
            Self::Custom(endpoint) => &endpoint.id,
        }
    }
}

struct Session {
    provider: String,
    endpoint: Option<Endpoint>,
    cwd: String,
    config: TurnConfig,
    extensions: Selection,
    environment: Environment,
    commands: mpsc::UnboundedSender<Command>,
}

#[derive(Default)]
pub struct Sessions(Mutex<HashMap<String, Session>>);

impl Sessions {
    pub fn send(
        &self,
        chat: &str,
        agent: Agent,
        launch: Launch,
        text: String,
        sink: Sink,
        store: Arc<Store>,
    ) -> Result<(), String> {
        let mut sessions = self.0.lock().unwrap();
        let config = launch.config.clone();
        let endpoint = if let Agent::Custom(endpoint) = &agent { Some(endpoint.clone()) } else { None };
        let restarts = matches!(&agent, Agent::Installed(provider) if provider.protocol == Protocol::Claude);
        let reusable = sessions.get(chat).is_some_and(|session| {
            !session.commands.is_closed()
                && session.provider == agent.id()
                && session.endpoint == endpoint
                && session.cwd == launch.cwd
                && session.extensions == launch.extensions
                && session.environment == launch.environment
                && (!restarts || session.config == config)
        });
        if !reusable {
            sessions.remove(chat);
            let (commands, receiver) = mpsc::unbounded_channel();
            let session = Session {
                provider: agent.id().into(),
                endpoint,
                cwd: launch.cwd.clone(),
                config: config.clone(),
                extensions: launch.extensions.clone(),
                environment: launch.environment.clone(),
                commands,
            };
            match agent {
                Agent::Installed(provider) => {
                    let process = start(provider, &launch)?;
                    let driver = agents::driver(provider.protocol, launch);
                    tauri::async_runtime::spawn(run(process, driver, receiver, sink));
                }
                Agent::Custom(endpoint) => {
                    let work = native::run(chat.into(), endpoint, launch, receiver, sink, store);
                    tauri::async_runtime::spawn(work);
                }
            }
            sessions.insert(chat.into(), session);
        }
        sessions[chat].commands.send(Command::Prompt(text, config)).map_err(|_| "The agent stopped unexpectedly".into())
    }

    pub fn answer(&self, chat: &str, request_id: String, answers: Answers) {
        self.command(chat, Command::Answer(request_id, answers));
    }

    pub fn decide(&self, chat: &str, request_id: String, choice_id: String) {
        self.command(chat, Command::Decide(request_id, choice_id));
    }

    pub fn interrupt(&self, chat: &str) {
        self.command(chat, Command::Interrupt);
    }

    pub fn close(&self, chat: &str) {
        let stages = format!("{chat}~");
        self.0.lock().unwrap().retain(|id, _| id != chat && !id.starts_with(&stages));
    }

    fn command(&self, chat: &str, command: Command) {
        if let Some(session) = self.0.lock().unwrap().get(chat) {
            let _ = session.commands.send(command);
        }
    }
}

pub fn start(provider: &Provider, launch: &Launch) -> Result<Process, String> {
    let args = match provider.protocol {
        Protocol::Claude => Claude::args(launch),
        _ => provider.args.iter().map(|arg| arg.to_string()).collect(),
    };
    if let Some(remote) = Remote::parse(&launch.cwd) {
        let Some(bin) = provider.bins.first() else {
            return Err(format!("{} only works on this computer", provider.name));
        };
        let folder = std::env::temp_dir();
        let call = remote.call(false, &remote.script(bin, &args));
        return Process::spawn(Path::new(remote::program()), &call.args, &folder.to_string_lossy(), &call.environment)
            .map_err(|error| format!("SSH could not be started: {error}"));
    }
    let program = providers::locate(provider).ok_or_else(|| format!("{} is not installed", provider.name))?;
    let environment = desktop::environment(provider, &launch.environment);
    Process::spawn(&program, &args, &launch.cwd, &environment)
        .map_err(|error| format!("Could not start {}: {error}", provider.name))
}

async fn run(
    mut process: Process,
    mut driver: Box<dyn Driver>,
    mut commands: mpsc::UnboundedReceiver<Command>,
    sink: Sink,
) {
    let mut stdin = process.child.stdin.take().expect("stdin is piped");
    let mut lines = BufReader::new(process.child.stdout.take().expect("stdout is piped"));
    let stderr = tauri::async_runtime::spawn(tail(process.child.stderr.take().expect("stderr is piped")));
    let mut buffer = Vec::new();
    let mut busy = false;
    let mut out = Output::default();
    driver.open(&mut out);

    let error = loop {
        for line in out.lines.drain(..) {
            let mut bytes = line.to_string().into_bytes();
            bytes.push(b'\n');
            if stdin.write_all(&bytes).await.is_err() {
                break;
            }
        }
        let _ = stdin.flush().await;
        for event in out.events.drain(..) {
            if matches!(event, AgentEvent::TurnDone { .. }) {
                busy = false;
            }
            sink(event);
        }
        if let Some(error) = out.fatal.take() {
            break Some(error);
        }
        tokio::select! {
            command = commands.recv() => match command {
                Some(Command::Prompt(text, config)) => {
                    busy = true;
                    driver.prompt(text, config, &mut out);
                }
                Some(Command::Decide(request, choice)) => driver.decide(&request, &choice, &mut out),
                Some(Command::Answer(request, answers)) => driver.answer(&request, answers, &mut out),
                Some(Command::Interrupt) => driver.interrupt(&mut out),
                None => return,
            },
            read = lines.read_until(b'\n', &mut buffer) => match read {
                Ok(0) | Err(_) => break None,
                Ok(_) => {
                    if let Ok(message) = serde_json::from_slice::<Value>(&buffer) {
                        driver.receive(message, &mut out);
                    }
                    buffer.clear();
                }
            },
        }
    };

    drop(process);
    drop(commands);
    let error = match error {
        Some(error) => error,
        None => closing_message(stderr.await.unwrap_or_default()),
    };
    if busy {
        sink(AgentEvent::TurnDone { status: TurnStatus::Failed, error: Some(error.clone()) });
    }
    sink(AgentEvent::Closed { error: Some(error) });
}

pub async fn probe(provider: &'static Provider) -> Result<Vec<AgentEvent>, String> {
    if desktop::is_desktop(provider) {
        desktop::check_sign_in(provider).await?;
    }
    let cwd = std::env::temp_dir().to_string_lossy().into_owned();
    let launch = Launch { cwd, probe: true, ..Default::default() };
    let mut process = start(provider, &launch)?;
    let mut driver = agents::driver(provider.protocol, launch);
    let mut stdin = process.child.stdin.take().expect("stdin is piped");
    let mut lines = BufReader::new(process.child.stdout.take().expect("stdout is piped"));
    let stderr = tauri::async_runtime::spawn(tail(process.child.stderr.take().expect("stderr is piped")));

    let work = async {
        let mut events = Vec::new();
        let mut buffer = Vec::new();
        let mut out = Output::default();
        driver.open(&mut out);
        loop {
            for line in out.lines.drain(..) {
                let _ = stdin.write_all(format!("{line}\n").as_bytes()).await;
            }
            let _ = stdin.flush().await;
            events.append(&mut out.events);
            if let Some(error) = out.fatal.take() {
                return Err(Some(error));
            }
            if out.probe_done {
                return Ok(events);
            }
            buffer.clear();
            match lines.read_until(b'\n', &mut buffer).await {
                Ok(0) | Err(_) => return Err(None),
                Ok(_) => {
                    if let Ok(message) = serde_json::from_slice::<Value>(&buffer) {
                        driver.receive(message, &mut out);
                    }
                }
            }
        }
    };
    let result = tokio::time::timeout(PROBE_TIMEOUT, work).await;
    drop(process);
    match result {
        Ok(Ok(events)) => Ok(events),
        Ok(Err(Some(error))) => Err(error),
        Ok(Err(None)) => Err(closing_message(stderr.await.unwrap_or_default())),
        Err(_) => Err(format!("{} did not answer in time", provider.name)),
    }
}

fn closing_message(stderr: String) -> String {
    let stderr = stderr.trim();
    if stderr.is_empty() { "The agent closed the connection".into() } else { stderr.into() }
}

async fn tail(mut stream: impl tokio::io::AsyncRead + Unpin) -> String {
    let mut kept = Vec::new();
    let mut chunk = [0; 4096];
    while let Ok(count) = stream.read(&mut chunk).await {
        if count == 0 {
            break;
        }
        kept.extend_from_slice(&chunk[..count]);
        if kept.len() > STDERR_TAIL {
            kept.drain(..kept.len() - STDERR_TAIL);
        }
    }
    String::from_utf8_lossy(&kept).into_owned()
}
