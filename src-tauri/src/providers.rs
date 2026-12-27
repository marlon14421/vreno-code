//! Catalog of supported coding agents and the search that finds them on this computer.
//! Detection only looks at the file system, so it finishes within milliseconds.

use crate::agents::Protocol;
use crate::desktop;
use serde::Serialize;
use std::collections::HashSet;
use std::env;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

pub struct Provider {
    pub id: &'static str,
    pub name: &'static str,
    pub vendor: &'static str,
    pub bins: &'static [&'static str],
    pub protocol: Protocol,
    pub args: &'static [&'static str],
    pub login: &'static [&'static str],
    pub website: &'static str,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderInfo {
    pub id: &'static str,
    pub name: &'static str,
    pub vendor: &'static str,
    pub website: &'static str,
    pub path: Option<String>,
}

macro_rules! acp {
    ($id:literal, $name:literal, $vendor:literal, $bins:expr, $args:expr, $login:expr, $site:literal) => {
        Provider {
            id: $id,
            name: $name,
            vendor: $vendor,
            bins: &$bins,
            protocol: Protocol::Acp,
            args: &$args,
            login: &$login,
            website: $site,
        }
    };
}

pub static PROVIDERS: &[Provider] = &[
    Provider {
        id: "claude",
        name: "Claude Code",
        vendor: "Anthropic",
        bins: &["claude"],
        protocol: Protocol::Claude,
        args: &[],
        login: &["auth", "login"],
        website: "https://code.claude.com",
    },
    Provider {
        id: desktop::ID,
        name: "Claude Desktop",
        vendor: "Anthropic",
        bins: &[],
        protocol: Protocol::Claude,
        args: &[],
        login: &["auth", "login"],
        website: "https://claude.com/download",
    },
    Provider {
        id: "codex",
        name: "Codex",
        vendor: "OpenAI",
        bins: &["codex"],
        protocol: Protocol::Codex,
        args: &["app-server"],
        login: &["login"],
        website: "https://developers.openai.com/codex",
    },
    acp!("gemini", "Gemini CLI", "Google", ["gemini"], ["--acp"], [], "https://geminicli.com"),
    acp!(
        "antigravity",
        "Antigravity",
        "Google",
        ["antigravity"],
        ["acp", "--process-per-session"],
        [],
        "https://antigravity.google"
    ),
    acp!("opencode", "OpenCode", "OpenCode", ["opencode"], ["acp"], ["auth", "login"], "https://opencode.ai"),
    acp!("qwen", "Qwen Code", "Alibaba", ["qwen"], ["--acp"], [], "https://qwenlm.github.io/qwen-code-docs"),
    acp!("kimi", "Kimi Code", "Moonshot AI", ["kimi"], ["acp"], ["login"], "https://moonshotai.github.io/kimi-code"),
    acp!("grok", "Grok Build", "xAI", ["grok"], ["agent", "stdio"], ["login"], "https://x.ai/cli"),
    acp!(
        "copilot",
        "GitHub Copilot",
        "GitHub",
        ["copilot"],
        ["--acp"],
        ["login"],
        "https://github.com/features/copilot/cli"
    ),
    acp!("cursor", "Cursor", "Cursor", ["cursor-agent"], ["acp"], ["login"], "https://cursor.com/docs/cli/acp"),
    acp!("goose", "goose", "Block", ["goose"], ["acp"], ["configure"], "https://block.github.io/goose"),
    acp!("cline", "Cline", "Cline", ["cline"], ["--acp"], ["auth"], "https://cline.bot/cli"),
    acp!("kilo", "Kilo", "Kilo", ["kilo"], ["acp"], ["auth", "login"], "https://kilo.ai"),
    acp!("auggie", "Auggie", "Augment Code", ["auggie"], ["--acp"], ["login"], "https://www.augmentcode.com"),
    acp!("vibe", "Mistral Vibe", "Mistral AI", ["vibe-acp"], [], [], "https://mistral.ai/products/vibe"),
    acp!("junie", "Junie", "JetBrains", ["junie"], ["--acp=true"], [], "https://junie.jetbrains.com"),
    acp!("kiro", "Kiro", "AWS", ["kiro-cli"], ["acp"], ["login"], "https://kiro.dev/docs/cli/acp"),
];

