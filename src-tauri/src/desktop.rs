//! Claude Desktop as a provider. The desktop app brings its own copy of Claude Code, which is
//! found here. It gets its own settings folder, so its account stays apart from a separately
//! installed Claude Code. The sign-in stored by the desktop app itself is never read.

use crate::environment::Environment;
use crate::process::Process;
use crate::providers::Provider;
use serde_json::Value;
use std::env;
use std::path::{Path, PathBuf};
use std::time::Duration;

pub const ID: &str = "claude-desktop";
const PROGRAM: &str = if cfg!(windows) { "claude.exe" } else { "claude" };
const DEPTH: usize = 4;
const TIMEOUT: Duration = Duration::from_secs(20);

pub fn is_desktop(provider: &Provider) -> bool {
    provider.id == ID
}

pub fn folder(home: &Path) -> PathBuf {
    home.join(".vreno-code").join(ID)
}

pub fn environment(provider: &Provider, base: &Environment) -> Environment {
    let mut environment = base.clone();
    if let Some(home) = env::home_dir().filter(|_| is_desktop(provider)) {
        let folder = folder(&home).to_string_lossy().into_owned();
        environment.variables.insert("CLAUDE_CONFIG_DIR".into(), folder);
        environment.isolated = true;
    }
    environment
}

pub fn is_inherited(name: &str) -> bool {
    let name = name.to_ascii_uppercase();
    name.starts_with("ANTHROPIC_") || name.starts_with("CLAUDE")
}

pub fn locate() -> Option<PathBuf> {
    newest(&roots())
}

fn roots() -> Vec<PathBuf> {
    let mut roots = vec![];
    if let Some(local) = env::var_os("LOCALAPPDATA").map(PathBuf::from) {
        roots.extend(folders(&local.join("Claude-Data")));
        let packages = folders(&local.join("Packages"))
            .into_iter()
            .filter(|path| path.file_name().is_some_and(|name| name.to_string_lossy().starts_with("Claude_")));
        roots.extend(packages.map(|path| path.join("LocalCache/Roaming/Claude")));
    }
    if let Some(roaming) = env::var_os("APPDATA") {
        roots.push(Path::new(&roaming).join("Claude"));
    }
    if let Some(home) = env::home_dir().filter(|_| cfg!(unix)) {
        roots.extend(["Library/Application Support/Claude", ".config/Claude"].map(|path| home.join(path)));
    }
    roots
}

fn folders(path: &Path) -> Vec<PathBuf> {
    let Ok(entries) = path.read_dir() else { return vec![] };
    entries.flatten().map(|entry| entry.path()).filter(|path| path.is_dir()).collect()
}

fn newest(roots: &[PathBuf]) -> Option<PathBuf> {
    roots
        .iter()
        .flat_map(|root| folders(&root.join("claude-code")))
        .filter_map(|folder| Some((version(&folder)?, program_in(&folder, DEPTH)?)))
        .max_by(|(first, _), (second, _)| first.cmp(second))
        .map(|(_, program)| program)
}

fn version(folder: &Path) -> Option<Vec<u32>> {
    folder.file_name()?.to_str()?.split('.').map(|part| part.parse().ok()).collect()
}

fn program_in(folder: &Path, depth: usize) -> Option<PathBuf> {
    let program = folder.join(PROGRAM);
    if program.is_file() {
        return Some(program);
    }
    if depth == 0 {
        return None;
    }
    folders(folder).iter().find_map(|inner| program_in(inner, depth - 1))
}

pub async fn check_sign_in(provider: &Provider) -> Result<(), String> {
    let program = locate().ok_or_else(|| format!("{} is not installed", provider.name))?;
    let folder = env::temp_dir();
    let environment = environment(provider, &Environment::default());
    let args = ["auth", "status"].map(String::from);
    let finished = Process::spawn(&program, &args, &folder.to_string_lossy(), &environment)
        .map_err(|error| format!("Could not start {}: {error}", provider.name))?
        .finish(None, TIMEOUT)
        .await?;
    let status: Value = serde_json::from_str(&finished.stdout).unwrap_or_default();
    if status["loggedIn"] == true {
        Ok(())
    } else {
        Err("Sign in once with the account of your Claude app. After that it connects by itself.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::providers::find;

    #[test]
    fn picks_the_newest_version_that_is_complete() {
        let dir = tempfile::tempdir().unwrap();
        for path in ["2.1.99/abc", "2.1.358/def", "2.2.0/empty", "notes/x"] {
            std::fs::create_dir_all(dir.path().join("claude-code").join(path)).unwrap();
        }
        for path in ["2.1.99/abc", "2.1.358/def", "notes/x"] {
            std::fs::write(dir.path().join("claude-code").join(path).join(PROGRAM), "").unwrap();
        }
        let found = newest(&[dir.path().join("missing"), dir.path().into()]).unwrap();
        assert_eq!(found, dir.path().join("claude-code/2.1.358/def").join(PROGRAM));
    }

    #[test]
    fn keeps_its_account_apart_from_claude_code() {
        let base = Environment::default();
        assert_eq!(environment(find("claude").unwrap(), &base), base);
        let own = environment(find(ID).unwrap(), &base);
        assert!(own.isolated && own.variables["CLAUDE_CONFIG_DIR"].ends_with(ID));
        assert!(is_inherited("ANTHROPIC_BASE_URL") && is_inherited("Claude_Code_X") && !is_inherited("PATH"));
    }
}
