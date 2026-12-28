//! Application setup and the commands the user interface can call.

mod agents;
mod askpass;
mod browser;
mod desktop;
mod dictation;
mod diff;
mod environment;
mod events;
mod extensions;
mod files;
mod git;
mod import;
mod keys;
#[cfg(target_os = "linux")]
mod linux;
mod login;
mod native;
mod plugins;
mod process;
mod project;
mod providers;
mod remote;
mod servers;
mod session;
mod skills;
mod store;
mod terminal;
mod tray;

use agents::{Answers, Launch, SkillHint};
use events::{AgentEvent, Model, TurnConfig};
use native::Endpoint;
use providers::{Provider, ProviderInfo};
use remote::Remote;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use session::{Agent, Sessions};
use std::path::Path;
use std::sync::{Arc, Mutex};
use store::Store;
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Manager, State};
use terminal::Terminals;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ChatEvent {
    chat_id: String,
    event: AgentEvent,
}

#[derive(Default)]
struct Subscriber(Arc<Mutex<Option<Channel<ChatEvent>>>>);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Prompt {
    chat_id: String,
    provider_id: String,
    cwd: String,
    session_id: Option<String>,
    config: TurnConfig,
    text: String,
    #[serde(default)]
    extensions: extensions::Selection,
    #[serde(default)]
    project: Option<String>,
    #[serde(default)]
    environments: Vec<String>,
    #[serde(default)]
    skills: Vec<SkillHint>,
    #[serde(default)]
    stage: bool,
    #[serde(default)]
    endpoint: Option<Endpoint>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ModelList {
    base_url: String,
    models: Vec<Model>,
}

fn provider(id: &str) -> Result<&'static Provider, String> {
    providers::find(id).ok_or_else(|| format!("Unknown provider: {id}"))
}

fn describe(error: std::io::Error) -> String {
    error.to_string()
}

#[tauri::command]
fn subscribe(channel: Channel<ChatEvent>, subscriber: State<Subscriber>) {
    *subscriber.0.lock().unwrap() = Some(channel);
}

#[tauri::command(async)]
fn detect_providers() -> Vec<ProviderInfo> {
    providers::detect()
}

#[tauri::command]
async fn probe_provider(provider_id: String) -> Result<Vec<AgentEvent>, String> {
    session::probe(provider(&provider_id)?).await
}

#[tauri::command(async)]
fn open_login(provider_id: String) -> Result<(), String> {
    login::open(provider(&provider_id)?)
}

fn with_key(mut endpoint: Endpoint) -> Result<Endpoint, String> {
    endpoint.base_url = native::check_address(&endpoint.base_url)?;
    endpoint.key = keys::load(&endpoint.id)?;
    Ok(endpoint)
}

#[tauri::command(async)]
fn send_prompt(
    prompt: Prompt,
    sessions: State<Sessions>,
    subscriber: State<Subscriber>,
    store: State<Arc<Store>>,
) -> Result<(), String> {
    let is_remote = Remote::parse(&prompt.cwd).is_some();
    if !is_remote && !Path::new(&prompt.cwd).is_dir() {
        return Err(format!("This folder no longer exists: {}", prompt.cwd));
    }
    let agent = match prompt.endpoint {
        Some(endpoint) => Agent::Custom(with_key(endpoint)?),
        None => Agent::Installed(provider(&prompt.provider_id)?),
    };
    let channel = subscriber.0.clone();
    let chat_id = prompt.chat_id.clone();
    let sink = Arc::new(move |event| {
        if let Some(channel) = channel.lock().unwrap().as_ref() {
            let _ = channel.send(ChatEvent { chat_id: chat_id.clone(), event });
        }
    });
    let folder = if is_remote { Path::new("") } else { Path::new(&prompt.cwd) };
    let wanted = &prompt.extensions.shared_servers;
    let project = prompt.project.as_deref().unwrap_or(&prompt.cwd);
    let is_wanted = |name: &str| wanted.iter().any(|server| server.agent == extensions::OWN && server.name == name);
    let added = servers::with_secrets(&store, is_wanted)?;
    let launch = Launch {
        shared_servers: extensions::shared(&home()?, folder, wanted, &prompt.provider_id, added),
        environment: environment::load(Path::new(project), &prompt.environments),
        cwd: prompt.cwd,
        resume: prompt.session_id,
        config: prompt.config,
        extensions: prompt.extensions,
        skills: prompt.skills,
        stage: prompt.stage,
        probe: false,
    };
    sessions.send(&prompt.chat_id, agent, launch, prompt.text, sink, store.inner().clone())
}

