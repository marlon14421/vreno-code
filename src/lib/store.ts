/**
 * Central app state. Handles startup, provider discovery, chats and incoming agent events.
 * Events are applied once per frame, which keeps fast token streams smooth.
 */

import { create } from "zustand"

import { toast } from "@/components/ui/toast"
import { backend } from "@/lib/api"
import {
  AUTO,
  type Candidate,
  candidates,
  classify,
  DEFAULT_ROUTING,
  effortFor,
  equalModel,
  isAccountProblem,
  pickModel,
  resolveRole,
  rolesFor,
  STAGE_TITLE,
  stagePrompt,
  takeOverPrompt,
} from "@/lib/auto"
import {
  DEFAULT_EXTENSION_SETTINGS,
  NO_EXTENSIONS,
  requestFor,
  skillHints,
  withSkill,
} from "@/lib/extensions"
import { shouldShowNews } from "@/lib/changelog"
import { addressOf, hostOf, isRemote } from "@/lib/format"
import { toLayout } from "@/lib/split"
import {
  applyEvent,
  changedFiles,
  finish,
  fromEntries,
  handoff,
  plainText,
  transcript,
} from "@/lib/transcript"
import type {
  AgentEvent,
  AssistantMessage,
  Catalog,
  Chat,
  ChatEvent,
  CustomProvider,
  Extensions,
  ExtensionSettings,
  FoundChat,
  Limit,
  McpServer,
  Message,
  Model,
  PendingRequest,
  PermissionMode,
  ProjectInfo,
  ProviderInfo,
  Role,
  Routing,
  SavedState,
  Selection,
  Settings,
  EditorLayout,
  EditorSettings,
  Skill,
  SshConnection,
  Tool,
  TurnConfig,
} from "@/lib/types"

import { version } from "../../package.json"

export type ProviderStatus =
  | { state: "missing" | "checking" | "ready" }
  | { state: "error"; error: string }

interface Limits {
  fiveHour: Limit | null
  weekly: Limit | null
}

export type PanelTab = "overview" | "changes" | "files" | "terminal" | "browser"

export type SettingsSection =
  | "general"
  | "agents"
  | "providers"
  | "skills"
  | "servers"
  | "plugins"
  | "editor"
  | "tools"
  | "shortcuts"
  | "ssh"
  | "about"

export interface Draft {
  text: string
  files: string[]
  skill: Skill | null
  chats: Chat[]
}

export type SwitchList = Exclude<
  keyof ExtensionSettings,
  "shareSkills" | "shareServers"
>

interface AppState extends SavedState {
  ready: boolean
  providers: ProviderInfo[]
  status: Record<string, ProviderStatus>
  limits: Record<string, Limits>
  mcp: Record<string, McpServer[]>
  activeChatId: string | null
  promptAddition: { id: number; text: string } | null
  newsOpen: boolean
  draftProject: string | null
  draftWorkspace: boolean
  draftBase: string | null
  draftEnvironments: string[]
  projectInfo: Record<string, ProjectInfo>
  messages: Record<string, Message[]>
  permissions: Record<string, PendingRequest[]>
  syncing: Record<string, boolean>
  editedConnection: SshConnection | "new" | null
  editedProvider: CustomProvider | "new" | null
  providersOpen: boolean
  searchOpen: boolean
  settingsOpen: boolean
  settingsSection: SettingsSection
  extensions: Extensions
  panelOpen: boolean
  panelTab: PanelTab
  start(): Promise<void>
  refreshProviders(): Promise<void>
  probe(providerId: string): Promise<void>
  signIn(providerId: string): Promise<void>
  toggleProvider(providerId: string, enabled: boolean): void
  newChat(project?: string | null): void
  openChat(chatId: string): Promise<void>
  renameChat(chatId: string, title: string): void
  deleteChat(chatId: string): Promise<void>
  addProject(): Promise<void>
  removeProject(path: string): void
  select(providerId: string, model: Model): void
  selectAuto(): void
  updateRouting(routing: Partial<Routing>): void
  saveCustomProvider(provider: CustomProvider): void
  deleteCustomProvider(providerId: string): Promise<void>
  syncChats(providerId: string): Promise<void>
  saveConnection(connection: SshConnection): void
  removeConnection(id: string): Promise<void>
  openConnection(connection: SshConnection): void
  leaveConnection(): void
  updateSharing(
    sharing: Partial<Pick<ExtensionSettings, "shareSkills" | "shareServers">>
  ): void
  configure(config: Partial<TurnConfig>): void
  updateSettings(settings: Partial<Settings>): void
  updateEditor(settings: Partial<EditorSettings>): void
  updateLayout(layout: Partial<EditorLayout>): void
  setMode(mode: SavedState["mode"]): void
  addToPrompt(text: string): void
  showPanel(tab: PanelTab): void
  openSettings(section?: SettingsSection): void
  refreshExtensions(): Promise<void>
  toggleExtension(list: SwitchList, key: string): void
  resizePanel(width: number): void
  refreshProject(): Promise<void>
  pickBranch(branch: string, isHosted?: boolean): Promise<void>
  toggleEnvironment(name: string): void
  send(draft: Draft): Promise<boolean>
  interrupt(): void
  answer(requestId: string, choiceId: string): void
  answerQuestion(requestId: string, answers: Record<string, string[]>): void
}

const EMPTY_SELECTION: Selection = {
  providerId: null,
  config: { model: null, effort: null, mode: "ask" },
}

export const DEFAULT_SETTINGS: Settings = {
  interfaceSize: 100,
  sendKey: "enter",
  newChatMode: "ask",
  showThoughts: true,
  terminalFontSize: 13,
  eventEffects: true,
  autoUpdate: true,
  keepRunning: true,
  eventMotion: true,
  startPage: "http://localhost:3000",
}

