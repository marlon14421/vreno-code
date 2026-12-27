//! Opens a visible terminal with the agent's own sign-in command. Vreno Code never sees,
//! stores or forwards any credentials.

use crate::providers::{Provider, locate};
use std::process::Command;

pub fn open(provider: &Provider) -> Result<(), String> {
    let program = locate(provider).ok_or_else(|| format!("{} is not installed", provider.name))?;
    terminal(&program.to_string_lossy(), provider.login).map_err(|error| format!("Could not open a terminal: {error}"))
}

#[cfg(windows)]
fn terminal(program: &str, args: &[&str]) -> std::io::Result<()> {
    use std::os::windows::process::CommandExt;
    const NEW_CONSOLE: u32 = 0x10;
    Command::new("cmd")
        .raw_arg(format!("/d /k \"\"{program}\" {}\"", args.join(" ")))
        .creation_flags(NEW_CONSOLE)
        .spawn()
        .map(drop)
}

#[cfg(target_os = "macos")]
fn terminal(program: &str, args: &[&str]) -> std::io::Result<()> {
    let command = format!("'{}' {}", program.replace('\'', "'\\''"), args.join(" "));
    let script = command.replace('\\', "\\\\").replace('"', "\\\"");
    Command::new("osascript")
        .args(["-e", &format!("tell application \"Terminal\" to do script \"{script}\"")])
        .args(["-e", "tell application \"Terminal\" to activate"])
        .spawn()
        .map(drop)
}

#[cfg(all(unix, not(target_os = "macos")))]
fn terminal(program: &str, args: &[&str]) -> std::io::Result<()> {
    Command::new("x-terminal-emulator").arg("-e").arg(program).args(args).spawn().map(drop)
}
