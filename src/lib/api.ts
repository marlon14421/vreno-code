/**
 * Typed bridge to the Rust backend. In a plain browser during development a demo backend
 * takes over, so the interface can be built and tested without the desktop shell.
 */

import { Channel, invoke, isTauri } from "@tauri-apps/api/core"
import { listen } from "@tauri-apps/api/event"
import { open } from "@tauri-apps/plugin-dialog"
import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener"

import type {
  AgentEvent,
  Bounds,
  BrowserPage,
  ChatEvent,
  Endpoint,
  Extensions,
  FolderEntry,
  FoundChat,
  FoundSkill,
  GitAction,
  GitStatus,
  ImportedEntry,
  Message,
  Model,
  PluginAction,
  PluginOffer,
  PromptRequest,
  ProjectFile,
  ProjectInfo,
  ProviderInfo,
  SavedState,
  ServerDefinition,
  SshResult,
  TextFile,
  TrayInfo,
  Workspace,
} from "@/lib/types"

export interface Backend {
  subscribe(listener: (event: ChatEvent) => void): Promise<void>
  detectProviders(): Promise<ProviderInfo[]>
  probeProvider(providerId: string): Promise<AgentEvent[]>
  openLogin(providerId: string): Promise<void>
  sendPrompt(prompt: PromptRequest): Promise<void>
  answerPermission(
    chatId: string,
    requestId: string,
    choiceId: string
  ): Promise<void>
  answerQuestion(
    chatId: string,
    requestId: string,
    answers: Record<string, string[]>
  ): Promise<void>
  interrupt(chatId: string): Promise<void>
  closeSession(chatId: string): Promise<void>
  saveApiKey(providerId: string, key: string): Promise<void>
  hasApiKey(providerId: string): Promise<boolean>
  fetchModels(
    endpoint: Endpoint,
    key: string | null
  ): Promise<{ baseUrl: string; models: Model[] }>
  listAgentChats(providerId: string): Promise<FoundChat[]>
  readAgentChat(
    providerId: string,
    sessionId: string,
    cwd: string
  ): Promise<ImportedEntry[]>
  sshHosts(): Promise<string[]>
  sshConnect(
    address: string,
    password?: string,
    trust?: string,
    key?: string
  ): Promise<SshResult>
  setSshKeys(keys: Record<string, string>): Promise<void>
  hasSshPassword(address: string): Promise<boolean>
  forgetSshPassword(address: string): Promise<void>
  defaultFolder(): Promise<string>
  loadState(): Promise<Partial<SavedState> | null>
  saveState(state: SavedState): Promise<void>
  loadMessages(chatId: string): Promise<Message[] | null>
  saveMessages(chatId: string, messages: Message[]): Promise<void>
  deleteChat(chatId: string): Promise<void>
  pickFolder(): Promise<string | null>
  pickFiles(): Promise<string[]>
  openUrl(url: string): Promise<void>
  reveal(path: string): Promise<void>
  projectInfo(project: string): Promise<ProjectInfo>
  projectFiles(root: string): Promise<ProjectFile[]>
  switchBranch(project: string, branch: string): Promise<void>
  hostedBranches(project: string): Promise<string[]>
  fetchBranch(
    project: string,
    branch: string,
    switchTo: boolean
  ): Promise<string>
  gitStatus(project: string): Promise<GitStatus | null>
  gitOriginal(project: string, path: string): Promise<string>
  gitCommit(project: string, message: string): Promise<void>
  gitAct(project: string, action: GitAction, paths: string[]): Promise<void>
  createWorkspace(
    project: string,
    base: string,
    name: string
  ): Promise<Workspace>
  removeWorkspace(project: string, path: string): Promise<void>
  scanExtensions(project: string | null): Promise<Extensions>
  findSkills(source: string): Promise<FoundSkill[]>
  addSkills(folders: string[]): Promise<void>
  createSkill(
    name: string,
    description: string,
    instructions: string
  ): Promise<void>
  removeSkill(path: string): Promise<void>
  listServers(): Promise<ServerDefinition[]>
  saveServer(server: ServerDefinition): Promise<void>
  removeServer(name: string): Promise<void>
  checkServer(name: string): Promise<number>
  listPlugins(): Promise<PluginOffer[]>
  changePlugin(
    agent: string,
    action: PluginAction,
    target: string
  ): Promise<void>
  listFolder(root: string, path: string): Promise<FolderEntry[]>
  readFile(root: string, path: string): Promise<TextFile>
  writeFile(
    root: string,
    path: string,
    text: string,
    expected: string | null
  ): Promise<string>
  createEntry(root: string, path: string, isFolder: boolean): Promise<void>
  renameEntry(root: string, from: string, to: string): Promise<void>
  deleteEntry(root: string, path: string): Promise<void>
  fileTimes(root: string, paths: string[]): Promise<string[]>
  dataFolder(): Promise<string>
  openDictation(): Promise<void>
  updateTray(info: TrayInfo): Promise<void>
  quitApp(): Promise<void>
  terminal: {
    open(
      id: string,
      cwd: string,
      size: { cols: number; rows: number },
      onOutput: (bytes: Uint8Array) => void
    ): Promise<void>
    write(id: string, data: string): Promise<void>
    resize(id: string, cols: number, rows: number): Promise<void>
    close(id: string): Promise<void>
  }
  browser: {
    open(url: string, bounds: Bounds): Promise<void>
    place(bounds: Bounds): Promise<void>
    setVisible(visible: boolean): Promise<void>
    act(action: "back" | "forward" | "reload"): Promise<void>
    onPage(listener: (page: BrowserPage) => void): Promise<() => void>
  }
}

