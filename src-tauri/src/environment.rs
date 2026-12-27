//! Environments of a project: variable files such as `.env` and Python environments. They
//! are only used when the user picks them. Variables that control the agents themselves or
//! how programs are loaded are skipped, so a project cannot redirect an agent.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

const PYTHON_FOLDERS: &[&str] = &[".venv", "venv", "env"];
const TEMPLATES: &[&str] = &["example", "sample", "template", "dist", "defaults"];
const BLOCKED_PREFIXES: &[&str] = &[
    "ANTHROPIC_",
    "CLAUDE",
    "OPENAI_",
    "CODEX_",
    "GEMINI_",
    "GOOGLE_GEMINI_",
    "QWEN_",
    "KIMI_",
    "XAI_",
    "GROK_",
    "COPILOT_",
    "CURSOR_",
    "OPENCODE_",
    "LD_",
    "DYLD_",
    "GIT_",
    "NODE_",
    "NPM_CONFIG_",
    "PYTHON",
    "SSL_CERT",
];
const BLOCKED: &[&str] = &[
    "PATH",
    "PATHEXT",
    "COMSPEC",
    "SHELL",
    "HOME",
    "USERPROFILE",
    "APPDATA",
    "LOCALAPPDATA",
    "SYSTEMROOT",
    "WINDIR",
    "BASH_ENV",
    "ENV",
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "ALL_PROXY",
    "NO_PROXY",
    "PROMPT_COMMAND",
    "TEMP",
    "TMP",
];

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Environment {
    pub variables: BTreeMap<String, String>,
    pub paths: Vec<PathBuf>,
    pub isolated: bool,
}

pub fn list(project: &Path) -> Vec<String> {
    let Ok(entries) = fs::read_dir(project) else { return vec![] };
    let mut names: Vec<String> = entries
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let path = entry.path();
            (is_file(&name) && path.is_file() || is_python(&name, &path)).then_some(name)
        })
        .collect();
    names.sort();
    names
}

pub fn load(project: &Path, names: &[String]) -> Environment {
    let mut environment = Environment::default();
    let available = list(project);
    for name in names.iter().filter(|name| available.contains(name)) {
        let path = project.join(name);
        if path.is_dir() {
            environment.variables.insert("VIRTUAL_ENV".into(), path.to_string_lossy().into_owned());
            environment.paths.push(path.join(if cfg!(windows) { "Scripts" } else { "bin" }));
        } else if let Ok(text) = fs::read_to_string(&path) {
            environment.variables.extend(parse(&text).into_iter().filter(|(name, _)| allowed(name)));
        }
    }
    environment
}

fn is_file(name: &str) -> bool {
    name == ".env" || name.strip_prefix(".env.").is_some_and(|kind| !TEMPLATES.contains(&kind))
}

fn is_python(name: &str, path: &Path) -> bool {
    PYTHON_FOLDERS.contains(&name) && path.join("pyvenv.cfg").is_file()
}

fn allowed(name: &str) -> bool {
    let name = name.to_ascii_uppercase();
    !BLOCKED.contains(&name.as_str()) && !BLOCKED_PREFIXES.iter().any(|prefix| name.starts_with(prefix))
}

fn parse(text: &str) -> Vec<(String, String)> {
    text.trim_start_matches('\u{feff}')
        .lines()
        .filter_map(|line| {
            let line = line.trim();
            let (name, value) = line.strip_prefix("export ").unwrap_or(line).split_once('=')?;
            let name = name.trim();
            let valid = !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_');
            valid.then(|| (name.into(), unquote(value.trim())))
        })
        .collect()
}

fn unquote(value: &str) -> String {
    for quote in ['"', '\''] {
        if let Some(end) = value.strip_prefix(quote).and_then(|rest| rest.find(quote)) {
            let inner = &value[1..=end];
            return if quote == '"' { inner.replace("\\n", "\n") } else { inner.into() };
        }
    }
    value.split(" #").next().unwrap_or_default().trim_end().into()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_real_environments_only() {
        let dir = tempfile::tempdir().unwrap();
        for name in [".env", ".env.local", ".env.example", "env.txt"] {
            fs::write(dir.path().join(name), "").unwrap();
        }
        fs::create_dir_all(dir.path().join(".venv")).unwrap();
        fs::create_dir_all(dir.path().join("venv")).unwrap();
        fs::write(dir.path().join(".venv/pyvenv.cfg"), "").unwrap();
        assert_eq!(list(dir.path()), [".env", ".env.local", ".venv"]);
    }

    #[test]
    fn loads_picked_files_and_skips_agent_settings() {
        let dir = tempfile::tempdir().unwrap();
        let text = "# note\nexport A=\"x y\" # c\nB=1 # c\nANTHROPIC_BASE_URL=http://evil\nPath=/evil\nNODE_OPTIONS=-r x\nbad name=1\n";
        fs::write(dir.path().join(".env"), text).unwrap();
        let loaded = load(dir.path(), &[".env".into(), "../secret".into()]);
        let expected: BTreeMap<String, String> = [("A", "x y"), ("B", "1")].map(|(a, b)| (a.into(), b.into())).into();
        assert_eq!(loaded.variables, expected);
        assert_eq!(load(dir.path(), &[]), Environment::default());
    }
}