export const DEFAULT_EDITOR: EditorSettings = {
  colors: "vscode",
  fontSize: 14,
  tabSize: 2,
  typing: "full",
  autocomplete: true,
  wordWrap: false,
  minimap: true,
  autoSave: false,
}

const DEFAULT_LAYOUT: EditorLayout = {
  explorer: 240,
  chat: 400,
  terminal: 240,
  showExplorer: true,
  showChat: true,
  showTerminal: false,
  left: "files",
  right: "chat",
  showInfo: true,
  followAi: false,
}

const NARROW_PANEL = 288
const WIDE_PANEL = 460
const MAX_PANEL = 1400

export const useApp = create<AppState>((set, get) => ({
  ready: false,
  projects: [],
  chats: [],
  selection: EMPTY_SELECTION,
  disabledProviders: [],
  catalogs: {},
  settings: DEFAULT_SETTINGS,
  extensionSettings: DEFAULT_EXTENSION_SETTINGS,
  panelWidth: NARROW_PANEL,
  customProviders: [],
  accounts: {},
  routing: DEFAULT_ROUTING,
  sshConnections: [],
  mode: "chat",
  editorSettings: DEFAULT_EDITOR,
  editorLayout: DEFAULT_LAYOUT,
  openFiles: {},
  providers: [],
  status: {},
  limits: {},
  mcp: {},
  activeChatId: null,
  promptAddition: null,
  newsOpen: false,
  draftProject: null,
  draftWorkspace: false,
  draftBase: null,
  draftEnvironments: [],
  projectInfo: {},
  messages: {},
  permissions: {},
  syncing: {},
  editedConnection: null,
  editedProvider: null,
  providersOpen: false,
  searchOpen: false,
  settingsOpen: false,
  settingsSection: "general",
  extensions: NO_EXTENSIONS,
  panelOpen: true,
  panelTab: "overview",

  async start() {
    const [saved] = await Promise.all([
      backend.loadState(),
      backend.subscribe(enqueue),
    ])
    set({
      ...saved,
      settings: { ...DEFAULT_SETTINGS, ...saved?.settings },
      editorSettings: { ...DEFAULT_EDITOR, ...saved?.editorSettings },
      editorLayout: { ...DEFAULT_LAYOUT, ...saved?.editorLayout },
      openFiles: Object.fromEntries(
        Object.entries(saved?.openFiles ?? {}).map(([root, files]) => [
          root,
          toLayout(files),
        ])
      ),
      extensionSettings: {
        ...DEFAULT_EXTENSION_SETTINGS,
        ...saved?.extensionSettings,
      },
      routing: {
        ...DEFAULT_ROUTING,
        ...saved?.routing,
        roles: { ...DEFAULT_ROUTING.roles, ...saved?.routing?.roles },
      },
      sshConnections: saved?.sshConnections ?? fromHosts(saved),
      newsOpen: shouldShowNews(version, saved?.seenVersion, saved === null),
      seenVersion: version,
    })
    await shareKeys()
    set((state) => ({
      draftProject: state.projects[0] ?? null,
      selection: forNewChat(state, state.selection),
      ready: true,
    }))
    saveState()
    await get().refreshProviders()
  },

  async refreshProviders() {
    const detected = await backend.detectProviders()
    const providers = [...detected, ...get().customProviders.map(customInfo)]
    set((state) => ({
      providers,
      status: Object.fromEntries(
        providers.map((provider) => [
          provider.id,
          provider.custom
            ? { state: "ready" }
            : provider.path
              ? (state.status[provider.id] ?? { state: "checking" })
              : { state: "missing" },
        ])
      ),
    }))
    await Promise.all(
      providers
        .filter(
          ({ id, path, custom }) =>
            path && !custom && !get().disabledProviders.includes(id)
        )
        .map(({ id }) => get().probe(id))
    )
  },

  async probe(providerId) {
    set((state) => ({
      status: { ...state.status, [providerId]: { state: "checking" } },
    }))
    try {
      const events = await backend.probeProvider(providerId)
      for (const event of events) applyProviderEvent(providerId, event)
      set((state) => ({
        status: { ...state.status, [providerId]: { state: "ready" } },
      }))
      ensureSelection()
    } catch (error) {
      set((state) => ({
        status: {
          ...state.status,
          [providerId]: { state: "error", error: String(error) },
        },
      }))
    }
  },

  async signIn(providerId) {
    try {
      await backend.openLogin(providerId)
    } catch (error) {
      toast.add({
        type: "error",
        title: "Sign-in could not be opened",
        description: String(error),
      })
      return
    }
    if (signingIn.has(providerId)) return
    signingIn.add(providerId)
    const end = Date.now() + SIGN_IN_TIME
    while (Date.now() < end) {
      await new Promise((resolve) => setTimeout(resolve, SIGN_IN_LOOK))
      if (get().status[providerId]?.state === "ready") break
      const isSignedIn = await backend.probeProvider(providerId).then(
        () => true,
        () => false
      )
      if (!isSignedIn) continue
      await get().probe(providerId)
      break
    }
    signingIn.delete(providerId)
  },

  toggleProvider(providerId, enabled) {
    set((state) => ({
      disabledProviders: enabled
        ? state.disabledProviders.filter((id) => id !== providerId)
        : [...state.disabledProviders, providerId],
    }))
    const isCustom = get().customProviders.some(({ id }) => id === providerId)
    if (enabled && !isCustom) void get().probe(providerId)
    else ensureSelection()
    saveState()
  },

  newChat(project) {
    set((state) => ({
      activeChatId: null,
      draftProject: project === undefined ? state.draftProject : project,
      ...withChat(state),
      draftWorkspace: false,
      draftBase: null,
      draftEnvironments: [],
      selection: forNewChat(state, currentSelection(state)),
    }))
    ensureSelection()
  },

  async openChat(chatId) {
    if (!get().messages[chatId]) {
      const loaded = await loadChat(chatId)
      set((state) => ({
        messages: {
          ...state.messages,
          [chatId]:
            state.messages[chatId] ??
            loaded.map((message) =>
              message.role === "assistant" && message.status === "running"
                ? finish(message, "interrupted", null)
                : message
            ),
        },
      }))
    }
    set((state) => ({ activeChatId: chatId, ...withChat(state) }))
  },

  renameChat(chatId, title) {
    updateChat(chatId, { title })
    saveState()
  },

  async deleteChat(chatId) {
    const chat = get().chats.find(({ id }) => id === chatId)
    await backend.deleteChat(chatId)
    runs.delete(chatId)
    if (chat?.project && chat.workspaceBranch) {
      backend.removeWorkspace(chat.project, chat.cwd).catch(() =>
        toast.add({
          type: "info",
          title: "The workspace was kept",
          description: `It has unsaved changes: ${chat.cwd}`,
        })
      )
    }
    set((state) => {
      const messages = { ...state.messages }
      const permissions = { ...state.permissions }
      delete messages[chatId]
      delete permissions[chatId]
      return {
        messages,
        permissions,
        chats: state.chats.filter((chat) => chat.id !== chatId),
        activeChatId: state.activeChatId === chatId ? null : state.activeChatId,
      }
    })
    saveState()
  },

  async addProject() {
    const path = await backend.pickFolder()
    if (!path) return
    set((state) => ({
      projects: [path, ...state.projects.filter((known) => known !== path)],
    }))
    get().newChat(path)
    saveState()
  },

  removeProject(path) {
    set((state) => ({
      projects: state.projects.filter((known) => known !== path),
      draftProject: state.draftProject === path ? null : state.draftProject,
    }))
    saveState()
  },

  select(providerId, model) {
    const { config } = currentSelection(get())
    const modes = modesOf(get(), providerId)
    applySelection({
      providerId,
      config: {
        model: model.id,
        effort:
          config.effort && model.efforts.includes(config.effort)
            ? config.effort
            : model.defaultEffort,
        mode: modes.includes(config.mode) ? config.mode : "ask",
      },
    })
  },

  selectAuto() {
    const { config } = currentSelection(get())
    applySelection({
      providerId: AUTO,
      config: { model: AUTO, effort: null, mode: config.mode },
    })
  },

  updateRouting(routing) {
    set((state) => ({ routing: { ...state.routing, ...routing } }))
    saveState()
  },

  saveCustomProvider(provider) {
    set((state) => {
      const others = state.customProviders.filter(
        ({ id }) => id !== provider.id
      )
      return {
        customProviders: [...others, provider],
        providers: [
          ...state.providers.filter(({ id }) => id !== provider.id),
          customInfo(provider),
        ],
        status: { ...state.status, [provider.id]: { state: "ready" } },
        catalogs: {
          ...state.catalogs,
          [provider.id]: { models: provider.models, modes: ALL_MODES },
        },
        accounts: { ...state.accounts, [provider.id]: customAccount(provider) },
      }
    })
    ensureSelection()
    saveState()
  },

  async deleteCustomProvider(providerId) {
    await backend.saveApiKey(providerId, "")
    set((state) => {
      const without = <T>(record: Record<string, T>) =>
        Object.fromEntries(
          Object.entries(record).filter(([id]) => id !== providerId)
        )
      return {
        customProviders: state.customProviders.filter(
          ({ id }) => id !== providerId
        ),
        providers: state.providers.filter(({ id }) => id !== providerId),
        status: without(state.status),
        catalogs: without(state.catalogs),
        accounts: without(state.accounts),
      }
    })
    ensureSelection()
    saveState()
  },

  async syncChats(providerId) {
    const mark = (on: boolean) =>
      set((state) => ({ syncing: { ...state.syncing, [providerId]: on } }))
    mark(true)
    try {
      const found = await backend.listAgentChats(providerId)
      const { added, updated } = mergeChats(providerId, found)
      toast.add({
        type: "success",
        title: `${added} new and ${updated} updated chats`,
        description: "You can find them in the sidebar, sorted by folder.",
      })
    } catch (error) {
      toast.add({
        type: "error",
        title: "The chats could not be synced",
        description: String(error),
      })
    } finally {
      mark(false)
    }
  },

  saveConnection(connection) {
    set((state) => {
      const isKnown = state.sshConnections.some(
        ({ id }) => id === connection.id
      )
      return {
        sshConnections: isKnown
          ? state.sshConnections.map((known) =>
              known.id === connection.id ? connection : known
            )
          : [...state.sshConnections, connection],
      }
    })
    void shareKeys()
    saveState()
  },

  async removeConnection(id) {
    const { sshConnections } = get()
    const removed = sshConnections.find((known) => known.id === id)
    const others = sshConnections.filter((known) => known.id !== id)
    if (removed && !others.some(({ host }) => host === removed.host)) {
      await backend.forgetSshPassword(addressOf(removed.host, "/"))
    }
    set({ sshConnections: others })
    void shareKeys()
    saveState()
  },

  openConnection(connection) {
    const address = addressOf(connection.host, connection.path)
    get().saveConnection(connection)
    set((state) => ({
      projects: [
        address,
        ...state.projects.filter((known) => known !== address),
      ],
    }))
    get().newChat(address)
    saveState()
    backend
      .sshConnect(
        addressOf(connection.host, "/"),
        undefined,
        undefined,
        connection.key
      )
      .then((result) => {
        if (result.status === "connected") return
        toast.add({
          type: "error",
          title: `No access to ${connection.name}`,
          description: "Open the connection in the SSH settings and reconnect.",
        })
      })
      .catch((error) =>
        toast.add({
          type: "error",
          title: `No connection to ${connection.name}`,
          description: String(error),
        })
      )
  },

  leaveConnection() {
    get().newChat(get().projects.find((path) => !isRemote(path)) ?? null)
  },

  updateSharing(sharing) {
    set((state) => ({
      extensionSettings: { ...state.extensionSettings, ...sharing },
    }))
    saveState()
  },

  configure(config) {
    const selection = currentSelection(get())
    applySelection({
      ...selection,
      config: { ...selection.config, ...config },
    })
  },

  updateSettings(changes) {
    set((state) => ({ settings: { ...state.settings, ...changes } }))
    if (changes.newChatMode) {
      set((state) => ({ selection: forNewChat(state, state.selection) }))
    }
    saveState()
  },

  updateEditor(changes) {
    set((state) => ({
      editorSettings: { ...state.editorSettings, ...changes },
    }))
    saveState()
  },

  updateLayout(changes) {
    set((state) => ({ editorLayout: { ...state.editorLayout, ...changes } }))
    saveStateSoon()
  },

  setMode(mode) {
    set({ mode })
    saveState()
  },

  addToPrompt(text) {
    set((state) => ({
      promptAddition: { id: (state.promptAddition?.id ?? 0) + 1, text },
      ...withChat(state),
    }))
  },

  openSettings(settingsSection = "general") {
    set({ settingsOpen: true, settingsSection })
  },

  async refreshExtensions() {
    const project = currentFolder(get())
    const extensions = await backend.scanExtensions(project)
    if (currentFolder(get()) !== project) return
    if (JSON.stringify(extensions) !== JSON.stringify(get().extensions)) {
      set({ extensions })
    }
  },

  toggleExtension(list, key) {
    set(({ extensionSettings }) => {
      const known = extensionSettings[list]
      return {
        extensionSettings: {
          ...extensionSettings,
          [list]: known.includes(key)
            ? known.filter((entry) => entry !== key)
            : [...known, key],
        },
      }
    })
    saveState()
  },

  showPanel(panelTab) {
    const wide = panelTab !== "overview" && panelTab !== "changes"
    set((state) => ({
      panelTab,
      panelOpen: true,
      panelWidth: wide
        ? Math.max(state.panelWidth, WIDE_PANEL)
        : state.panelWidth,
    }))
    saveState()
  },

  resizePanel(width) {
    set({ panelWidth: Math.min(MAX_PANEL, Math.max(NARROW_PANEL, width)) })
    saveStateSoon()
  },

  async refreshProject() {
    const project = projectOf(get())
    if (!project) return
    const info = await backend.projectInfo(project)
    set((state) => ({
      projectInfo: { ...state.projectInfo, [project]: info },
    }))
  },

  async pickBranch(branch, isHosted = false) {
    const state = get()
    const project = projectOf(state)
    if (!project) return
    const isBase = !state.activeChatId && state.draftWorkspace
    try {
      if (isBase) {
        const draftBase = isHosted
          ? await backend.fetchBranch(project, branch, false)
          : branch
        if (projectOf(get()) === project) set({ draftBase })
        return
      }
      if (isHosted) await backend.fetchBranch(project, branch, true)
      else await backend.switchBranch(project, branch)
    } catch (error) {
      toast.add({
        type: "error",
        title: "The branch could not be switched",
        description: String(error),
      })
    }
    await get().refreshProject()
  },

  toggleEnvironment(name) {
    const flip = (names: string[]) =>
      names.includes(name)
        ? names.filter((entry) => entry !== name)
        : [...names, name]
    const { activeChatId, chats } = get()
    if (!activeChatId) {
      set((state) => ({ draftEnvironments: flip(state.draftEnvironments) }))
      return
    }
    const chat = chats.find(({ id }) => id === activeChatId)
    updateChat(activeChatId, { environments: flip(chat?.environments ?? []) })
    saveState()
  },

  async send({ text, files, skill, chats: mentioned }) {
    const state = get()
    const selection = currentSelection(state)
    const steps = stepsFor(state, selection, text || skill?.name || "")
    if (steps.length === 0) {
      set({ providersOpen: true })
      return false
    }
    let chat = state.chats.find(({ id }) => id === state.activeChatId)
    if (sending || (chat && isRunning(state, chat.id))) return false
    sending = true
    let references: string
    try {
      if (!chat) {
        const title = titleFrom(text || skill?.name || "New chat")
        chat = {
          id: crypto.randomUUID(),
          title,
          ...(await prepareFolder(state, title)),
          environments: state.draftEnvironments,
          ...selection,
          sessionId: null,
          sessionProvider: null,
          usage: null,
          updatedAt: Date.now(),
        }
      }
      references = await quoteChats(mentioned)
    } catch (error) {
      toast.add({
        type: "error",
        title: "The chat could not be started",
        description: String(error),
      })
      return false
    } finally {
      sending = false
    }
    const { id: chatId } = chat
    const history = state.messages[chatId] ?? []
    const updated: Chat = {
      ...chat,
      providerId: selection.providerId,
      config: selection.config,
      updatedAt: Date.now(),
    }
    set((current) => ({
      activeChatId: chatId,
      chats: [updated, ...current.chats.filter(({ id }) => id !== chatId)],
      messages: {
        ...current.messages,
        [chatId]: [
          ...history,
          {
            role: "user",
            id: crypto.randomUUID(),
            text,
            files,
            skill: skill?.name,
            chats: mentioned.map(({ title }) => title),
          },
        ],
      },
    }))
    const message = withSkill(skill, text) + references
    const request = files.length
      ? `${message}\n\nAttached files:\n${files.map((file) => `- ${file}`).join("\n")}`
      : message
    runs.set(chatId, {
      key: chatId,
      index: 0,
      steps,
      history,
      request,
      results: [],
      tried: [],
      leftover: null,
    })
    void runStep(chatId)
    return true
  },

  interrupt() {
    const { activeChatId } = get()
    if (activeChatId) void backend.interrupt(sessionOf(activeChatId))
  },

  answer(requestId, choiceId) {
    const { activeChatId } = get()
    if (activeChatId) {
      void backend.answerPermission(
        sessionOf(activeChatId),
        requestId,
        choiceId
      )
    }
  },

  answerQuestion(requestId, answers) {
    const { activeChatId } = get()
    if (activeChatId) {
      void backend.answerQuestion(sessionOf(activeChatId), requestId, answers)
    }
  },
}))

