//! Keeps API keys of custom providers in the credential store of the operating system. Keys
//! are never written to the database and never sent back to the interface.

const SERVICE: &str = "dev.vreno.code";

fn entry(provider: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, provider).map_err(describe)
}

fn describe(error: keyring::Error) -> String {
    format!("The credential store of your system reported an error: {error}")
}

pub fn save(provider: &str, key: &str) -> Result<(), String> {
    entry(provider)?.set_password(key).map_err(describe)
}

pub fn load(provider: &str) -> Result<Option<String>, String> {
    match entry(provider)?.get_password() {
        Ok(key) => Ok(Some(key)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(describe(error)),
    }
}

pub fn delete(provider: &str) -> Result<(), String> {
    match entry(provider)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(describe(error)),
    }
}
