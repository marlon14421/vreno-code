//! Answers the questions of `ssh` without a terminal. The app sets itself as the ask-pass
//! program of `ssh`, which then starts it once per question. A saved password is read from
//! the credential store of the system and only given to the host it was saved for. Unknown
//! host keys are refused unless the user has just confirmed exactly this fingerprint.

use crate::environment::Environment;
use crate::{keys, remote};
use std::env;
use std::process::Command;

const SECRET: &str = "VRENO_SSH_SECRET";
const TRUST: &str = "VRENO_SSH_TRUST";
const NEW_KEY: &str = "vreno-new-host-key ";

pub fn environment(secret: &str, trust: Option<&str>) -> Environment {
    let mut environment = Environment::default();
    let Ok(program) = env::current_exe() else { return environment };
    let mut set = |name: &str, value: &str| environment.variables.insert(name.into(), value.into());
    set("SSH_ASKPASS", &program.to_string_lossy());
    set("SSH_ASKPASS_REQUIRE", "force");
    if env::var_os("DISPLAY").is_none() {
        set("DISPLAY", ":0");
    }
    set(SECRET, secret);
    set(TRUST, trust.unwrap_or_default());
    environment
}

pub fn unknown_key(stderr: &str) -> Option<String> {
    fingerprint(stderr.split_once(NEW_KEY)?.1).map(Into::into)
}

pub fn serve() -> bool {
    let (Ok(secret), Some(prompt)) = (env::var(SECRET), env::args().nth(1)) else { return false };
    let trust = env::var(TRUST).unwrap_or_default();
    match answer(&prompt, &trust, |host| belongs(host, &secret)) {
        Answer::Say(text) => println!("{text}"),
        Answer::Unknown => {
            eprintln!("{NEW_KEY}{}", fingerprint(&prompt).unwrap_or_default());
            println!("no");
        }
        Answer::Secret => match keys::load(&secret) {
            Ok(Some(password)) => println!("{password}"),
            _ => std::process::exit(1),
        },
        Answer::Refuse => std::process::exit(1),
    }
    true
}

#[derive(Debug, PartialEq)]
enum Answer {
    Say(&'static str),
    Unknown,
    Secret,
    Refuse,
}

fn answer(prompt: &str, trust: &str, is_own: impl Fn(&str) -> bool) -> Answer {
    if prompt.contains("(yes/no") || prompt.contains("'yes'") {
        let trusted = !trust.is_empty() && fingerprint(prompt) == Some(trust);
        return if trusted { Answer::Say("yes") } else { Answer::Unknown };
    }
    if prompt.starts_with("Enter passphrase for") {
        return Answer::Secret;
    }
    match asking_host(prompt) {
        Some(host) if is_own(host) => Answer::Secret,
        _ => Answer::Refuse,
    }
}

fn fingerprint(text: &str) -> Option<&str> {
    let start = text.find("SHA256:")?;
    text[start..].split_whitespace().next().map(|key| key.trim_end_matches('.'))
}

fn asking_host(prompt: &str) -> Option<&str> {
    let account = match prompt.strip_prefix('(') {
        Some(rest) => rest.split_once(')')?.0,
        None => prompt.split_once("'s password")?.0,
    };
    account.rsplit_once('@').map(|(_, host)| host)
}

fn belongs(host: &str, secret: &str) -> bool {
    let Some((target, port)) = secret.trim_start_matches("ssh:").rsplit_once(':') else { return false };
    let own = target.rsplit_once('@').map_or(target, |(_, host)| host);
    if own.eq_ignore_ascii_case(host) {
        return true;
    }
    let mut command = Command::new(remote::program());
    command.args(["-G", "-p", port, "--", target]).env_remove(SECRET);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let Ok(output) = command.output() else { return false };
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter_map(|line| line.strip_prefix("hostname "))
        .any(|name| name.trim().eq_ignore_ascii_case(host))
}

#[cfg(test)]
mod tests {
    use super::*;

    const NEW: &str = "The authenticity of host 'box' can't be established.\nED25519 key fingerprint is SHA256:abc.\n\
        Are you sure you want to continue connecting (yes/no/[fingerprint])? ";

    #[test]
    fn gives_the_password_only_to_its_own_host() {
        let own = |host: &str| host == "box.dev";
        assert_eq!(answer("me@box.dev's password: ", "", own), Answer::Secret);
        assert_eq!(answer("(me@box.dev) Password: ", "", own), Answer::Secret);
        assert_eq!(answer("me@jump.dev's password: ", "", own), Answer::Refuse);
        assert_eq!(answer("(me@jump.dev) box.dev's password: ", "", own), Answer::Refuse);
        assert_eq!(answer("Verification code: ", "", own), Answer::Refuse);
        assert!(belongs("BOX.dev", "ssh:me@box.dev:2222"));
    }

    #[test]
    fn accepts_only_the_confirmed_host_key() {
        assert_eq!(answer(NEW, "", |_| true), Answer::Unknown);
        assert_eq!(answer(NEW, "SHA256:other", |_| true), Answer::Unknown);
        assert_eq!(answer(NEW, "SHA256:abc", |_| true), Answer::Say("yes"));
        assert_eq!(unknown_key(&format!("noise\n{NEW_KEY}SHA256:abc\nmore")), Some("SHA256:abc".into()));
        assert_eq!(unknown_key("Permission denied"), None);
    }
}