pub fn find(id: &str) -> Option<&'static Provider> {
    PROVIDERS.iter().find(|provider| provider.id == id)
}

pub fn detect() -> Vec<ProviderInfo> {
    PROVIDERS
        .iter()
        .map(|provider| ProviderInfo {
            id: provider.id,
            name: provider.name,
            vendor: provider.vendor,
            website: provider.website,
            path: locate(provider).map(|path| path.to_string_lossy().into_owned()),
        })
        .collect()
}

pub fn locate(provider: &Provider) -> Option<PathBuf> {
    if desktop::is_desktop(provider) { desktop::locate() } else { locate_in(provider.bins, search_dirs()) }
}

pub fn locate_program(name: &str) -> Option<PathBuf> {
    let path = Path::new(name);
    if path.is_absolute() {
        return Some(path.into());
    }
    let plain = name.strip_suffix(".exe").or_else(|| name.strip_suffix(".cmd")).unwrap_or(name);
    locate_in(&[plain], search_dirs())
}

fn locate_in(bins: &[&str], dirs: &[PathBuf]) -> Option<PathBuf> {
    let extensions: &[&str] = if cfg!(windows) { &["exe", "cmd", "bat"] } else { &[""] };
    dirs.iter().find_map(|dir| {
        bins.iter().find_map(|bin| {
            extensions
                .iter()
                .map(|extension| {
                    let name = if extension.is_empty() { bin.to_string() } else { format!("{bin}.{extension}") };
                    dir.join(name)
                })
                .find(|path| runnable(path))
        })
    })
}

#[cfg(unix)]
fn runnable(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    path.metadata().is_ok_and(|meta| meta.is_file() && meta.permissions().mode() & 0o111 != 0)
}

#[cfg(not(unix))]
fn runnable(path: &Path) -> bool {
    path.is_file()
}

pub fn search_dirs() -> &'static [PathBuf] {
    static DIRS: OnceLock<Vec<PathBuf>> = OnceLock::new();
    DIRS.get_or_init(|| {
        let mut dirs: Vec<PathBuf> =
            env::var_os("PATH").map(|path| env::split_paths(&path).collect()).unwrap_or_default();
        if let Some(home) = env::home_dir() {
            dirs.extend(
                [
                    ".local/bin",
                    ".claude/local",
                    ".opencode/bin",
                    ".bun/bin",
                    ".cargo/bin",
                    ".npm-global/bin",
                    ".volta/bin",
                    ".grok/bin",
                    ".kimi/bin",
                    "go/bin",
                    "scoop/shims",
                    "Library/pnpm",
                    ".local/share/pnpm",
                ]
                .map(|dir| home.join(dir)),
            );
            if let Ok(versions) = home.join(".nvm/versions/node").read_dir() {
                dirs.extend(versions.flatten().map(|version| version.path().join("bin")));
            }
        }
        if let Some(roaming) = env::var_os("APPDATA") {
            dirs.push(Path::new(&roaming).join("npm"));
        }
        if let Some(local) = env::var_os("LOCALAPPDATA").map(PathBuf::from) {
            dirs.extend(["pnpm", "Microsoft/WinGet/Links", "Programs/OpenAI/Codex/bin"].map(|dir| local.join(dir)));
        }
        if cfg!(unix) {
            dirs.extend(["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"].map(PathBuf::from));
        }
        let mut seen = HashSet::new();
        dirs.retain(|dir| dir.is_absolute() && seen.insert(dir.clone()));
        dirs
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn provider_ids_are_unique() {
        let ids: HashSet<_> = PROVIDERS.iter().map(|provider| provider.id).collect();
        assert_eq!(ids.len(), PROVIDERS.len());
    }

    #[test]
    fn finds_an_installed_program() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join(if cfg!(windows) { "demo.cmd" } else { "demo" });
        std::fs::write(&file, "").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        assert_eq!(locate_in(&["demo"], &[dir.path().into()]), Some(file));
        assert_eq!(locate_in(&["missing"], &[dir.path().into()]), None);
    }
}
