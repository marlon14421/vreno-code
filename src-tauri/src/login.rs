//! Opens a visible terminal with the agent's own sign-in command. Vreno Code never sees,
//! stores or forwards any credentials.

use crate::desktop;
use crate::environment::Environment;
use crate::providers::{Provider, locate};
use std::process::Command;

pub fn open(provider: &Provider) -> Result<(), String> {
    let program = locate(provider).ok_or_else(|| format!("{} is not installed", provider.name))?;
    let environment = desktop::environment(provider, &Environment::default());
    terminal(&program.to_string_lossy(), provider.login, &environment)
        .map_err(|error| format!("Could not open a terminal: {error}"))
}

#[cfg(not(target_os = "macos"))]
fn start(mut command: Command, environment: &Environment) -> std::io::Result<()> {
    if environment.isolated {
        for (name, _) in std::env::vars_os().filter(|(name, _)| desktop::is_inherited(&name.to_string_lossy())) {
            command.env_remove(name);
        }
    }
    command.envs(&environment.variables).spawn().map(drop)
}

#[cfg(windows)]
fn terminal(program: &str, args: &[&str], environment: &Environment) -> std::io::Result<()> {
    use std::os::windows::process::CommandExt;
    const NEW_CONSOLE: u32 = 0x10;
    let mut command = Command::new("cmd");
    command.raw_arg(format!("/d /k \"\"{program}\" {}\"", args.join(" "))).creation_flags(NEW_CONSOLE);
    start(command, environment)
}

#[cfg(target_os = "macos")]
fn terminal(program: &str, args: &[&str], environment: &Environment) -> std::io::Result<()> {
    let quote = |text: &str| format!("'{}'", text.replace('\'', "'\\''"));
    let variables: String =
        environment.variables.iter().map(|(name, value)| format!("{name}={} ", quote(value))).collect();
    let command = format!("{variables}{} {}", quote(program), args.join(" "));
    let script = command.replace('\\', "\\\\").replace('"', "\\\"");
    Command::new("osascript")
        .args(["-e", &format!("tell application \"Terminal\" to do script \"{script}\"")])
        .args(["-e", "tell application \"Terminal\" to activate"])
        .spawn()
        .map(drop)
}

/// Terminals tried in order, each with the flag that runs a command after it. An empty flag
/// means the command follows directly. `$TERMINAL` and `xdg-terminal-exec` come first so the
/// terminal the user picked for their desktop wins.
#[cfg(all(unix, not(target_os = "macos")))]
const TERMINALS: &[(&str, &[&str])] = &[
    ("xdg-terminal-exec", &[]),
    ("x-terminal-emulator", &["-e"]),
    ("kgx", &["-e"]),
    ("gnome-terminal", &["--"]),
    ("ptyxis", &["--"]),
    ("konsole", &["-e"]),
    ("xfce4-terminal", &["-x"]),
    ("ghostty", &["-e"]),
    ("kitty", &[]),
    ("alacritty", &["-e"]),
    ("foot", &[]),
    ("wezterm", &["start", "--"]),
    ("tilix", &["-e"]),
    ("terminator", &["-x"]),
    ("lxterminal", &["-e"]),
    ("mate-terminal", &["-x"]),
    ("xterm", &["-e"]),
];

#[cfg(all(unix, not(target_os = "macos")))]
fn terminal(program: &str, args: &[&str], environment: &Environment) -> std::io::Result<()> {
    use std::io::{Error, ErrorKind};
    let mut environment = environment.clone();
    // The sign-in opens the browser through xdg-open, which is the default browser of the desktop.
    if std::env::var_os("BROWSER").is_none() && which("xdg-open").is_some() {
        environment.variables.insert("BROWSER".into(), "xdg-open".into());
    }
    // Keeps the window open after the command ends, so an error stays readable.
    let script = r#""$0" "$@"; printf '\nPress Enter to close this window. '; read _"#;
    let preferred = std::env::var("TERMINAL").ok().filter(|name| !name.trim().is_empty());
    let candidates = preferred
        .iter()
        .map(|name| (name.as_str(), &["-e"][..]))
        .chain(TERMINALS.iter().map(|(name, flag)| (*name, *flag)));
    for (name, flag) in candidates {
        let Some(path) = which(name) else { continue };
        let mut command = Command::new(path);
        command.args(flag).args(["sh", "-c", script, program]).args(args);
        if start(command, &environment).is_ok() {
            return Ok(());
        }
    }
    Err(Error::new(ErrorKind::NotFound, "no terminal app found; set $TERMINAL to your terminal"))
}

#[cfg(all(unix, not(target_os = "macos")))]
fn which(name: &str) -> Option<std::path::PathBuf> {
    let path = std::path::Path::new(name);
    if path.is_absolute() {
        return path.is_file().then(|| path.to_path_buf());
    }
    std::env::split_paths(&std::env::var_os("PATH")?).map(|dir| dir.join(name)).find(|file| file.is_file())
}
