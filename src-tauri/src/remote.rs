//! Projects on other computers through SSH. A remote project has an address such as
//! `ssh://user@host:22/home/user/app`. The system's own `ssh` program does the work, so keys,
//! agents and `~/.ssh/config` apply as usual. Saved passwords stay in the credential store of
//! the system and reach `ssh` through `askpass.rs`.

use crate::environment::Environment;
use crate::process::{Finished, Process};
use crate::providers::PROVIDERS;
use crate::{askpass, keys};
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;

const CONNECTION_FAILED: Option<i32> = Some(255);
const SETUP: &str = "export PATH=\"$HOME/.local/bin:$HOME/.npm-global/bin:$HOME/.bun/bin:$HOME/.opencode/bin:$HOME/.cargo/bin:/opt/homebrew/bin:/usr/local/bin:$PATH\"; \
[ -s \"$HOME/.nvm/nvm.sh\" ] && . \"$HOME/.nvm/nvm.sh\" >/dev/null 2>&1; ";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Remote {
    pub target: String,
    pub port: Option<u16>,
    pub path: String,
}

#[derive(Debug, Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum Probe {
    Connected { system: String, home: String, agents: Vec<String> },
    UnknownHost { fingerprint: String },
    PasswordNeeded,
}

pub struct Call {
    pub args: Vec<String>,
    pub environment: Environment,
}

impl Remote {
    pub fn parse(address: &str) -> Option<Self> {
        let rest = address.strip_prefix("ssh://")?;
        let (host, path) = rest.find('/').map_or((rest, "/"), |index| rest.split_at(index));
        let (target, port) = match host.rsplit_once(':') {
            Some((target, port)) => (target, Some(port.parse().ok()?)),
            None => (host, None),
        };
        let valid = !target.is_empty()
            && !target.starts_with('-')
            && target.chars().all(|c| c.is_ascii_alphanumeric() || "._-@".contains(c));
        valid.then(|| Self { target: target.into(), port, path: path.into() })
    }

    pub fn secret(&self) -> String {
        format!("ssh:{}:{}", self.target, self.port.unwrap_or(22))
    }

    pub fn call(&self, interactive: bool, script: &str) -> Call {
        let has_password = has_password(&self.secret());
        Call {
            args: self.arguments(interactive, has_password, script),
            environment: if has_password { askpass::environment(&self.secret(), None) } else { Environment::default() },
        }
    }

    fn arguments(&self, interactive: bool, may_ask: bool, script: &str) -> Vec<String> {
        let mut args: Vec<String> = vec![if interactive { "-t" } else { "-T" }.into()];
        if may_ask {
            args.extend(["-o", "NumberOfPasswordPrompts=1"].map(Into::into));
        } else if !interactive {
            args.extend(["-o", "BatchMode=yes"].map(Into::into));
        }
        args.extend(["-o", "ConnectTimeout=12", "-o", "ServerAliveInterval=20"].map(Into::into));
        if let Some(port) = self.port {
            args.extend(["-p".into(), port.to_string()]);
        }
        if let Some(key) = KEYS.lock().unwrap().as_ref().and_then(|keys| keys.get(&self.secret())) {
            args.extend(["-i".into(), key.clone(), "-o".into(), "IdentitiesOnly=yes".into()]);
        }
        args.extend(["--".into(), self.target.clone(), format!("sh -c {}", quote(script))]);
        args
    }

    pub fn script(&self, program: &str, args: &[String]) -> String {
        let words: Vec<String> = std::iter::once(program).chain(args.iter().map(String::as_str)).map(quote).collect();
        format!("{SETUP}cd {} && exec {}", quote(&self.path), words.join(" "))
    }

    pub async fn run(&self, script: &str, input: Option<&[u8]>, timeout: Duration) -> Result<Finished, String> {
        let call = self.call(false, &format!("{SETUP}cd {} && {script}", quote(&self.path)));
        let finished = self.start(call, input, timeout).await?;
        if finished.code == CONNECTION_FAILED {
            return Err(self.failure(finished.stderr));
        }
        Ok(finished)
    }

    async fn start(&self, call: Call, input: Option<&[u8]>, timeout: Duration) -> Result<Finished, String> {
        let folder = std::env::temp_dir();
        Process::spawn(Path::new(program()), &call.args, &folder.to_string_lossy(), &call.environment)
            .map_err(|error| format!("SSH could not be started: {error}"))?
            .finish(input, timeout)
            .await
            .map_err(|error| format!("{}: {error}", self.target))
    }

