//! Starts agent programs without a console window and makes sure the whole process tree
//! ends together with the session, even if the app itself crashes on Windows.

use crate::desktop::is_inherited;
use crate::environment::Environment;
use crate::providers::search_dirs;
use std::path::Path;
use std::process::Stdio;
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::process::{Child, Command};

const MAX_OUTPUT: u64 = 8 * 1024 * 1024;

pub struct Finished {
    pub code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
}

pub struct Process {
    pub child: Child,
    #[cfg(windows)]
    _job: Option<windows::Job>,
}

impl Process {
    pub fn spawn(program: &Path, args: &[String], cwd: &str, environment: &Environment) -> std::io::Result<Self> {
        let mut command = Command::new(program);
        if environment.isolated {
            for (name, _) in std::env::vars_os().filter(|(name, _)| is_inherited(&name.to_string_lossy())) {
                command.env_remove(name);
            }
        }
        command
            .args(args)
            .current_dir(cwd)
            .envs(&environment.variables)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        if let Ok(path) = std::env::join_paths(environment.paths.iter().chain(search_dirs())) {
            command.env("PATH", path);
        }
        #[cfg(windows)]
        command.creation_flags(0x0800_0000);
        #[cfg(unix)]
        command.process_group(0);
        let child = command.spawn()?;
        Ok(Self {
            #[cfg(windows)]
            _job: child.raw_handle().and_then(windows::Job::containing),
            child,
        })
    }

    pub async fn finish(mut self, input: Option<&[u8]>, timeout: Duration) -> Result<Finished, String> {
        let mut stdin = self.child.stdin.take().expect("stdin is piped");
        let mut stdout = self.child.stdout.take().expect("stdout is piped").take(MAX_OUTPUT);
        let mut stderr = self.child.stderr.take().expect("stderr is piped").take(MAX_OUTPUT);
        let (mut out, mut err) = (Vec::new(), Vec::new());
        let work = async {
            let write = async {
                if let Some(input) = input {
                    let _ = stdin.write_all(input).await;
                }
                drop(stdin);
            };
            let _ = tokio::join!(write, stdout.read_to_end(&mut out), stderr.read_to_end(&mut err));
            self.child.wait().await
        };
        let status = tokio::time::timeout(timeout, work)
            .await
            .map_err(|_| "There was no answer in time".to_string())?
            .map_err(|error| error.to_string())?;
        Ok(Finished {
            code: status.code(),
            stdout: String::from_utf8_lossy(&out).into_owned(),
            stderr: String::from_utf8_lossy(&err).trim().into(),
        })
    }
}

impl Process {
    pub fn ignore_errors(&mut self) {
        if let Some(mut stderr) = self.child.stderr.take() {
            tauri::async_runtime::spawn(async move { tokio::io::copy(&mut stderr, &mut tokio::io::sink()).await });
        }
    }
}

#[cfg(unix)]
impl Drop for Process {
    fn drop(&mut self) {
        if let Some(pid) = self.child.id() {
            let _ = std::process::Command::new("kill").args(["-TERM", "--", &format!("-{pid}")]).status();
        }
    }
}

#[cfg(windows)]
mod windows {
    use std::os::windows::io::RawHandle;
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::System::JobObjects::*;

    pub struct Job(HANDLE);

    unsafe impl Send for Job {}
    unsafe impl Sync for Job {}

    impl Job {
        pub fn containing(process: RawHandle) -> Option<Self> {
            unsafe {
                let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
                if job.is_null() {
                    return None;
                }
                let job = Self(job);
                let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
                info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
                let size = size_of_val(&info) as u32;
                let configured =
                    SetInformationJobObject(job.0, JobObjectExtendedLimitInformation, (&raw const info).cast(), size);
                (configured != 0 && AssignProcessToJobObject(job.0, process) != 0).then_some(job)
            }
        }
    }

    impl Drop for Job {
        fn drop(&mut self) {
            unsafe {
                CloseHandle(self.0);
            }
        }
    }
}