let sending = false

const SIGN_IN_TIME = 5 * 60 * 1000
const SIGN_IN_LOOK = 4000
const signingIn = new Set<string>()

const ALL_MODES: PermissionMode[] = ["ask", "edits", "plan", "full"]

interface Step {
  role: Role | null
  providerId: string
  modelId: string | null
  modelName: string
  effort: string | null
  replaces?: string
}

interface Run {
  key: string
  index: number
  steps: Step[]
  history: Message[]
  request: string
  results: { role: Role; text: string }[]
  tried: string[]
  leftover: { text: string; files: string[] } | null
}

const MAX_TRIES = 4
const REST_TIME = 10 * 60 * 1000
const resting = new Map<string, number>()

const runs = new Map<string, Run>()
const sessionProviders = new Map<string, string>()

function sessionOf(chatId: string) {
  return runs.get(chatId)?.key ?? chatId
}

function customInfo({ id, name, baseUrl }: CustomProvider): ProviderInfo {
  return { id, name, vendor: "", website: baseUrl, path: baseUrl, custom: true }
}

function customAccount({ baseUrl }: CustomProvider) {
  const host = URL.parse(baseUrl)?.hostname ?? baseUrl
  const isLocal =
    /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\]|.*\.local$)/.test(
      host
    )
  return { kind: isLocal ? ("local" as const) : ("api" as const), label: host }
}