    fn failure(&self, stderr: String) -> String {
        if stderr.is_empty() { format!("No connection to {}", self.target) } else { stderr }
    }

    pub async fn output(&self, script: &str) -> Result<String, String> {
        let finished = self.run(script, None, Duration::from_secs(40)).await?;
        if finished.code == Some(0) { Ok(finished.stdout) } else { Err(finished.stderr) }
    }
}

pub fn program() -> &'static str {
    "ssh"
}

pub fn quote(text: &str) -> String {
    format!("'{}'", text.replace('\'', "'\\''"))
}

static KEYS: Mutex<Option<HashMap<String, String>>> = Mutex::new(None);

pub fn set_keys(keys: HashMap<String, String>) {
    let keys = keys.into_iter().filter(|(_, path)| !path.is_empty());
    let keys = keys.filter_map(|(address, path)| Some((Remote::parse(&address)?.secret(), path)));
    *KEYS.lock().unwrap() = Some(keys.collect());
}

fn set_key(secret: &str, path: Option<String>) -> Option<String> {
    let mut keys = KEYS.lock().unwrap();
    let keys = keys.get_or_insert_default();
    match path {
        Some(path) => keys.insert(secret.into(), path),
        None => keys.remove(secret),
    }
}

fn check_key(path: &str) -> Result<(), String> {
    if path.starts_with('~') || Path::new(path).is_file() {
        return Ok(());
    }
    Err(format!("The SSH key was not found: {path}"))
}

static SAVED: Mutex<Option<HashMap<String, bool>>> = Mutex::new(None);

pub fn has_password(secret: &str) -> bool {
    if let Some(known) = SAVED.lock().unwrap().as_ref().and_then(|saved| saved.get(secret)) {
        return *known;
    }
    let name = secret.to_string();
    let found = std::thread::spawn(move || keys::load(&name)).join();
    let found = matches!(found, Ok(Ok(Some(_))));
    SAVED.lock().unwrap().get_or_insert_default().insert(secret.into(), found);
    found
}

pub async fn save_password(secret: &str, password: Option<String>) -> Result<(), String> {
    let name = secret.to_string();
    let saved = tauri::async_runtime::spawn_blocking(move || match password {
        Some(password) => keys::save(&name, &password),
        None => keys::delete(&name),
    });
    let result = saved.await.map_err(|error| error.to_string())?;
    SAVED.lock().unwrap().get_or_insert_default().remove(secret);
    result
}

pub async fn connect(
    address: &str,
    password: Option<String>,
    trust: Option<String>,
    key: Option<String>,
) -> Result<Probe, String> {
    let remote = Remote::parse(address).ok_or("This is not a valid SSH address")?;
    let key = key.filter(|path| !path.is_empty());
    key.as_deref().map_or(Ok(()), check_key)?;
    let secret = remote.secret();
    let key_before = set_key(&secret, key);
    let result = sign_in(&remote, password, trust).await;
    if !matches!(result, Ok(Probe::Connected { .. })) {
        set_key(&secret, key_before);
    }
    result
}

async fn sign_in(remote: &Remote, password: Option<String>, trust: Option<String>) -> Result<Probe, String> {
    let secret = remote.secret();
    let Some(password) = password.filter(|password| !password.is_empty()) else {
        return probe(remote, trust.as_deref()).await;
    };
    let name = secret.clone();
    let before = tauri::async_runtime::spawn_blocking(move || keys::load(&name)).await;
    let before = before.map_err(|error| error.to_string())??;
    save_password(&secret, Some(password)).await?;
    let result = probe(remote, trust.as_deref()).await;
    if !matches!(result, Ok(Probe::Connected { .. })) {
        save_password(&secret, before).await?;
    }
    result
}

fn key_problem(stderr: &str) -> Option<&'static str> {
    if stderr.contains("bad permissions") {
        return Some(
            "SSH refuses this key file because other accounts on this computer can read it. \
             Move it to the .ssh folder of your account or restrict its permissions.",
        );
    }
    let is_unreadable = stderr.contains("invalid format") || stderr.contains("error in libcrypto");
    is_unreadable.then_some("This file is not an OpenSSH key. Keys of PuTTY (.ppk) have to be converted first.")
}

