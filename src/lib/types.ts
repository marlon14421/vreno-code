/**
 * Shared types. The event types mirror `src-tauri/src/events.rs`.
 */

export type PermissionMode = "ask" | "edits" | "plan" | "full"

export interface TurnConfig {
  model: string | null
  effort: string | null
  mode: PermissionMode
}

export interface Model {
  id: string
  name: string
  description: string | null
  efforts: string[]
  defaultEffort: string | null
  contextWindow: number | null
  isDefault: boolean
}

export interface Limit {
  percent: number
  resetsAt: number | string | null
}

export interface McpServer {
  name: string
  status: string
}

export interface FileChange {
  path: string
  added: number
  removed: number
  diff: string
}

export type ToolKind = "edit" | "command" | "read" | "search" | "web" | "other"

export interface Used {
  kind: "skill" | "server"
  name: string
}

export interface Tool {
  id: string
  kind: ToolKind
  title: string
  status: "running" | "done" | "failed"
  files: FileChange[]
  output: string | null
  used?: Used | null
}

export interface Choice {
  id: string
  label: string
  kind: "allow" | "allowAlways" | "deny"
}

export interface Permission {
  requestId: string
  title: string
  detail: string | null
  toolId: string | null
  choices: Choice[]
}

export interface Question {
  id: string
  header: string | null
  text: string
  options: { label: string; description: string | null }[]
  multiple: boolean
  secret: boolean
}

export type PendingRequest =
  | ({ type: "permission" } & Permission)
  | { type: "question"; requestId: string; questions: Question[] }

export interface Account {
  kind: "plan" | "api" | "local"
  label: string | null
}

export type TurnStatus = "completed" | "interrupted" | "failed"

export type AgentEvent =
  | { type: "session"; sessionId: string }
  | { type: "catalog"; models: Model[]; modes: PermissionMode[] }
  | { type: "text"; id: string; delta: string }
  | { type: "thinking"; id: string; delta: string }
  | { type: "tool"; tool: Tool }
  | { type: "toolOutput"; id: string; delta: string }
  | PendingRequest
  | ({ type: "account" } & Account)
  | { type: "permissionResolved"; requestId: string }
  | { type: "usage"; used: number; window: number | null }
  | { type: "limits"; fiveHour: Limit | null; weekly: Limit | null }
  | { type: "mcp"; servers: McpServer[] }
  | { type: "turnDone"; status: TurnStatus; error: string | null }
  | { type: "closed"; error: string | null }

export interface ChatEvent {
  chatId: string
  event: AgentEvent
}

export interface ProviderInfo {
  id: string
  name: string
  vendor: string
  website: string
  path: string | null
  custom?: boolean
}

export interface CustomProvider {
  id: string
  name: string
  baseUrl: string
  models: Model[]
}

export interface Endpoint {
  id: string
  baseUrl: string
}

export type Role = "research" | "plan" | "code" | "review"

export interface ModelRef {
  providerId: string
  modelId: string
}

export type RoleChoice = ModelRef | "auto" | "off"

export interface Routing {
  several: boolean
  fallback: boolean
  roles: Record<Role, RoleChoice>
}

export interface FoundChat {
  sessionId: string
  title: string
  cwd: string
  updatedAt: number
}

export type ImportedEntry =
  { type: "user"; text: string } | { type: "event"; event: AgentEvent }

export interface RemoteInfo {
  system: string
  home: string
  agents: string[]
}

export type SshResult =
  | ({ status: "connected" } & RemoteInfo)
  | { status: "unknownHost"; fingerprint: string }
  | { status: "passwordNeeded" }

export interface SshConnection {
  id: string
  name: string
  host: string
  path: string
  key?: string
}

export interface FoundSkill {
  name: string
  description: string
  folder: string
}

export interface ServerDefinition {
  name: string
  command: string
  args: string[]
  url: string
  sse: boolean
  values: Record<string, string>
}

export interface PluginOffer {
  id: string
  name: string
  description: string
  marketplace: string
  agent: string
  installed: boolean
}

export type PluginAction = "install" | "remove" | "addMarketplace" | "update"

export interface Catalog {
  models: Model[]
  modes: PermissionMode[]
}

export type Part =
  | { type: "text"; id: string; text: string }
  | { type: "thinking"; id: string; text: string }
  | { type: "tool"; id: string; tool: Tool }

export interface UserMessage {
  role: "user"
  id: string
  text: string
  files: string[]
  skill?: string
  chats?: string[]
}