function modesOf(state: Pick<AppState, "catalogs">, providerId: string | null) {
  if (providerId === AUTO) return ALL_MODES
  return state.catalogs[providerId ?? ""]?.modes ?? ["ask"]
}

export function autoCandidates(
  state: Pick<
    AppState,
    "providers" | "status" | "disabledProviders" | "catalogs" | "limits"
  >
) {
  const usable = state.providers
    .map(({ id }) => id)
    .filter((id) => isUsable(state, id))
  const awake = usable.filter((id) => (resting.get(id) ?? 0) < Date.now())
  return candidates(state.catalogs, awake.length ? awake : usable, state.limits)
}

function stepsFor(
  state: AppState,
  { providerId, config }: Selection,
  text: string
): Step[] {
  if (!providerId) return []
  if (providerId !== AUTO) {
    const model = state.catalogs[providerId]?.models.find(
      ({ id }) => id === config.model
    )
    const provider = state.providers.find(({ id }) => id === providerId)
    return [
      {
        role: null,
        providerId,
        modelId: config.model,
        modelName: model?.name ?? provider?.name ?? providerId,
        effort: config.effort,
      },
    ]
  }
  const options = autoCandidates(state)
  const step = (role: Role | null, found: Candidate | null): Step[] =>
    found
      ? [
          {
            role,
            providerId: found.providerId,
            modelId: found.model.id,
            modelName: found.model.name,
            effort: effortFor(role ?? classify(text), found.model),
          },
        ]
      : []
  const task = classify(text)
  if (!state.routing.several || task === "quick") {
    return step(null, pickModel(task, options))
  }
  const roles = rolesFor(state.routing)
  return roles.flatMap((role) =>
    step(
      roles.length > 1 ? role : null,
      resolveRole(role, state.routing.roles[role], options)
    )
  )
}