#[tauri::command]
fn close_session(chat_id: String, sessions: State<Sessions>) {
    sessions.close(&chat_id);
}

#[tauri::command]
fn answer_question(chat_id: String, request_id: String, answers: Answers, sessions: State<Sessions>) {
    sessions.answer(&chat_id, request_id, answers);
}

#[tauri::command(async)]
fn save_api_key(provider_id: String, key: String) -> Result<(), String> {
    let key = key.trim();
    if key.is_empty() { keys::delete(&provider_id) } else { keys::save(&provider_id, key) }
}

#[tauri::command(async)]
fn has_api_key(provider_id: String) -> Result<bool, String> {
    keys::load(&provider_id).map(|key| key.is_some())
}

#[tauri::command]
async fn fetch_models(endpoint: Endpoint, key: Option<String>) -> Result<ModelList, String> {
    let mut endpoint = match key.filter(|key| !key.trim().is_empty()) {
        Some(key) => {
            let base_url = native::check_address(&endpoint.base_url)?;
            Endpoint { key: Some(key.trim().into()), base_url, ..endpoint }
        }
        None => with_key(endpoint)?,
    };
    let models = match native::models(&endpoint).await {
        Err(first) if !endpoint.base_url.ends_with("/v1") => {
            endpoint.base_url.push_str("/v1");
            native::models(&endpoint).await.map_err(|_| first)?
        }
        result => result?,
    };
    Ok(ModelList { base_url: endpoint.base_url, models })
}

#[tauri::command]
async fn list_agent_chats(provider_id: String) -> Result<Vec<import::FoundChat>, String> {
    import::chats(provider(&provider_id)?, &home()?).await
}

#[tauri::command]
async fn read_agent_chat(provider_id: String, session_id: String, cwd: String) -> Result<Vec<import::Entry>, String> {
    import::messages(provider(&provider_id)?, &home()?, &session_id, &cwd).await
}

#[tauri::command(async)]
fn ssh_hosts() -> Result<Vec<String>, String> {
    Ok(remote::known_hosts(&home()?))
}

#[tauri::command]
async fn ssh_connect(
    address: String,
    password: Option<String>,
    trust: Option<String>,
    key: Option<String>,
) -> Result<remote::Probe, String> {
    remote::connect(&address, password, trust, key).await
}

fn ssh_secret(address: &str) -> Result<String, String> {
    Remote::parse(address).map(|remote| remote.secret()).ok_or_else(|| "This is not a valid SSH address".into())
}

#[tauri::command]
fn set_ssh_keys(keys: std::collections::HashMap<String, String>) {
    remote::set_keys(keys);
}

#[tauri::command(async)]
fn has_ssh_password(address: String) -> Result<bool, String> {
    Ok(remote::has_password(&ssh_secret(&address)?))
}

#[tauri::command]
async fn forget_ssh_password(address: String) -> Result<(), String> {
    remote::save_password(&ssh_secret(&address)?, None).await
}

#[tauri::command]
async fn find_skills(source: String) -> Result<Vec<skills::FoundSkill>, String> {
    skills::find(&home()?, &source).await
}

#[tauri::command(async)]
fn add_skills(folders: Vec<String>) -> Result<(), String> {
    skills::add(&home()?, &folders)
}