export interface AssistantMessage {
  role: "assistant"
  id: string
  providerId: string
  modelName: string
  step?: Role
  replaces?: string
  parts: Part[]
  status: "running" | TurnStatus
  error: string | null
  startedAt: number
  durationMs: number | null
}

export type Message = UserMessage | AssistantMessage

export interface Usage {
  used: number
  window: number | null
}

export interface Selection {
  providerId: string | null
  config: TurnConfig
}

export interface Chat extends Selection {
  id: string
  title: string
  cwd: string
  project?: string
  workspaceBranch?: string
  environments?: string[]
  imported?: boolean
  sessionId: string | null
  sessionProvider: string | null
  usage: Usage | null
  updatedAt: number
}

export type SendKey = "enter" | "modEnter"

export interface Settings {
  interfaceSize: number
  sendKey: SendKey
  newChatMode: Exclude<PermissionMode, "full">
  showThoughts: boolean
  terminalFontSize: number
  eventEffects: boolean
  autoUpdate: boolean
  keepRunning: boolean
  eventMotion: boolean
  startPage: string
}

export interface Skill {
  name: string
  description: string
  path: string
  agents: string[]
  plugin: string | null
  project: boolean
}

export interface Plugin {
  id: string
  name: string
  agent: string
}

export interface ServerInfo {
  name: string
  agent: string
  target: string
  project: boolean
}

export interface Extensions {
  skills: Skill[]
  plugins: Plugin[]
  servers: ServerInfo[]
}

export interface ExtensionSettings {
  disabledSkills: string[]
  disabledServers: string[]
  disabledPlugins: string[]
  privateServers: string[]
  shareSkills: boolean
  shareServers: boolean
}

export interface ExtensionRequest {
  disabledSkills: { name: string; path: string }[]
  disabledServers: string[]
  disabledPlugins: string[]
  sharedServers: { agent: string; name: string }[]
}

export interface ProjectInfo {
  branches: { current: string | null; names: string[]; host: string | null }
  environments: string[]
}

export interface ProjectFile {
  path: string
  isFolder: boolean
}

export interface Workspace {
  path: string
  branch: string
}

export interface FolderEntry {
  name: string
  path: string
  isFolder: boolean
}

export interface TextFile {
  text: string
  truncated: boolean
  writable: boolean
  stamp: string
}

export type TypingAnimation = "off" | "cursor" | "full"

export interface EditorSettings {
  colors: string
  fontSize: number
  tabSize: number
  typing: TypingAnimation
  autocomplete: boolean
  wordWrap: boolean
  minimap: boolean
  autoSave: boolean
}

export interface EditorLayout {
  explorer: number
  chat: number
  terminal: number
  showExplorer: boolean
  showChat: boolean
  showTerminal: boolean
  left: "files" | "git"
  right: "chat" | "changes" | "browser"
  showInfo: boolean
  followAi: boolean
}

export interface GitChange {
  path: string
  kind: "new" | "changed" | "deleted" | "renamed" | "conflict"
  staged: boolean
}

export interface GitStatus {
  branch: string | null
  upstream: string | null
  ahead: number
  behind: number
  files: GitChange[]
}

export type GitAction = "stage" | "unstage" | "discard" | "push" | "pull"

export interface OpenFiles {
  paths: string[]
  active: string | null
}

export interface FilePane extends OpenFiles {
  id: string
}

export interface FileSplit {
  id: string
  direction: "row" | "column"
  sizes: number[]
  children: FileNode[]
}

export type FileNode = FilePane | FileSplit

export interface FileLayout {
  focus: string
  root: FileNode
}

export interface TrayInfo {
  status: string
  model: string
  update: string
  unsaved: boolean
  background: boolean
}

export interface Bounds {
  x: number
  y: number
  width: number
  height: number
}

export interface BrowserPage {
  url: string
  loading: boolean
}

export interface SavedState {
  seenVersion?: string
  mode: "chat" | "code"
  editorSettings: EditorSettings
  editorLayout: EditorLayout
  openFiles: Record<string, FileLayout>
  settings: Settings
  extensionSettings: ExtensionSettings
  panelWidth: number
  customProviders: CustomProvider[]
  accounts: Record<string, Account>
  routing: Routing
  sshConnections: SshConnection[]
  projects: string[]
  chats: Chat[]
  selection: Selection
  disabledProviders: string[]
  catalogs: Record<string, Catalog>
}

export interface PromptRequest {
  chatId: string
  providerId: string
  cwd: string
  sessionId: string | null
  config: TurnConfig
  text: string
  extensions: ExtensionRequest
  project: string
  environments: string[]
  skills: { name: string; description: string; path: string }[]
  stage: boolean
  endpoint: Endpoint | null
}