async function runStep(chatId: string) {
  const run = runs.get(chatId)
  const state = useApp.getState()
  const chat = state.chats.find(({ id }) => id === chatId)
  if (!run || !chat) return
  const { role, providerId, modelId, modelName, effort, replaces } =
    run.steps[run.index]
  const isSide = role !== null && role !== "code"
  const isReading = role === "research" || role === "plan"
  const key = isSide ? `${chatId}~${role}` : chatId
  run.key = key
  sessionProviders.set(key, providerId)
  const sessionId =
    !isSide && chat.sessionProvider === providerId ? chat.sessionId : null
  if (!isSide) updateChat(chatId, { sessionId, sessionProvider: providerId })
  const wanted = isReading ? "plan" : chat.config.mode
  const modes = modesOf(state, providerId)
  useApp.setState((current) => ({
    messages: {
      ...current.messages,
      [chatId]: [
        ...(current.messages[chatId] ?? []),
        {
          role: "assistant",
          id: crypto.randomUUID(),
          providerId,
          modelName,
          step: role ?? undefined,
          replaces,
          parts: [],
          status: "running",
          error: null,
          startedAt: Date.now(),
          durationMs: null,
        },
      ],
    },
  }))
  saveState()
  saveMessages(chatId)
  const task = role ? stagePrompt(role, run.request, run.results) : run.request
  const body = run.leftover
    ? takeOverPrompt(task, run.leftover.text, run.leftover.files)
    : task
  const custom = state.customProviders.find(({ id }) => id === providerId)
  const remote = isRemote(chat.cwd)
  const extensions = requestFor(
    state.extensions,
    state.extensionSettings,
    providerId,
    state.mcp[providerId]
  )
  try {
    await backend.sendPrompt({
      chatId: key,
      providerId,
      cwd: chat.cwd,
      sessionId,
      config: {
        model: modelId,
        effort,
        mode: modes.includes(wanted) ? wanted : "ask",
      },
      extensions: remote ? { ...extensions, sharedServers: [] } : extensions,
      skills: remote
        ? []
        : skillHints(state.extensions, state.extensionSettings, providerId),
      stage: isReading,
      endpoint: custom ? { id: custom.id, baseUrl: custom.baseUrl } : null,
      project: chat.project ?? chat.cwd,
      environments: chat.environments ?? [],
      text: sessionId ? body : handoff(run.history, body),
    })
  } catch (error) {
    enqueue({
      chatId: key,
      event: { type: "turnDone", status: "failed", error: String(error) },
    })
  }
}