async fn probe(remote: &Remote, trust: Option<&str>) -> Result<Probe, String> {
    let bins: Vec<&str> = PROVIDERS.iter().flat_map(|provider| provider.bins).copied().collect();
    let script = format!(
        "{SETUP}uname -s; printf '%s\\n' \"$HOME\"; for b in {}; do command -v \"$b\" >/dev/null 2>&1 && echo \"$b\"; done; true",
        bins.join(" ")
    );
    let call = Call {
        args: remote.arguments(false, true, &script),
        environment: askpass::environment(&remote.secret(), trust),
    };
    let finished = remote.start(call, None, Duration::from_secs(40)).await?;
    if finished.code == CONNECTION_FAILED {
        return match askpass::unknown_key(&finished.stderr) {
            Some(fingerprint) => Ok(Probe::UnknownHost { fingerprint }),
            None if key_problem(&finished.stderr).is_some() => {
                Err(key_problem(&finished.stderr).unwrap_or_default().into())
            }
            None if finished.stderr.contains("Permission denied") => Ok(Probe::PasswordNeeded),
            None => Err(remote.failure(finished.stderr)),
        };
    }
    let mut lines = finished.stdout.lines();
    let system = lines.next().unwrap_or_default().to_string();
    let home = lines.next().unwrap_or("/").to_string();
    let found: Vec<&str> = lines.collect();
    let agents = PROVIDERS
        .iter()
        .filter(|provider| provider.bins.iter().any(|bin| found.contains(bin)))
        .map(|provider| provider.name.to_string())
        .collect();
    Ok(Probe::Connected { system, home, agents })
}

pub fn known_hosts(home: &Path) -> Vec<String> {
    let config = fs::read_to_string(home.join(".ssh/config")).unwrap_or_default();
    let mut hosts: Vec<String> = config
        .lines()
        .filter_map(|line| {
            let (key, names) = line.trim().split_once([' ', '\t', '='])?;
            key.eq_ignore_ascii_case("host").then(|| names.split_whitespace().map(String::from).collect::<Vec<_>>())
        })
        .flatten()
        .filter(|name| Remote::parse(&format!("ssh://{name}")).is_some())
        .collect();
    hosts.dedup();
    hosts
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_addresses_and_rejects_options() {
        let remote = Remote::parse("ssh://me@box.dev:2222/srv/my app").unwrap();
        assert_eq!(
            (remote.target.as_str(), remote.port, remote.path.as_str()),
            ("me@box.dev", Some(2222), "/srv/my app")
        );
        assert_eq!(Remote::parse("ssh://box").unwrap().path, "/");
        for address in ["/local", "ssh://-oProxyCommand=x/", "ssh:///x", "ssh://a b/", "ssh://a;b/", "ssh://a:x/"] {
            assert!(Remote::parse(address).is_none(), "{address}");
        }
    }

    #[test]
    fn quotes_everything_sent_to_the_remote_shell() {
        let remote = Remote::parse("ssh://box/it's; rm -rf x").unwrap();
        let script = remote.script("claude", &["--model".into(), "$(id)".into()]);
        assert!(script.contains(r"cd '/it'\''s; rm -rf x' && exec 'claude' '--model' '$(id)'"), "{script}");
        assert!(remote.arguments(false, false, "x").contains(&"BatchMode=yes".to_string()));
        assert!(!remote.arguments(false, true, "x").contains(&"BatchMode=yes".to_string()));
        assert_eq!(remote.secret(), "ssh:box:22");
    }

    #[test]
    fn uses_the_chosen_key_only_for_its_computer() {
        set_keys(HashMap::from([
            ("ssh://me@keyed:2222/".into(), "C:/my keys/id".into()),
            ("ssh://me@empty/".into(), String::new()),
        ]));
        let args = |address: &str| Remote::parse(address).unwrap().arguments(false, false, "x");
        let keyed = args("ssh://me@keyed:2222/srv");
        let index = keyed.iter().position(|arg| arg == "-i").unwrap();
        assert_eq!(keyed[index + 1], "C:/my keys/id");
        assert!(index < keyed.iter().position(|arg| arg == "--").unwrap());
        assert!(!args("ssh://me@keyed/").contains(&"-i".to_string()));
        assert!(!args("ssh://me@empty/").contains(&"-i".to_string()));
        assert!(check_key("/no/such/key").is_err() && check_key("~/.ssh/id").is_ok());
    }

    #[test]
    fn lists_hosts_without_patterns() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join(".ssh")).unwrap();
        fs::write(dir.path().join(".ssh/config"), "Host box other\n  HostName 1.2.3.4\nHost *\n  User me\n").unwrap();
        assert_eq!(known_hosts(dir.path()), ["box", "other"]);
    }
}