#[tauri::command(async)]
fn create_skill(name: String, description: String, instructions: String) -> Result<(), String> {
    skills::create(&home()?, &name, &description, &instructions)
}

#[tauri::command(async)]
fn remove_skill(path: String) -> Result<(), String> {
    skills::remove(&home()?, &path)
}

#[tauri::command(async)]
fn list_servers(store: State<Arc<Store>>) -> Result<Vec<servers::Definition>, String> {
    servers::list(&store)
}

#[tauri::command(async)]
fn save_server(server: servers::Definition, store: State<Arc<Store>>) -> Result<(), String> {
    servers::save(&store, server)
}

#[tauri::command(async)]
fn remove_server(name: String, store: State<Arc<Store>>) -> Result<(), String> {
    servers::remove(&store, &name)
}

#[tauri::command]
async fn check_server(name: String, store: State<'_, Arc<Store>>) -> Result<usize, String> {
    servers::check(&store, &name).await
}

#[tauri::command(async)]
fn list_plugins() -> Result<Vec<plugins::Offer>, String> {
    Ok(plugins::offers(&home()?))
}

#[tauri::command]
async fn change_plugin(agent: String, action: plugins::Action, target: String) -> Result<(), String> {
    plugins::change(&agent, action, &target).await
}

#[tauri::command]
fn answer_permission(chat_id: String, request_id: String, choice_id: String, sessions: State<Sessions>) {
    sessions.decide(&chat_id, request_id, choice_id);
}

#[tauri::command]
fn interrupt(chat_id: String, sessions: State<Sessions>) {
    sessions.interrupt(&chat_id);
}

#[tauri::command(async)]
fn default_folder(app: AppHandle) -> Result<String, String> {
    let base = app.path().document_dir().or_else(|_| app.path().home_dir()).map_err(|error| error.to_string())?;
    let folder = base.join("Vreno Code");
    std::fs::create_dir_all(&folder).map_err(describe)?;
    Ok(folder.to_string_lossy().into_owned())
}

#[tauri::command(async)]
fn load_state(store: State<Arc<Store>>) -> Result<Value, String> {
    store.load_state()
}

#[tauri::command(async)]
fn save_state(state: Value, store: State<Arc<Store>>) -> Result<(), String> {
    store.save_state(&state)
}

#[tauri::command(async)]
fn load_messages(chat_id: String, store: State<Arc<Store>>) -> Result<Value, String> {
    store.load_messages(&chat_id)
}

#[tauri::command(async)]
fn save_messages(chat_id: String, messages: Value, store: State<Arc<Store>>) -> Result<(), String> {
    store.save_messages(&chat_id, &messages)
}

