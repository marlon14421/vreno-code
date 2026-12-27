//! Saves everything in one SQLite database in the app data folder on this computer. Data
//! from earlier versions, which used JSON files, is taken over once and kept as a backup.

use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde_json::{Map, Value};
use std::fs;
use std::path::Path;
use std::sync::Mutex;

const SCHEMA: &str = "
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS chats (
        id TEXT PRIMARY KEY, position INTEGER NOT NULL, title TEXT NOT NULL, folder TEXT NOT NULL,
        updated_at INTEGER NOT NULL, details TEXT NOT NULL
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS messages (
        chat_id TEXT NOT NULL, position INTEGER NOT NULL, role TEXT NOT NULL, details TEXT NOT NULL,
        PRIMARY KEY (chat_id, position)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, history TEXT NOT NULL) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS servers (name TEXT PRIMARY KEY, definition TEXT NOT NULL) WITHOUT ROWID;
";

pub type Result<T> = std::result::Result<T, String>;

pub struct Store {
    database: Mutex<Connection>,
}

fn describe(error: impl std::fmt::Display) -> String {
    format!("The local database reported an error: {error}")
}

fn parse(text: String) -> Value {
    serde_json::from_str(&text).unwrap_or_default()
}

impl Store {
    pub fn open(folder: &Path) -> Result<Self> {
        fs::create_dir_all(folder).map_err(describe)?;
        let database = Connection::open(folder.join("vreno.db")).map_err(describe)?;
        database.execute_batch(SCHEMA).map_err(describe)?;
        let store = Self { database: Mutex::new(database) };
        store.take_over_json(folder)?;
        Ok(store)
    }

    pub fn load_state(&self) -> Result<Value> {
        let database = self.database.lock().unwrap();
        let mut state = Map::new();
        let mut settings = database.prepare("SELECT name, value FROM settings").map_err(describe)?;
        let rows = settings.query_map([], |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)));
        for row in rows.map_err(describe)? {
            let (name, value) = row.map_err(describe)?;
            state.insert(name, parse(value));
        }
        let mut chats = database.prepare("SELECT details FROM chats ORDER BY position").map_err(describe)?;
        let rows = chats.query_map([], |row| row.get::<_, String>(0)).map_err(describe)?;
        let chats: Vec<Value> = rows.map(|row| row.map(parse)).collect::<rusqlite::Result<_>>().map_err(describe)?;
        if state.is_empty() && chats.is_empty() {
            return Ok(Value::Null);
        }
        state.insert("chats".into(), chats.into());
        Ok(state.into())
    }

    pub fn save_state(&self, state: &Value) -> Result<()> {
        self.write(|transaction| {
            for (name, value) in state.as_object().into_iter().flatten().filter(|(name, _)| *name != "chats") {
                transaction.execute(
                    "INSERT INTO settings (name, value) VALUES (?1, ?2)
                     ON CONFLICT (name) DO UPDATE SET value = excluded.value WHERE value <> excluded.value",
                    params![name, value.to_string()],
                )?;
            }
            let Some(chats) = state["chats"].as_array() else { return Ok(()) };
            transaction.execute_batch("CREATE TEMP TABLE IF NOT EXISTS kept (id TEXT PRIMARY KEY); DELETE FROM kept;")?;
            for (position, chat) in chats.iter().enumerate() {
                let id = chat["id"].as_str().unwrap_or_default();
                transaction.execute("INSERT OR IGNORE INTO kept VALUES (?1)", [id])?;
                transaction.execute(
                    "INSERT INTO chats (id, position, title, folder, updated_at, details) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                     ON CONFLICT (id) DO UPDATE SET position = excluded.position, title = excluded.title,
                     folder = excluded.folder, updated_at = excluded.updated_at, details = excluded.details
                     WHERE details <> excluded.details OR position <> excluded.position",
                    params![
                        id,
                        position as i64,
                        chat["title"].as_str().unwrap_or_default(),
                        chat["cwd"].as_str().unwrap_or_default(),
                        chat["updatedAt"].as_i64().unwrap_or_default(),
                        chat.to_string()
                    ],
                )?;
            }
            transaction.execute("DELETE FROM chats WHERE id NOT IN (SELECT id FROM kept)", [])?;
            Ok(())
        })
    }

    pub fn load_messages(&self, chat: &str) -> Result<Value> {
        let database = self.database.lock().unwrap();
        let mut query = database
            .prepare_cached("SELECT details FROM messages WHERE chat_id = ?1 ORDER BY position")
            .map_err(describe)?;
        let rows = query.query_map([chat], |row| row.get::<_, String>(0)).map_err(describe)?;
        let messages: Vec<Value> = rows.map(|row| row.map(parse)).collect::<rusqlite::Result<_>>().map_err(describe)?;
        Ok(if messages.is_empty() { Value::Null } else { messages.into() })
    }

    pub fn save_messages(&self, chat: &str, messages: &Value) -> Result<()> {
        self.write(|transaction| save_messages(transaction, chat, messages))
    }

    pub fn delete_chat(&self, chat: &str) -> Result<()> {
        self.write(|transaction| {
            transaction.execute("DELETE FROM messages WHERE chat_id = ?1", [chat])?;
            transaction.execute("DELETE FROM sessions WHERE id = ?1 OR id LIKE ?1 || '~%'", [chat])?;
            transaction.execute("DELETE FROM chats WHERE id = ?1", [chat])?;
            Ok(())
        })
    }

    pub fn load_session(&self, id: &str) -> Result<Vec<Value>> {
        let database = self.database.lock().unwrap();
        let history: Option<String> = database
            .query_row("SELECT history FROM sessions WHERE id = ?1", [id], |row| row.get(0))
            .optional()
            .map_err(describe)?;
        Ok(history.and_then(|history| serde_json::from_str(&history).ok()).unwrap_or_default())
    }

    pub fn save_session(&self, id: &str, history: &[Value]) -> Result<()> {
        let history = serde_json::to_string(history).map_err(describe)?;
        self.write(|transaction| {
            transaction.execute("INSERT OR REPLACE INTO sessions (id, history) VALUES (?1, ?2)", [id, &history])?;
            Ok(())
        })
    }

    pub fn servers(&self) -> Result<Vec<Value>> {
        let database = self.database.lock().unwrap();
        let mut query = database.prepare("SELECT definition FROM servers ORDER BY name").map_err(describe)?;
        let rows = query.query_map([], |row| row.get::<_, String>(0)).map_err(describe)?;
        rows.map(|row| row.map(parse)).collect::<rusqlite::Result<_>>().map_err(describe)
    }

    pub fn save_server(&self, name: &str, definition: &Value) -> Result<()> {
        self.write(|transaction| {
            let values = params![name, definition.to_string()];
            transaction.execute("INSERT OR REPLACE INTO servers (name, definition) VALUES (?1, ?2)", values)?;
            Ok(())
        })
    }

    pub fn delete_server(&self, name: &str) -> Result<()> {
        self.write(|transaction| transaction.execute("DELETE FROM servers WHERE name = ?1", [name]).map(drop))
    }

    fn write(&self, work: impl FnOnce(&Transaction) -> rusqlite::Result<()>) -> Result<()> {
        let mut database = self.database.lock().unwrap();
        let transaction = database.transaction().map_err(describe)?;
        work(&transaction).map_err(describe)?;
        transaction.commit().map_err(describe)
    }

    fn take_over_json(&self, folder: &Path) -> Result<()> {
        let old_state = folder.join("state.json");
        let Ok(text) = fs::read_to_string(&old_state) else { return Ok(()) };
        if self.load_state()?.is_null() {
            self.save_state(&parse(text))?;
            for entry in fs::read_dir(folder.join("chats")).into_iter().flatten().flatten() {
                let path = entry.path();
                let id = path.file_stem().unwrap_or_default().to_string_lossy().into_owned();
                if path.extension().is_some_and(|kind| kind == "json")
                    && let Ok(text) = fs::read_to_string(&path)
                {
                    self.save_messages(&id, &parse(text))?;
                }
            }
        }
        let backup = folder.join("json-backup");
        fs::create_dir_all(&backup).map_err(describe)?;
        fs::rename(&old_state, backup.join("state.json")).map_err(describe)?;
        let _ = fs::rename(folder.join("chats"), backup.join("chats"));
        Ok(())
    }
}