function nextStep(chatId: string) {
  const run = runs.get(chatId)
  if (!run) return
  if (run.key !== chatId) void backend.closeSession(run.key)
  const last = useApp.getState().messages[chatId]?.at(-1)
  const { role } = run.steps[run.index]
  const hasNext = run.index + 1 < run.steps.length
  if (last?.role === "assistant" && last.status === "failed") {
    if (takeOver(chatId, run, last)) return
  }
  if (last?.role !== "assistant" || last.status !== "completed" || !hasNext) {
    runs.delete(chatId)
    return
  }
  if (role) run.results.push({ role, text: plainText(last) })
  run.index += 1
  run.tried = []
  run.leftover = null
  void runStep(chatId)
}

function takeOver(chatId: string, run: Run, failed: AssistantMessage) {
  const state = useApp.getState()
  const chat = state.chats.find(({ id }) => id === chatId)
  const step = run.steps[run.index]
  const { providerId, modelId, modelName } = step
  const isAccount = isAccountProblem(failed.error)
  if (isAccount) resting.set(providerId, Date.now() + REST_TIME)
  if (!state.routing.fallback || !chat) return false
  run.tried.push(`${providerId}/${modelId}`)
  if (isAccount) run.tried.push(providerId)
  const isLocal = state.accounts[providerId]?.kind === "local"
  const options = autoCandidates(state).filter(
    ({ providerId: id, model }) =>
      !run.tried.includes(id) &&
      !run.tried.includes(`${id}/${model.id}`) &&
      (!isLocal || state.accounts[id]?.kind === "local")
  )
  const found =
    run.tried.filter((entry) => entry.includes("/")).length < MAX_TRIES
      ? equalModel(
          { providerId, modelId: modelId ?? "" },
          state.catalogs,
          options
        )
      : null
  if (!found) {
    toast.add({
      type: "error",
      title: `${modelName} could not finish`,
      description: "No other connected model of the same strength is free.",
    })
    return false
  }
  const { model } = found
  const effort =
    step.effort && model.efforts.includes(step.effort)
      ? step.effort
      : effortFor(step.role ?? classify(run.request), model)
  const known = run.leftover
  run.leftover = {
    text: [known?.text, plainText(failed)]
      .filter((text) => text && text !== failed.error)
      .join("\n\n"),
    files: [
      ...new Set([
        ...(known?.files ?? []),
        ...changedFiles([failed]).map(({ path }) => path),
      ]),
    ],
  }
  run.steps[run.index] = {
    ...step,
    providerId: found.providerId,
    modelId: model.id,
    modelName: model.name,
    effort,
    replaces: modelName,
  }
  if (chat.providerId !== AUTO) {
    updateChat(chatId, {
      providerId: found.providerId,
      config: { ...chat.config, model: model.id, effort },
    })
  }
  toast.add({
    title: `${model.name} takes over`,
    description: `${modelName} ${isAccount ? "is not available right now" : "stopped with an error"}.`,
  })
  void runStep(chatId)
  return true
}

async function loadChat(chatId: string): Promise<Message[]> {
  const saved = await backend.loadMessages(chatId)
  if (saved?.length) return saved
  const state = useApp.getState()
  const chat = state.chats.find(({ id }) => id === chatId)
  if (!chat?.imported || !chat.sessionProvider || !chat.sessionId) return []
  const { sessionProvider, sessionId, cwd } = chat
  try {
    const entries = await backend.readAgentChat(sessionProvider, sessionId, cwd)
    const provider = state.providers.find(({ id }) => id === sessionProvider)
    const messages = fromEntries(
      entries,
      sessionProvider,
      provider?.name ?? sessionProvider
    )
    void backend.saveMessages(chatId, messages)
    return messages
  } catch (error) {
    toast.add({
      type: "error",
      title: "The chat could not be read",
      description: String(error),
    })
    return []
  }
}

function mergeChats(providerId: string, found: FoundChat[]) {
  const state = useApp.getState()
  const known = new Map(
    state.chats
      .filter((chat) => chat.sessionProvider === providerId)
      .map((chat) => [chat.sessionId, chat])
  )
  const models = state.catalogs[providerId]?.models ?? []
  const model = models.find(({ isDefault }) => isDefault) ?? models[0]
  const changed = new Map<string, Chat>()
  const added: Chat[] = []
  for (const { sessionId, title, cwd, updatedAt } of found) {
    const chat = known.get(sessionId)
    if (title.startsWith(STAGE_TITLE)) continue
    if (!chat) {
      added.push({
        id: crypto.randomUUID(),
        title,
        cwd,
        imported: true,
        providerId,
        config: {
          model: model?.id ?? null,
          effort: model?.defaultEffort ?? null,
          mode: "ask",
        },
        sessionId,
        sessionProvider: providerId,
        usage: null,
        updatedAt,
      })
    } else if (
      chat.imported &&
      updatedAt > chat.updatedAt + 2000 &&
      !isRunning(state, chat.id)
    ) {
      changed.set(chat.id, { ...chat, updatedAt })
    }
  }
  const messages = { ...state.messages }
  for (const id of changed.keys()) {
    delete messages[id]
    void backend.saveMessages(id, [])
  }
  useApp.setState({
    messages,
    activeChatId: changed.has(state.activeChatId ?? "")
      ? null
      : state.activeChatId,
    chats: [
      ...state.chats.map((chat) => changed.get(chat.id) ?? chat),
      ...added,
    ].sort((a, b) => b.updatedAt - a.updatedAt),
  })
  saveState()
  return { added: added.length, updated: changed.size }
}