const desktop: Backend = {
  subscribe: (listener) =>
    invoke("subscribe", { channel: new Channel<ChatEvent>(listener) }),
  detectProviders: () => invoke("detect_providers"),
  probeProvider: (providerId) => invoke("probe_provider", { providerId }),
  openLogin: (providerId) => invoke("open_login", { providerId }),
  sendPrompt: (prompt) => invoke("send_prompt", { prompt }),
  answerPermission: (chatId, requestId, choiceId) =>
    invoke("answer_permission", { chatId, requestId, choiceId }),
  answerQuestion: (chatId, requestId, answers) =>
    invoke("answer_question", { chatId, requestId, answers }),
  interrupt: (chatId) => invoke("interrupt", { chatId }),
  closeSession: (chatId) => invoke("close_session", { chatId }),
  saveApiKey: (providerId, key) => invoke("save_api_key", { providerId, key }),
  hasApiKey: (providerId) => invoke("has_api_key", { providerId }),
  fetchModels: (endpoint, key) => invoke("fetch_models", { endpoint, key }),
  listAgentChats: (providerId) => invoke("list_agent_chats", { providerId }),
  readAgentChat: (providerId, sessionId, cwd) =>
    invoke("read_agent_chat", { providerId, sessionId, cwd }),
  sshHosts: () => invoke("ssh_hosts"),
  sshConnect: (address, password, trust, key) =>
    invoke("ssh_connect", { address, password, trust, key }),
  setSshKeys: (keys) => invoke("set_ssh_keys", { keys }),
  hasSshPassword: (address) => invoke("has_ssh_password", { address }),
  forgetSshPassword: (address) => invoke("forget_ssh_password", { address }),
  defaultFolder: () => invoke("default_folder"),
  loadState: () => invoke("load_state"),
  saveState: (state) => invoke("save_state", { state }),
  loadMessages: (chatId) => invoke("load_messages", { chatId }),
  saveMessages: (chatId, messages) =>
    invoke("save_messages", { chatId, messages }),
  deleteChat: (chatId) => invoke("delete_chat", { chatId }),
  pickFolder: () => open({ directory: true, title: "Open a project folder" }),
  pickFiles: async () =>
    (await open({ multiple: true, title: "Attach files" })) ?? [],
  openUrl: (url) => openUrl(url),
  reveal: (path) => revealItemInDir(path),
  projectInfo: (project) => invoke("project_info", { project }),
  projectFiles: (root) => invoke("project_files", { root }),
  switchBranch: (project, branch) =>
    invoke("switch_branch", { project, branch }),
  hostedBranches: (project) => invoke("hosted_branches", { project }),
  fetchBranch: (project, branch, switchTo) =>
    invoke("fetch_branch", { project, branch, switch: switchTo }),
  gitStatus: (project) => invoke("git_status", { project }),
  gitOriginal: (project, path) => invoke("git_original", { project, path }),
  gitCommit: (project, message) => invoke("git_commit", { project, message }),
  gitAct: (project, action, paths) =>
    invoke("git_act", { project, action, paths }),
  createWorkspace: (project, base, name) =>
    invoke("create_workspace", { project, base, name }),
  removeWorkspace: (project, path) =>
    invoke("remove_workspace", { project, path }),
  scanExtensions: (project) => invoke("scan_extensions", { project }),
  findSkills: (source) => invoke("find_skills", { source }),
  addSkills: (folders) => invoke("add_skills", { folders }),
  createSkill: (name, description, instructions) =>
    invoke("create_skill", { name, description, instructions }),
  removeSkill: (path) => invoke("remove_skill", { path }),
  listServers: () => invoke("list_servers"),
  saveServer: (server) => invoke("save_server", { server }),
  removeServer: (name) => invoke("remove_server", { name }),
  checkServer: (name) => invoke("check_server", { name }),
  listPlugins: () => invoke("list_plugins"),
  changePlugin: (agent, action, target) =>
    invoke("change_plugin", { agent, action, target }),
  listFolder: (root, path) => invoke("list_folder", { root, path }),
  readFile: (root, path) => invoke("read_file", { root, path }),
  writeFile: (root, path, text, expected) =>
    invoke("write_file", { root, path, text, expected }),
  createEntry: (root, path, isFolder) =>
    invoke("create_entry", { root, path, isFolder }),
  renameEntry: (root, from, to) => invoke("rename_entry", { root, from, to }),
  deleteEntry: (root, path) => invoke("delete_entry", { root, path }),
  fileTimes: (root, paths) => invoke("file_times", { root, paths }),
  dataFolder: () => invoke("data_folder"),
  openDictation: () => invoke("open_dictation"),
  updateTray: (info) => invoke("update_tray", { info }),
  quitApp: () => invoke("quit_app"),
  terminal: {
    open: (id, cwd, size, onOutput) =>
      invoke("terminal_open", {
        id,
        cwd,
        ...size,
        output: new Channel<ArrayBuffer | number[]>((bytes) =>
          onOutput(new Uint8Array(bytes))
        ),
      }),
    write: (id, data) => invoke("terminal_write", { id, data }),
    resize: (id, cols, rows) => invoke("terminal_resize", { id, cols, rows }),
    close: (id) => invoke("terminal_close", { id }),
  },
  browser: {
    open: (url, bounds) => invoke("browser_open", { url, bounds }),
    place: (bounds) => invoke("browser_place", { bounds }),
    setVisible: (visible) => invoke("browser_visible", { visible }),
    act: (action) => invoke("browser_act", { action }),
    onPage: (listener) =>
      listen<BrowserPage>("browser-page", ({ payload }) => listener(payload)),
  },
}

async function createBackend(): Promise<Backend> {
  if (import.meta.env.DEV && !isTauri()) {
    return (await import("@/lib/demo")).demo
  }
  return desktop
}

export const backend = await createBackend()