fn save_messages(transaction: &Transaction, chat: &str, messages: &Value) -> rusqlite::Result<()> {
    let messages = messages.as_array().map(Vec::as_slice).unwrap_or_default();
    let mut insert = transaction.prepare_cached(
        "INSERT INTO messages (chat_id, position, role, details) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT (chat_id, position) DO UPDATE SET role = excluded.role, details = excluded.details
         WHERE details <> excluded.details",
    )?;
    for (position, message) in messages.iter().enumerate() {
        let role = message["role"].as_str().unwrap_or_default();
        insert.execute(params![chat, position as i64, role, message.to_string()])?;
    }
    transaction
        .execute("DELETE FROM messages WHERE chat_id = ?1 AND position >= ?2", params![chat, messages.len() as i64])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn keeps_settings_chats_and_messages_after_reopening() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(dir.path()).unwrap();
        assert!(store.load_state().unwrap().is_null());
        let state = json!({"projects": ["/a"], "chats": [{"id": "2", "title": "B"}, {"id": "1", "title": "A"}]});
        store.save_state(&state).unwrap();
        store.save_messages("1", &json!([{"role": "user"}, {"role": "assistant"}])).unwrap();
        store.save_messages("1", &json!([{"role": "user", "text": "x"}])).unwrap();
        drop(store);
        let store = Store::open(dir.path()).unwrap();
        assert_eq!(store.load_state().unwrap(), state);
        assert_eq!(store.load_messages("1").unwrap(), json!([{"role": "user", "text": "x"}]));
    }

    #[test]
    fn removes_deleted_chats() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(dir.path()).unwrap();
        store.save_state(&json!({"chats": [{"id": "1"}, {"id": "2"}]})).unwrap();
        store.save_messages("1", &json!([{"role": "user"}])).unwrap();
        store.save_session("1~code", &[json!(1)]).unwrap();
        store.delete_chat("1").unwrap();
        store.save_state(&json!({"chats": [{"id": "2"}]})).unwrap();
        assert_eq!(store.load_state().unwrap()["chats"], json!([{"id": "2"}]));
        assert!(store.load_messages("1").unwrap().is_null());
        assert!(store.load_session("1~code").unwrap().is_empty());
    }

    #[test]
    fn takes_over_json_files_once() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join("chats")).unwrap();
        fs::write(dir.path().join("state.json"), r#"{"projects": ["/a"], "chats": [{"id": "1"}]}"#).unwrap();
        fs::write(dir.path().join("chats/1.json"), r#"[{"role": "user"}]"#).unwrap();
        let store = Store::open(dir.path()).unwrap();
        assert_eq!(store.load_state().unwrap()["projects"], json!(["/a"]));
        assert_eq!(store.load_messages("1").unwrap(), json!([{"role": "user"}]));
        assert!(!dir.path().join("state.json").exists());
        assert!(dir.path().join("json-backup/chats/1.json").exists());
    }
}
