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

#[cfg(all(unix, not(target_os = "macos")))]
fn terminal(program: &str, args: &[&str], environment: &Environment) -> std::io::Result<()> {
    let mut command = Command::new("x-terminal-emulator");
    command.arg("-e").arg(program).args(args);
    start(command, environment)
}