function shareKeys() {
  return backend.setSshKeys(
    Object.fromEntries(
      useApp
        .getState()
        .sshConnections.filter(({ key }) => key)
        .map(({ host, key }) => [addressOf(host, "/"), key as string])
    )
  )
}

function fromHosts(saved: object | null): SshConnection[] {
  const hosts = (saved as { sshHosts?: string[] } | null)?.sshHosts ?? []
  const projects = (saved as Partial<SavedState> | null)?.projects ?? []
  return hosts.map((host) => ({
    id: crypto.randomUUID(),
    name: host,
    host,
    path:
      projects
        .find((path) => hostOf(path) === host)
        ?.slice(addressOf(host, "").length) ?? "",
  }))
}

async function prepareFolder(
  { draftProject, draftWorkspace, draftBase, projectInfo }: AppState,
  title: string
): Promise<Pick<Chat, "cwd" | "project" | "workspaceBranch">> {
  if (!draftProject) return { cwd: await backend.defaultFolder() }
  const branches = projectInfo[draftProject]?.branches
  if (isRemote(draftProject)) return { cwd: draftProject }
  const base = draftBase ?? branches?.current ?? branches?.names[0]
  if (!draftWorkspace || !base) return { cwd: draftProject }
  const { path, branch } = await backend.createWorkspace(
    draftProject,
    base,
    title
  )
  return { cwd: path, project: draftProject, workspaceBranch: branch }
}

async function quoteChats(chats: Chat[]) {
  const quotes = await Promise.all(
    chats.map(async ({ id, title }) => {
      const messages =
        useApp.getState().messages[id] ?? (await backend.loadMessages(id)) ?? []
      return `\n\nEarlier chat "${title}" for reference:\n<conversation>\n${transcript(messages, 15_000)}\n</conversation>`
    })
  )
  return quotes.join("")
}

export function projectOf(
  state: Pick<AppState, "chats" | "activeChatId" | "draftProject">
) {
  const chat = state.chats.find(({ id }) => id === state.activeChatId)
  return chat ? (chat.project ?? chat.cwd) : state.draftProject
}

export function currentFolder(
  state: Pick<AppState, "chats" | "activeChatId" | "draftProject">
) {
  const chat = state.chats.find(({ id }) => id === state.activeChatId)
  return chat?.cwd ?? state.draftProject
}

export function currentSelection(
  state: Pick<AppState, "chats" | "activeChatId" | "selection">
): Selection {
  return (
    state.chats.find(({ id }) => id === state.activeChatId) ?? state.selection
  )
}

function forNewChat(
  { settings, catalogs }: Pick<AppState, "settings" | "catalogs">,
  { providerId, config }: Selection
): Selection {
  const modes = modesOf({ catalogs }, providerId)
  const mode = modes.includes(settings.newChatMode)
    ? settings.newChatMode
    : "ask"
  return { providerId, config: { ...config, mode } }
}

export function isRunning(
  state: Pick<AppState, "messages">,
  chatId: string | null
) {
  const last = chatId ? state.messages[chatId]?.at(-1) : undefined
  return last?.role === "assistant" && last.status === "running"
}

export function isUsable(
  state: Pick<AppState, "status" | "disabledProviders">,
  providerId: string
) {
  return (
    state.status[providerId]?.state === "ready" &&
    !state.disabledProviders.includes(providerId)
  )
}

export function useSelection() {
  const chat = useApp((state) =>
    state.chats.find(({ id }) => id === state.activeChatId)
  )
  const draft = useApp((state) => state.selection)
  return chat ?? draft
}

function withChat({
  mode,
  editorLayout,
}: Pick<AppState, "mode" | "editorLayout">): Partial<AppState> {
  if (mode !== "code") return {}
  return { editorLayout: { ...editorLayout, showChat: true, right: "chat" } }
}

function titleFrom(text: string) {
  const line = text.trim().split("\n")[0]
  return line.length > 60 ? `${line.slice(0, 57)}…` : line
}

function updateChat(chatId: string, changes: Partial<Chat>) {
  useApp.setState((state) => ({
    chats: state.chats.map((chat) =>
      chat.id === chatId ? { ...chat, ...changes } : chat
    ),
  }))
}

function applySelection({ providerId, config }: Selection) {
  const { activeChatId } = useApp.getState()
  if (activeChatId) updateChat(activeChatId, { providerId, config })
  useApp.setState({ selection: { providerId, config } })
  saveState()
}

function ensureSelection() {
  const state = useApp.getState()
  const { providerId, config } = state.selection
  if (providerId === AUTO) return
  const model =
    providerId &&
    state.catalogs[providerId]?.models.some(({ id }) => id === config.model)
  if (providerId && model && isUsable(state, providerId)) return
  if (providerId && state.status[providerId]?.state === "checking") return
  const next = state.providers.find(
    ({ id }) => isUsable(state, id) && state.catalogs[id]?.models.length
  )
  if (!next) return
  const { models } = state.catalogs[next.id] as Catalog
  const preferred = models.find(({ isDefault }) => isDefault) ?? models[0]
  useApp.setState({
    selection: {
      providerId: next.id,
      config: {
        model: preferred.id,
        effort: preferred.defaultEffort,
        mode: state.selection.config.mode,
      },
    },
  })
  useApp.setState((current) => ({
    selection: forNewChat(current, current.selection),
  }))
  saveState()
}