#[tauri::command(async)]
fn delete_chat(chat_id: String, store: State<Arc<Store>>, sessions: State<Sessions>) -> Result<(), String> {
    sessions.close(&chat_id);
    store.delete_chat(&chat_id)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ProjectInfo {
    branches: project::Branches,
    environments: Vec<String>,
}

fn home() -> Result<std::path::PathBuf, String> {
    std::env::home_dir().ok_or_else(|| "The home folder was not found".into())
}

#[tauri::command]
async fn project_info(project: String) -> ProjectInfo {
    if let Some(remote) = Remote::parse(&project) {
        return ProjectInfo { branches: project::remote_branches(&remote).await, environments: vec![] };
    }
    let project = Path::new(&project);
    ProjectInfo { branches: project::branches(project), environments: environment::list(project) }
}

#[tauri::command]
async fn project_files(root: String) -> Result<Vec<project::ProjectFile>, String> {
    match Remote::parse(&root) {
        Some(remote) => project::remote_files(&remote).await,
        None => Ok(project::files(Path::new(&root))),
    }
}

#[tauri::command]
async fn switch_branch(project: String, branch: String) -> Result<(), String> {
    match Remote::parse(&project) {
        Some(remote) => project::remote_switch(&remote, &branch).await,
        None => project::switch(Path::new(&project), &branch),
    }
}

#[tauri::command]
async fn hosted_branches(project: String) -> Result<Vec<String>, String> {
    project::hosted_branches(&project).await
}

#[tauri::command]
async fn fetch_branch(project: String, branch: String, switch: bool) -> Result<String, String> {
    project::fetch_branch(&project, &branch, switch).await
}

#[tauri::command]
async fn git_status(project: String) -> Result<Option<git::Status>, String> {
    git::status(&project).await
}

#[tauri::command]
async fn git_original(project: String, path: String) -> Result<String, String> {
    git::original(&project, &path).await
}

#[tauri::command]
async fn git_commit(project: String, message: String) -> Result<(), String> {
    git::commit(&project, &message).await
}

#[tauri::command]
async fn git_act(project: String, action: git::Action, paths: Vec<String>) -> Result<(), String> {
    git::act(&project, action, &paths).await
}

#[tauri::command(async)]
fn create_workspace(project: String, base: String, name: String) -> Result<project::Workspace, String> {
    project::create_workspace(Path::new(&project), &base, &name, &project::workspace_folder(&home()?))
}

#[tauri::command(async)]
fn remove_workspace(project: String, path: String) -> Result<(), String> {
    project::remove_workspace(Path::new(&project), Path::new(&path), &project::workspace_folder(&home()?))
}

#[tauri::command(async)]
fn scan_extensions(project: Option<String>, store: State<Arc<Store>>) -> Result<extensions::Extensions, String> {
    let project = project.as_deref().filter(|path| Remote::parse(path).is_none()).map(Path::new);
    Ok(extensions::scan(&home()?, project, servers::known(&store)))
}

#[tauri::command]
async fn list_folder(root: String, path: String) -> Result<Vec<files::Entry>, String> {
    match Remote::parse(&root) {
        Some(remote) => files::list_remote(&remote, &path).await,
        None => files::list(&root, &path).map_err(describe),
    }
}

#[tauri::command]
async fn read_file(root: String, path: String) -> Result<files::TextFile, String> {
    match Remote::parse(&root) {
        Some(remote) => files::read_remote(&remote, &path).await,
        None => files::read(&root, &path).map_err(describe),
    }
}

#[tauri::command]
async fn write_file(root: String, path: String, text: String, expected: Option<String>) -> Result<String, String> {
    match Remote::parse(&root) {
        Some(remote) => files::write_remote(&remote, &path, &text, expected.as_deref()).await,
        None => files::write(&root, &path, &text, expected.as_deref()),
    }
}

#[tauri::command]
async fn create_entry(root: String, path: String, is_folder: bool) -> Result<(), String> {
    match Remote::parse(&root) {
        Some(remote) => files::create_remote(&remote, &path, is_folder).await,
        None => files::create(&root, &path, is_folder),
    }
}

#[tauri::command]
async fn rename_entry(root: String, from: String, to: String) -> Result<(), String> {
    match Remote::parse(&root) {
        Some(remote) => files::rename_remote(&remote, &from, &to).await,
        None => files::rename(&root, &from, &to),
    }
}

#[tauri::command]
async fn delete_entry(root: String, path: String) -> Result<(), String> {
    match Remote::parse(&root) {
        Some(remote) => files::delete_remote(&remote, &path).await,
        None => files::delete(&root, &path),
    }
}

#[tauri::command(async)]
fn file_times(root: String, paths: Vec<String>) -> Vec<String> {
    files::times(&root, &paths)
}

#[tauri::command(async)]
fn terminal_open(
    id: String,
    cwd: String,
    cols: u16,
    rows: u16,
    output: Channel<InvokeResponseBody>,
    terminals: State<Terminals>,
) -> Result<(), String> {
    let send = Box::new(move |bytes| output.send(InvokeResponseBody::Raw(bytes)).is_ok());
    terminals.open(id, &cwd, cols, rows, send)
}

#[tauri::command]
fn terminal_write(id: String, data: String, terminals: State<Terminals>) -> Result<(), String> {
    terminals.write(&id, &data)
}

#[tauri::command]
fn terminal_resize(id: String, cols: u16, rows: u16, terminals: State<Terminals>) {
    terminals.resize(&id, cols, rows);
}

#[tauri::command(async)]
fn terminal_close(id: String, terminals: State<Terminals>) {
    terminals.close(&id);
}

#[tauri::command]
async fn browser_open(app: AppHandle, url: String, bounds: browser::Bounds) -> Result<(), String> {
    browser::open(&app, &url, bounds)
}

#[tauri::command]
async fn browser_place(app: AppHandle, bounds: browser::Bounds) -> Result<(), String> {
    browser::place(&app, bounds)
}

#[tauri::command]
async fn browser_visible(app: AppHandle, visible: bool) -> Result<(), String> {
    browser::set_visible(&app, visible)
}

#[tauri::command]
async fn browser_act(app: AppHandle, action: browser::Action) -> Result<(), String> {
    browser::act(&app, action)
}

#[tauri::command(async)]
fn data_folder(app: AppHandle) -> Result<String, String> {
    let folder = app.path().app_data_dir().map_err(|error| error.to_string())?;
    Ok(folder.to_string_lossy().into_owned())
}

#[tauri::command(async)]
fn open_dictation() -> Result<(), String> {
    dictation::open()
}

#[tauri::command]
fn update_tray(app: AppHandle, info: tray::Info) -> Result<(), String> {
    tray::update(&app, info).map_err(|error| error.to_string())
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

pub fn run() {
    if askpass::serve() {
        return;
    }
    #[cfg(target_os = "linux")]
    linux::prepare();
    let mut builder = tauri::Builder::default();
    if !tauri::is_dev() {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| tray::show(app)));
    }
    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Sessions::default())
        .manage(Subscriber::default())
        .manage(Terminals::default())
        .manage(tray::Tray::default())
        .on_window_event(tray::on_window_event)
        .setup(|app| {
            app.manage(Arc::new(Store::open(&app.path().app_data_dir()?)?));
            #[cfg(target_os = "linux")]
            linux::tune(app);
            if let Err(error) = tray::create(app.handle()) {
                eprintln!("The icon next to the clock is not available: {error}");
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            subscribe,
            detect_providers,
            probe_provider,
            open_login,
            send_prompt,
            answer_permission,
            answer_question,
            close_session,
            save_api_key,
            has_api_key,
            fetch_models,
            list_agent_chats,
            read_agent_chat,
            ssh_hosts,
            ssh_connect,
            has_ssh_password,
            forget_ssh_password,
            find_skills,
            add_skills,
            create_skill,
            remove_skill,
            list_servers,
            save_server,
            remove_server,
            check_server,
            list_plugins,
            change_plugin,
            interrupt,
            default_folder,
            load_state,
            save_state,
            load_messages,
            save_messages,
            delete_chat,
            project_info,
            project_files,
            switch_branch,
            hosted_branches,
            fetch_branch,
            git_status,
            git_original,
            git_commit,
            git_act,
            create_workspace,
            remove_workspace,
            scan_extensions,
            list_folder,
            read_file,
            write_file,
            create_entry,
            rename_entry,
            delete_entry,
            file_times,
            terminal_open,
            terminal_write,
            terminal_resize,
            terminal_close,
            browser_open,
            browser_place,
            browser_visible,
            browser_act,
            data_folder,
            open_dictation,
            set_ssh_keys,
            update_tray,
            quit_app,
        ])
        .build(tauri::generate_context!())
        .expect("failed to start Vreno Code")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                tray::show(_app);
            }
        });
}
