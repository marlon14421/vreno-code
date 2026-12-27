//! MCP servers added in this app. The definition is saved in the local database. Values of
//! variables and headers often are secrets, so they go to the credential store of the system
//! and are never sent back to the interface.

use crate::extensions::{Server, Transport};
use crate::keys;
use crate::native::mcp::Client;
use crate::store::Store;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

const MAX_NAME: usize = 64;

#[derive(Debug, Clone, Default, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Definition {
    pub name: String,
    pub command: String,
    pub args: Vec<String>,
    pub url: String,
    pub sse: bool,
    pub values: BTreeMap<String, String>,
}

impl Definition {
    fn check(&self) -> Result<(), String> {
        let is_plain = |c: char| c.is_ascii_alphanumeric() || c == '-' || c == '_';
        if self.name.is_empty() || self.name.len() > MAX_NAME || !self.name.chars().all(is_plain) {
            return Err("The name may only contain letters, digits, - and _".into());
        }
        if self.command.is_empty() == self.url.is_empty() {
            return Err("Enter either a command or a web address".into());
        }
        let is_web = |url: &str| tauri::Url::parse(url).is_ok_and(|url| matches!(url.scheme(), "http" | "https"));
        if !self.url.is_empty() && !is_web(&self.url) {
            return Err("The web address has to start with https:// or http://".into());
        }
        Ok(())
    }

    fn server(self) -> Server {
        let transport = if self.url.is_empty() {
            Transport::Stdio { command: self.command, args: self.args, env: self.values }
        } else {
            Transport::Http { url: self.url, headers: self.values, sse: self.sse }
        };
        Server { name: self.name, transport }
    }
}

fn secret(server: &str, name: &str) -> String {
    format!("mcp:{server}:{name}")
}

pub fn list(store: &Store) -> Result<Vec<Definition>, String> {
    Ok(store.servers()?.into_iter().filter_map(|value| serde_json::from_value(value).ok()).collect())
}

pub fn known(store: &Store) -> Vec<Server> {
    list(store).unwrap_or_default().into_iter().map(Definition::server).collect()
}

pub fn with_secrets(store: &Store, wanted: impl Fn(&str) -> bool) -> Result<Vec<Server>, String> {
    let mut servers = vec![];
    for mut definition in list(store)?.into_iter().filter(|definition| wanted(&definition.name)) {
        for (name, value) in &mut definition.values {
            *value = keys::load(&secret(&definition.name, name))?.unwrap_or_default();
        }
        servers.push(definition.server());
    }
    Ok(servers)
}

pub fn save(store: &Store, mut definition: Definition) -> Result<(), String> {
    definition.check()?;
    let known = list(store)?.into_iter().find(|known| known.name == definition.name).unwrap_or_default();
    for (name, value) in &mut definition.values {
        if !value.is_empty() {
            keys::save(&secret(&definition.name, name), value)?;
            value.clear();
        }
    }
    for name in known.values.keys().filter(|name| !definition.values.contains_key(*name)) {
        keys::delete(&secret(&definition.name, name))?;
    }
    store.save_server(&definition.name, &serde_json::to_value(&definition).map_err(|error| error.to_string())?)
}

pub fn remove(store: &Store, name: &str) -> Result<(), String> {
    for definition in list(store)?.iter().filter(|definition| definition.name == name) {
        for value in definition.values.keys() {
            keys::delete(&secret(name, value))?;
        }
    }
    store.delete_server(name)
}

pub async fn check(store: &Store, name: &str) -> Result<usize, String> {
    let server = with_secrets(store, |known| known == name)?.pop().ok_or("This server does not exist")?;
    let folder = std::env::temp_dir();
    Client::connect(&server, &folder.to_string_lossy()).await.map(|client| client.tools.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_complete_servers_and_saves_them_locally() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(dir.path()).unwrap();
        let definition = Definition { name: "docs".into(), command: "npx".into(), ..Default::default() };
        save(&store, definition.clone()).unwrap();
        assert_eq!(list(&store).unwrap(), std::slice::from_ref(&definition));
        for broken in [
            Definition { name: "a b".into(), ..definition.clone() },
            Definition { url: "https://a.b".into(), ..definition.clone() },
            Definition { command: String::new(), ..definition.clone() },
            Definition { command: String::new(), url: "file:///x".into(), ..definition.clone() },
        ] {
            assert!(save(&store, broken).is_err());
        }
        remove(&store, "docs").unwrap();
        assert!(list(&store).unwrap().is_empty());
    }
}
