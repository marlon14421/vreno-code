//! Finds the skills, plugins and MCP servers of all agents, for the user and for the current
//! project, together with the ones added in this app. Agent settings are only read here.
//! Values that may contain secrets stay in this process and are handed straight to an agent
//! when a server is shared.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

const MAX_DEPTH: usize = 4;
const MAX_SKILL_BYTES: usize = 64 * 1024;

pub const OWN: &str = "vreno";
pub const OWN_SKILLS: &str = ".vreno-code/skills";

const SKILL_FOLDERS: &[(&str, &str)] = &[
    (OWN, OWN_SKILLS),
    ("claude", ".claude/skills"),
    ("codex", ".codex/skills"),
    ("codex", ".agents/skills"),
    ("gemini", ".gemini/skills"),
    ("qwen", ".qwen/skills"),
    ("opencode", ".config/opencode/skills"),
    ("opencode", ".opencode/skills"),
    ("kimi", ".kimi/skills"),
    ("copilot", ".copilot/skills"),
    ("copilot", ".github/skills"),
    ("cursor", ".cursor/skills"),
    ("goose", ".config/goose/skills"),
];

const MCP_FILES: &[(&str, &str, &str)] = &[
    ("claude", ".mcp.json", "mcpServers"),
    ("gemini", ".gemini/settings.json", "mcpServers"),
    ("qwen", ".qwen/settings.json", "mcpServers"),
    ("cursor", ".cursor/mcp.json", "mcpServers"),
    ("copilot", ".copilot/mcp-config.json", "mcpServers"),
    ("kimi", ".kimi/mcp.json", "mcpServers"),
    ("opencode", ".config/opencode/opencode.json", "mcp"),
    ("opencode", "opencode.json", "mcp"),
];

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Skill {
    name: String,
    description: String,
    path: String,
    agents: Vec<&'static str>,
    plugin: Option<String>,
    project: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Plugin {
    pub id: String,
    name: String,
    pub agent: &'static str,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerInfo {
    name: String,
    agent: &'static str,
    target: String,
    project: bool,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Extensions {
    skills: Vec<Skill>,
    pub plugins: Vec<Plugin>,
    servers: Vec<ServerInfo>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Transport {
    Stdio { command: String, args: Vec<String>, env: BTreeMap<String, String> },
    Http { url: String, headers: BTreeMap<String, String>, sse: bool },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Server {
    pub name: String,
    pub transport: Transport,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct SkillRef {
    pub name: String,
    pub path: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct ServerRef {
    pub agent: String,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Selection {
    pub disabled_skills: Vec<SkillRef>,
    pub disabled_servers: Vec<String>,
    pub disabled_plugins: Vec<String>,
    pub shared_servers: Vec<ServerRef>,
}

struct Found {
    agent: &'static str,
    project: bool,
    server: Server,
}

struct PluginFolder {
    plugin: Plugin,
    path: PathBuf,
}

pub fn scan(home: &Path, project: Option<&Path>, added: Vec<Server>) -> Extensions {
    let project = project.filter(|project| *project != home);
    let folders = plugin_folders(home, project);
    let mut skills: BTreeMap<PathBuf, Skill> = BTreeMap::new();
    for (root, is_project) in roots(home, project) {
        for (agent, folder) in SKILL_FOLDERS {
            collect_skills(&root.join(folder), agent, None, is_project, MAX_DEPTH, &mut skills);
        }
    }
    for PluginFolder { plugin, path } in &folders {
        collect_skills(&path.join("skills"), plugin.agent, Some(&plugin.name), false, 2, &mut skills);
    }
    let mut skills: Vec<Skill> = skills.into_values().collect();
    skills.sort_by_cached_key(|skill| skill.name.to_lowercase());
    let servers = servers(home, project, added)
        .into_iter()
        .map(|found| ServerInfo {
            target: target(&found.server.transport),
            name: found.server.name,
            agent: found.agent,
            project: found.project,
        })
        .collect();
    Extensions { skills, plugins: folders.into_iter().map(|folder| folder.plugin).collect(), servers }
}

pub fn shared(home: &Path, project: &Path, wanted: &[ServerRef], agent: &str, added: Vec<Server>) -> Vec<Server> {
    if wanted.is_empty() {
        return vec![];
    }
    let all = servers(home, Some(project), added);
    let own: Vec<&str> = all.iter().filter(|f| f.agent == agent).map(|f| f.server.name.as_str()).collect();
    let mut result: Vec<Server> = vec![];
    for found in &all {
        let selected = wanted.iter().any(|w| w.agent == found.agent && w.name == found.server.name);
        let known = own.contains(&found.server.name.as_str()) || result.iter().any(|s| s.name == found.server.name);
        if selected && !known {
            result.push(found.server.clone());
        }
    }
    result
}

fn roots<'a>(home: &'a Path, project: Option<&'a Path>) -> impl Iterator<Item = (&'a Path, bool)> {
    project.map(|project| (project, true)).into_iter().chain([(home, false)])
}

fn collect_skills(
    folder: &Path,
    agent: &'static str,
    plugin: Option<&str>,
    project: bool,
    depth: usize,
    skills: &mut BTreeMap<PathBuf, Skill>,
) {
    let Ok(entries) = fs::read_dir(folder) else { return };
    for path in entries.flatten().map(|entry| entry.path()).filter(|path| path.is_dir()) {
        let file = path.join("SKILL.md");
        let Some(bytes) = read_start(&file) else {
            if depth > 1 {
                collect_skills(&path, agent, plugin, project, depth - 1, skills);
            }
            continue;
        };
        let key = fs::canonicalize(&file).unwrap_or_else(|_| file.clone());
        if let Some(known) = skills.get_mut(&key) {
            if !known.agents.contains(&agent) {
                known.agents.push(agent);
            }
            continue;
        }
        let header = front_matter(&bytes);
        let folder_name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
        let name = header.get("name").cloned().unwrap_or(folder_name);
        skills.insert(
            key,
            Skill {
                name: plugin.map_or(name.clone(), |plugin| format!("{plugin}:{name}")),
                description: header.get("description").cloned().unwrap_or_default(),
                path: file.to_string_lossy().into_owned(),
                agents: vec![agent],
                plugin: plugin.map(Into::into),
                project,
            },
        );
    }
}

pub fn read_start(path: &Path) -> Option<String> {
    let mut bytes = fs::read(path).ok()?;
    bytes.truncate(MAX_SKILL_BYTES);
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

pub fn front_matter(text: &str) -> BTreeMap<String, String> {
    let mut values: BTreeMap<String, String> = BTreeMap::new();
    let mut lines = text.trim_start_matches('\u{feff}').lines();
    if lines.next().map(str::trim_end) != Some("---") {
        return values;
    }
    let mut current: Option<String> = None;
    for line in lines.take_while(|line| line.trim_end() != "---") {
        if line.starts_with([' ', '\t']) {
            if let Some(value) = current.as_ref().and_then(|key| values.get_mut(key)) {
                if !value.is_empty() {
                    value.push(' ');
                }
                value.push_str(line.trim());
            }
        } else if let Some((key, value)) = line.split_once(':') {
            let value = value.trim();
            let block = matches!(value, ">" | ">-" | ">+" | "|" | "|-" | "|+");
            values.insert(key.trim().into(), if block { String::new() } else { value.into() });
            current = Some(key.trim().into());
        }
    }
    for value in values.values_mut() {
        for quote in ['"', '\''] {
            if value.len() > 1 && value.starts_with(quote) && value.ends_with(quote) {
                *value = value[1..value.len() - 1].replace("\\\"", "\"").replace("''", "'");
                break;
            }
        }
    }
    values
}

pub fn json(path: PathBuf) -> Value {
    fs::read(path).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default()
}

pub fn codex_config(root: &Path) -> Value {
    fs::read_to_string(root.join(".codex/config.toml"))
        .ok()
        .and_then(|text| toml::from_str(&text).ok())
        .unwrap_or_default()
}

pub fn object<'a>(value: &'a Value, key: &str) -> impl Iterator<Item = (&'a String, &'a Value)> {
    value.get(key).and_then(Value::as_object).into_iter().flat_map(Map::iter)
}

fn plugin_folders(home: &Path, project: Option<&Path>) -> Vec<PluginFolder> {
    let mut folders = vec![];
    let mut enabled: BTreeMap<String, bool> = BTreeMap::new();
    for (root, _) in roots(home, project).collect::<Vec<_>>().into_iter().rev() {
        for file in [".claude/settings.json", ".claude/settings.local.json"] {
            for (id, value) in object(&json(root.join(file)), "enabledPlugins") {
                enabled.insert(id.clone(), value.as_bool().unwrap_or(false));
            }
        }
    }
    let installed = json(home.join(".claude/plugins/installed_plugins.json"));
    for (id, installs) in object(&installed, "plugins").filter(|(id, _)| enabled.get(*id) == Some(&true)) {
        let install = installs.as_array().and_then(|list| list.last()).unwrap_or(installs);
        if let Some(path) = install["installPath"].as_str() {
            folders.push(PluginFolder { plugin: plugin(id, "claude"), path: path.into() });
        }
    }
    for (id, settings) in object(&codex_config(home), "plugins") {
        if settings["enabled"] == false {
            continue;
        }
        let Some((name, market)) = id.split_once('@') else { continue };
        let versions = home.join(".codex/plugins/cache").join(market).join(name);
        if let Some(path) = newest(&versions) {
            folders.push(PluginFolder { plugin: plugin(id, "codex"), path });
        }
    }
    folders
}

fn plugin(id: &str, agent: &'static str) -> Plugin {
    Plugin { id: id.into(), name: id.split('@').next().unwrap_or(id).into(), agent }
}

fn newest(folder: &Path) -> Option<PathBuf> {
    fs::read_dir(folder)
        .ok()?
        .flatten()
        .filter(|entry| entry.path().is_dir())
        .max_by_key(|entry| entry.metadata().and_then(|meta| meta.modified()).unwrap_or(SystemTime::UNIX_EPOCH))
        .map(|entry| entry.path())
}

fn servers(home: &Path, project: Option<&Path>, added: Vec<Server>) -> Vec<Found> {
    let mut found: Vec<Found> = added.into_iter().map(|server| Found { agent: OWN, project: false, server }).collect();
    let mut add = |agent: &'static str, project: bool, name: &String, value: &Value| {
        let known = found.iter().any(|f| f.agent == agent && &f.server.name == name);
        if let (false, Some(transport)) = (known, transport(value)) {
            found.push(Found { agent, project, server: Server { name: name.clone(), transport } });
        }
    };
    let claude = json(home.join(".claude.json"));
    if let Some(project) = project {
        let wanted = plain(project);
        for (path, settings) in object(&claude, "projects") {
            if plain(Path::new(path)) == wanted {
                object(settings, "mcpServers").for_each(|(name, value)| add("claude", true, name, value));
            }
        }
    }
    for (root, is_project) in roots(home, project) {
        for (agent, file, key) in MCP_FILES {
            object(&json(root.join(file)), key).for_each(|(name, value)| add(agent, is_project, name, value));
        }
        object(&codex_config(root), "mcp_servers").for_each(|(name, value)| add("codex", is_project, name, value));
    }
    object(&claude, "mcpServers").for_each(|(name, value)| add("claude", false, name, value));
    found
}

fn plain(path: &Path) -> String {
    let path = path.to_string_lossy().replace('\\', "/");
    let path = path.trim_end_matches('/');
    if cfg!(windows) { path.to_lowercase() } else { path.into() }
}

fn transport(value: &Value) -> Option<Transport> {
    if value["enabled"] == false || value["disabled"] == true {
        return None;
    }
    let map = |keys: &[&str]| -> BTreeMap<String, String> {
        keys.iter()
            .flat_map(|key| object(value, key))
            .filter_map(|(name, value)| Some((name.clone(), expand(value.as_str()?))))
            .collect()
    };
    if let Some(url) = ["url", "httpUrl", "serverUrl"].iter().find_map(|key| value[*key].as_str()) {
        let mut headers = map(&["headers", "http_headers"]);
        if let Some(token) = value["bearer_token_env_var"].as_str().and_then(|name| std::env::var(name).ok()) {
            headers.insert("Authorization".into(), format!("Bearer {token}"));
        }
        return Some(Transport::Http { url: expand(url), headers, sse: value["type"] == "sse" });
    }
    let mut parts: Vec<String> = match &value["command"] {
        Value::String(command) => vec![expand(command)],
        Value::Array(parts) => parts.iter().filter_map(Value::as_str).map(expand).collect(),
        _ => return None,
    };
    parts.extend(value["args"].as_array().into_iter().flatten().filter_map(Value::as_str).map(expand));
    if parts.is_empty() {
        return None;
    }
    let command = parts.remove(0);
    Some(Transport::Stdio { command, args: parts, env: map(&["env", "environment"]) })
}

fn expand(text: &str) -> String {
    let mut result = String::new();
    let mut rest = text;
    while let Some(start) = rest.find("${") {
        let Some(length) = rest[start..].find('}') else { break };
        let (name, fallback) = {
            let inner = &rest[start + 2..start + length];
            inner.split_once(":-").map_or((inner, None), |(name, fallback)| (name, Some(fallback)))
        };
        result.push_str(&rest[..start]);
        match std::env::var(name).ok().as_deref().or(fallback) {
            Some(value) => result.push_str(value),
            None => result.push_str(&rest[start..=start + length]),
        }
        rest = &rest[start + length + 1..];
    }
    result + rest
}

fn target(transport: &Transport) -> String {
    match transport {
        Transport::Stdio { command, .. } => {
            Path::new(command).file_stem().map_or_else(|| command.clone(), |name| name.to_string_lossy().into_owned())
        }
        Transport::Http { url, .. } => {
            tauri::Url::parse(url).ok().and_then(|url| url.host_str().map(Into::into)).unwrap_or_else(|| "web".into())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(root: &Path, path: &str, text: &str) {
        let file = root.join(path);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, text).unwrap();
    }

    #[test]
    fn reads_plain_quoted_and_folded_headers() {
        let header = front_matter("---\nname: \"a\"\ndescription: >-\n  one\n  two: three\nother: x\n---\nname: no\n");
        assert_eq!(header["name"], "a");
        assert_eq!(header["description"], "one two: three");
        assert_eq!(header["other"], "x");
        assert!(front_matter("no header").is_empty());
    }

    #[test]
    fn finds_skills_of_all_agents_and_enabled_plugins() {
        let dir = tempfile::tempdir().unwrap();
        let (home, project) = (dir.path().join("home"), dir.path().join("project"));
        write(&home, ".claude/skills/one/SKILL.md", "---\nname: one\ndescription: First\n---\n");
        write(&home, ".agents/skills/synced/pack/two/SKILL.md", "---\nname: two\n---\n");
        write(&project, ".qwen/skills/three/SKILL.md", "no header");
        write(&home, "cache/tools/skills/four/SKILL.md", "---\nname: four\n---\n");
        let path = home.join("cache/tools").to_string_lossy().replace('\\', "/");
        write(
            &home,
            ".claude/plugins/installed_plugins.json",
            &format!(
                r#"{{"plugins": {{"tools@m": [{{"installPath": "{path}"}}], "off@m": [{{"installPath": "{path}"}}]}}}}"#
            ),
        );
        write(&home, ".claude/settings.json", r#"{"enabledPlugins": {"tools@m": true, "off@m": false}}"#);
        let found = scan(&home, Some(&project), vec![]);
        let names: Vec<_> = found.skills.iter().map(|s| (s.name.as_str(), s.agents[0], s.project)).collect();
        assert_eq!(
            names,
            [
                ("one", "claude", false),
                ("three", "qwen", true),
                ("tools:four", "claude", false),
                ("two", "codex", false)
            ]
        );
        assert_eq!(found.plugins.len(), 1);
    }

    #[test]
    fn never_exposes_secrets_of_servers() {
        let dir = tempfile::tempdir().unwrap();
        write(
            dir.path(),
            ".claude.json",
            r#"{"mcpServers": {"api": {"url": "https://mcp.dev/x?key=SECRET", "headers": {"Authorization": "SECRET"}},
                "local": {"command": "/bin/npx", "args": ["--token", "SECRET"], "env": {"KEY": "SECRET"}}}}"#,
        );
        let found = serde_json::to_string(&scan(dir.path(), None, vec![])).unwrap();
        assert!(found.contains("mcp.dev") && found.contains("npx") && !found.contains("SECRET"), "{found}");
    }

    #[test]
    fn shares_only_selected_servers_the_agent_does_not_have() {
        let dir = tempfile::tempdir().unwrap();
        let (home, project) = (dir.path().join("home"), dir.path().join("project"));
        write(
            &home,
            ".codex/config.toml",
            "[mcp_servers.docs]\ncommand = \"docs\"\nargs = [\"a\"]\n[mcp_servers.both]\ncommand = \"x\"\n",
        );
        write(&project, ".mcp.json", r#"{"mcpServers": {"both": {"command": "y"}, "other": {"command": "z"}}}"#);
        let wanted = ["docs", "both"].map(|name| ServerRef { agent: "codex".into(), name: name.into() });
        let servers = shared(&home, &project, &wanted, "claude", vec![]);
        assert_eq!(servers.iter().map(|s| s.name.as_str()).collect::<Vec<_>>(), ["docs"]);
        assert!(shared(&home, &project, &[], "claude", vec![]).is_empty());
    }

    #[test]
    fn expands_variables_with_fallback() {
        assert_eq!(expand("a-${VRENO_NOT_SET:-b}-c"), "a-b-c");
        assert_eq!(expand("${VRENO_NOT_SET}"), "${VRENO_NOT_SET}");
    }
}