function applyProviderEvent(providerId: string, event: AgentEvent) {
  useApp.setState((state) => {
    switch (event.type) {
      case "catalog":
        return {
          catalogs: {
            ...state.catalogs,
            [providerId]: { models: event.models, modes: event.modes },
          },
        }
      case "limits": {
        const known = state.limits[providerId]
        return {
          limits: {
            ...state.limits,
            [providerId]: {
              fiveHour: event.fiveHour ?? known?.fiveHour ?? null,
              weekly: event.weekly ?? known?.weekly ?? null,
            },
          },
        }
      }
      case "account":
        return {
          accounts: {
            ...state.accounts,
            [providerId]: { kind: event.kind, label: event.label },
          },
        }
      case "mcp":
        return { mcp: { ...state.mcp, [providerId]: event.servers } }
      default:
        return state
    }
  })
}

let queue: ChatEvent[] = []

function enqueue(event: ChatEvent) {
  if (queue.push(event) > 1) return
  let flushed = false
  const once = () => {
    if (flushed) return
    flushed = true
    flush()
  }
  requestAnimationFrame(once)
  setTimeout(once, 50)
}

type ToolListener = (chatId: string, tool: Tool) => void
const toolListeners = new Set<ToolListener>()

export function onTool(listener: ToolListener) {
  toolListeners.add(listener)
  return () => {
    toolListeners.delete(listener)
  }
}

function flush() {
  const events = queue.map(({ chatId: key, event }) => {
    const [chatId] = key.split("~")
    return { key, chatId, event, isActive: sessionOf(chatId) === key }
  })
  queue = []
  const finished = new Set<string>()
  const touched = new Set<string>()
  useApp.setState((state) => {
    const messages = { ...state.messages }
    const permissions = { ...state.permissions }
    for (const { chatId, event, isActive } of events) {
      const known = messages[chatId]
      if (!known || !isActive) continue
      const next = applyEvent(known, event)
      if (next !== known) {
        messages[chatId] = next
        touched.add(chatId)
      }
      if (event.type === "permission" || event.type === "question") {
        permissions[chatId] = [...(permissions[chatId] ?? []), event]
      } else if (event.type === "permissionResolved") {
        permissions[chatId] = (permissions[chatId] ?? []).filter(
          ({ requestId }) => requestId !== event.requestId
        )
      } else if (event.type === "turnDone" || event.type === "closed") {
        permissions[chatId] = []
        finished.add(chatId)
      }
    }
    return { messages, permissions }
  })
  for (const entry of events) applyChatEvent(entry)
  for (const chatId of touched) {
    if (finished.has(chatId)) saveMessages(chatId)
    else saveMessagesSoon(chatId)
  }
  for (const { chatId, event, isActive } of events) {
    if (event.type === "tool" && isActive) {
      for (const listener of toolListeners) listener(chatId, event.tool)
    }
    if (event.type === "turnDone" && isActive) nextStep(chatId)
  }
  if (finished.size) {
    saveState()
    void useApp.getState().refreshProject()
  }
}

function applyChatEvent({
  key,
  chatId,
  event,
  isActive,
}: {
  key: string
  chatId: string
  event: AgentEvent
  isActive: boolean
}) {
  const state = useApp.getState()
  const chat = state.chats.find(({ id }) => id === chatId)
  if (!chat) return
  if (event.type === "session") {
    if (key === chatId) updateChat(chatId, { sessionId: event.sessionId })
  } else if (event.type === "usage") {
    if (!isActive) return
    const window = event.window ?? chat.usage?.window ?? null
    updateChat(chatId, { usage: { used: event.used, window } })
  } else if (event.type === "closed") {
    const last = state.messages[chatId]?.at(-1)
    if (
      key === chatId &&
      last?.role === "assistant" &&
      last.status === "failed"
    ) {
      updateChat(chatId, { sessionId: null })
    }
  } else {
    const providerId = sessionProviders.get(key)
    if (!providerId) return
    const isCustom = state.customProviders.some(({ id }) => id === providerId)
    if (!isCustom || event.type === "mcp") applyProviderEvent(providerId, event)
  }
}

const timers = new Map<string, ReturnType<typeof setTimeout>>()

function saveMessagesSoon(chatId: string) {
  if (timers.has(chatId)) return
  timers.set(
    chatId,
    setTimeout(() => saveMessages(chatId), 2000)
  )
}

function saveMessages(chatId: string) {
  clearTimeout(timers.get(chatId))
  timers.delete(chatId)
  const messages = useApp.getState().messages[chatId]
  if (messages) backend.saveMessages(chatId, messages).catch(reportSaveError)
}

let stateTimer: ReturnType<typeof setTimeout> | undefined

export function saveStateSoon() {
  clearTimeout(stateTimer)
  stateTimer = setTimeout(saveState, 500)
}

const SAVED = [
  "projects",
  "chats",
  "selection",
  "disabledProviders",
  "catalogs",
  "settings",
  "extensionSettings",
  "panelWidth",
  "customProviders",
  "accounts",
  "routing",
  "sshConnections",
  "mode",
  "editorSettings",
  "editorLayout",
  "openFiles",
  "seenVersion",
] as const satisfies readonly (keyof SavedState)[]

function saveState() {
  clearTimeout(stateTimer)
  const state = useApp.getState()
  const saved = Object.fromEntries(SAVED.map((key) => [key, state[key]]))
  backend.saveState(saved as unknown as SavedState).catch(reportSaveError)
}

function reportSaveError(error: unknown) {
  toast.add({
    type: "error",
    title: "Your changes could not be saved",
    description: String(error),
  })
}
