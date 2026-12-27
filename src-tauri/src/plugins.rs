//! Plugins of Claude Code and Codex. The offers of all known marketplaces are read from disk.
//! Installing, removing and updating is always done by the agent's own program and only when
//! the user asks for it.

use crate::environment::Environment;
use crate::extensions::{codex_config, json, object, scan};
use crate::process::Process;
use crate::providers;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

const TIMEOUT: Duration = Duration::from_secs(180);
const CATALOGS: &[&str] = &[".agents/plugins/marketplace.json", ".claude-plugin/marketplace.json"];

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Offer {
    id: String,
    name: String,
    description: String,
    marketplace: String,
    agent: &'static str,
    installed: bool,
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Action {
    Install,
    Remove,
    AddMarketplace,
    Update,
}

pub fn offers(home: &Path) -> Vec<Offer> {
    let installed = scan(home, None, vec![]).plugins;
    let installed: HashSet<(&str, &str)> = installed.iter().map(|p| (p.agent, p.id.as_str())).collect();
    let mut seen = HashSet::new();
    let mut offers = vec![];
    for (agent, root) in marketplaces(home) {
        let Some(catalog) = CATALOGS.iter().map(|file| root.join(file)).find(|file| file.is_file()) else { continue };
        let catalog = json(catalog);
        let market = catalog["name"].as_str().unwrap_or_default();
        for plugin in catalog["plugins"].as_array().into_iter().flatten() {
            let Some(name) = plugin["name"].as_str() else { continue };
            let id = format!("{name}@{market}");
            if plugin["policy"]["installation"] == "NOT_AVAILABLE" || !seen.insert((agent, id.clone())) {
                continue;
            }
            offers.push(Offer {
                installed: installed.contains(&(agent, id.as_str())),
                id,
                name: name.into(),
                description: description(&root, plugin),
                marketplace: catalog["interface"]["displayName"].as_str().unwrap_or(market).into(),
                agent,
            });
        }
    }
    offers.sort_by_cached_key(|offer| offer.name.to_lowercase());
    offers
}

pub async fn change(agent: &str, action: Action, target: &str) -> Result<(), String> {
    let provider = providers::find(agent).ok_or("Unknown agent")?;
    let args = arguments(agent, action, target)?;
    let program = providers::locate(provider).ok_or_else(|| format!("{} is not installed", provider.name))?;
    let folder = std::env::temp_dir();
    let process = Process::spawn(&program, &args, &folder.to_string_lossy(), &Environment::default())
        .map_err(|error| error.to_string())?;
    let finished = process.finish(None, TIMEOUT).await?;
    if finished.code == Some(0) {
        return Ok(());
    }
    let reason = if finished.stderr.is_empty() { finished.stdout.trim() } else { &finished.stderr };
    Err(if reason.is_empty() { format!("{} reported an error", provider.name) } else { reason.into() })
}

fn arguments(agent: &str, action: Action, target: &str) -> Result<Vec<String>, String> {
    let target = target.trim();
    let needs_target = !matches!(action, Action::Update);
    if needs_target && (target.is_empty() || target.starts_with('-') || target.contains(['"', '\n', '%'])) {
        return Err("This is not a valid name or address".into());
    }
    let words: &[&str] = match (agent, action) {
        ("claude", Action::Install) => &["install"],
        ("claude", Action::Remove) => &["uninstall"],
        ("claude", Action::Update) => &["marketplace", "update"],
        ("codex", Action::Install) => &["add"],
        ("codex", Action::Remove) => &["remove"],
        ("codex", Action::Update) => &["marketplace", "upgrade"],
        ("claude" | "codex", Action::AddMarketplace) => &["marketplace", "add"],
        _ => return Err("This agent has no plugins".into()),
    };
    let target = needs_target.then_some(target);
    Ok(["plugin"].iter().chain(words).copied().chain(target).map(Into::into).collect())
}

fn marketplaces(home: &Path) -> Vec<(&'static str, PathBuf)> {
    let known = json(home.join(".claude/plugins/known_marketplaces.json"));
    let claude = known.as_object().into_iter().flatten().filter_map(|(_, market)| market["installLocation"].as_str());
    let mut found: Vec<(&str, PathBuf)> = claude.map(|path| ("claude", path.into())).collect();
    let data = home.join(".codex/.tmp");
    found.push(("codex", data.join("plugins")));
    let config = codex_config(home);
    let local = object(&config, "marketplaces").filter_map(|(_, market)| market["source"].as_str());
    found.extend(local.map(|path| ("codex", path.into())));
    let downloaded = fs::read_dir(data.join("marketplaces")).into_iter().flatten().flatten();
    found.extend(downloaded.map(|entry| ("codex", entry.path())));
    found
}

fn description(root: &Path, plugin: &Value) -> String {
    if let Some(text) = plugin["description"].as_str() {
        return text.into();
    }
    let path = plugin["source"].as_str().or_else(|| plugin["source"]["path"].as_str());
    let Some(path) = path.filter(|path| !path.contains("..")) else { return String::new() };
    let details = json(root.join(path.trim_start_matches("./")).join(".codex-plugin/plugin.json"));
    details["description"].as_str().unwrap_or_default().into()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_offers_of_both_agents() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path();
        let write = |path: &str, text: &str| {
            fs::create_dir_all(home.join(path).parent().unwrap()).unwrap();
            fs::write(home.join(path), text).unwrap();
        };
        let market = home.join("market").to_string_lossy().replace('\\', "/");
        write(".claude/plugins/known_marketplaces.json", &format!(r#"{{"m": {{"installLocation": "{market}"}}}}"#));
        write("market/.claude-plugin/marketplace.json", r#"{"name":"m","plugins":[{"name":"b","description":"B"}]}"#);
        write(
            ".codex/.tmp/plugins/.agents/plugins/marketplace.json",
            r#"{"name":"c","interface":{"displayName":"Official"},"plugins":[
                {"name":"a","source":{"path":"./plugins/a"}},{"name":"x","policy":{"installation":"NOT_AVAILABLE"}}]}"#,
        );
        write(".codex/.tmp/plugins/plugins/a/.codex-plugin/plugin.json", r#"{"description":"A"}"#);
        write(".codex/config.toml", "[plugins.\"a@c\"]\nenabled = true\n");
        write(".codex/plugins/cache/c/a/1/x", "");
        let offers = offers(home);
        let short: Vec<_> = offers.iter().map(|o| (o.id.as_str(), o.description.as_str(), o.installed)).collect();
        assert_eq!(short, [("a@c", "A", true), ("b@m", "B", false)]);
        assert_eq!(offers[0].marketplace, "Official");
    }

    #[test]
    fn builds_only_safe_commands() {
        assert_eq!(arguments("claude", Action::Install, "a@b").unwrap(), ["plugin", "install", "a@b"]);
        assert_eq!(arguments("codex", Action::Update, "").unwrap(), ["plugin", "marketplace", "upgrade"]);
        assert!(arguments("claude", Action::Install, "--yes").is_err());
        assert!(arguments("codex", Action::Remove, "").is_err());
        assert!(arguments("qwen", Action::Install, "a").is_err());
    }
}
