//! Interactive terminals. Each one runs the user's shell in a pseudo terminal and streams
//! raw output to the interface.

use crate::providers::search_dirs;
use crate::remote::{self, Remote, quote};
use portable_pty::{ChildKiller, CommandBuilder, MasterPty, PtySize, native_pty_system};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::{Arc, Mutex};

pub type Output = Box<dyn Fn(Vec<u8>) -> bool + Send>;

struct Terminal {
    generation: u64,
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
}

impl Drop for Terminal {
    fn drop(&mut self) {
        let _ = self.killer.kill();
    }
}

#[derive(Default)]
struct Inner {
    next: u64,
    open: HashMap<String, Terminal>,
}

#[derive(Default, Clone)]
pub struct Terminals(Arc<Mutex<Inner>>);

impl Terminals {
    pub fn open(&self, id: String, cwd: &str, cols: u16, rows: u16, output: Output) -> Result<(), String> {
        let describe = |error: &dyn std::fmt::Display| format!("Could not open a terminal: {error}");
        let pair = native_pty_system().openpty(size(cols, rows)).map_err(|error| describe(&error))?;
        let mut command = match Remote::parse(cwd) {
            Some(remote) => {
                let script = format!("cd {}; exec \"${{SHELL:-/bin/sh}}\" -l", quote(&remote.path));
                let mut command = CommandBuilder::new(remote::program());
                let call = remote.call(true, &script);
                command.args(call.args);
                call.environment.variables.iter().for_each(|(name, value)| command.env(name, value));
                command
            }
            None => {
                let mut command = CommandBuilder::new(shell());
                command.cwd(cwd);
                command
            }
        };
        command.env("TERM", "xterm-256color");
        command.env("COLORTERM", "truecolor");
        if let Ok(path) = std::env::join_paths(search_dirs()) {
            command.env("PATH", path);
        }
        let mut child = pair.slave.spawn_command(command).map_err(|error| describe(&error))?;
        drop(pair.slave);
        let mut reader = pair.master.try_clone_reader().map_err(|error| describe(&error))?;
        let writer = pair.master.take_writer().map_err(|error| describe(&error))?;
        let killer = child.clone_killer();

        let generation = {
            let mut inner = self.0.lock().unwrap();
            inner.next += 1;
            let generation = inner.next;
            inner.open.insert(id.clone(), Terminal { generation, master: pair.master, writer, killer });
            generation
        };
        std::thread::spawn(move || {
            let mut buffer = [0; 16 * 1024];
            while let Ok(count) = reader.read(&mut buffer) {
                if count == 0 || !output(buffer[..count].to_vec()) {
                    break;
                }
            }
            output(Vec::new());
        });
        let terminals = self.clone();
        std::thread::spawn(move || {
            let _ = child.wait();
            terminals.remove(&id, Some(generation));
        });
        Ok(())
    }

    pub fn write(&self, id: &str, data: &str) -> Result<(), String> {
        let mut inner = self.0.lock().unwrap();
        let Some(terminal) = inner.open.get_mut(id) else { return Ok(()) };
        terminal.writer.write_all(data.as_bytes()).map_err(|error| error.to_string())
    }

    pub fn resize(&self, id: &str, cols: u16, rows: u16) {
        if let Some(terminal) = self.0.lock().unwrap().open.get(id) {
            let _ = terminal.master.resize(size(cols, rows));
        }
    }

    pub fn close(&self, id: &str) {
        self.remove(id, None);
    }

    fn remove(&self, id: &str, generation: Option<u64>) {
        let removed = {
            let mut inner = self.0.lock().unwrap();
            let matches = inner.open.get(id).is_some_and(|open| generation.is_none_or(|g| g == open.generation));
            if matches { inner.open.remove(id) } else { None }
        };
        drop(removed);
    }
}

fn size(cols: u16, rows: u16) -> PtySize {
    PtySize { rows: rows.max(2), cols: cols.max(10), pixel_width: 0, pixel_height: 0 }
}

#[cfg(windows)]
fn shell() -> String {
    let modern = search_dirs().iter().map(|dir| dir.join("pwsh.exe")).find(|path| path.is_file());
    modern.map_or_else(|| "powershell.exe".into(), |path| path.to_string_lossy().into_owned())
}

#[cfg(not(windows))]
fn shell() -> String {
    std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::{Duration, Instant};

    #[test]
    fn runs_commands_and_reports_the_end() {
        let terminals = Terminals::default();
        let (sender, receiver) = mpsc::channel();
        let cwd = std::env::temp_dir();
        let output = Box::new(move |bytes| sender.send(bytes).is_ok());
        terminals.open("t".into(), cwd.to_str().unwrap(), 80, 24, output).unwrap();
        let mut seen = String::new();
        let started = Instant::now();
        let mut asked = false;
        while started.elapsed() < Duration::from_secs(20) && !seen.contains("vreno-42") {
            let Ok(bytes) = receiver.recv_timeout(Duration::from_millis(500)) else { continue };
            seen.push_str(&String::from_utf8_lossy(&bytes));
            if seen.contains("\u{1b}[6n") && !asked {
                terminals.write("t", "\u{1b}[1;1R").unwrap();
            }
            if !asked {
                asked = true;
                terminals.write("t", "echo \"vreno-$(40+2)\"\r").unwrap();
                #[cfg(not(windows))]
                terminals.write("t", "echo vreno-$((40+2))\r").unwrap();
            }
        }
        assert!(seen.contains("vreno-42"), "{seen}");
        terminals.close("t");
        assert!(terminals.0.lock().unwrap().open.is_empty());
    }
}
