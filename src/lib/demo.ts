/**
 * Demo backend for browser development. It replays a scripted agent turn and never
 * reaches production builds.
 */

import type { Backend } from "@/lib/api"
import type {
  AgentEvent,
  ChatEvent,
  Model,
  PermissionMode,
  SavedState,
  Tool,
} from "@/lib/types"

const model = (id: string, name: string, isDefault = false): Model => ({
  id,
  name,
  description: null,
  efforts: ["low", "medium", "high"],
  defaultEffort: "medium",
  contextWindow: 200_000,
  isDefault,
})

const catalogs: Record<string, Model[]> = {
  claude: [model("opus", "Opus 5.6", true), model("sonnet", "Sonnet 5.6")],
  codex: [model("astra", "GPT-6.3-Astra", true), model("sol", "GPT-6.2-Sol")],
  opencode: [model("free", "OpenCode Free", true)],
  grok: [model("grok", "Grok", true)],
}

const names: [string, string, string][] = [
  ["claude", "Claude Code", "Anthropic"],
  ["codex", "Codex", "OpenAI"],
  ["gemini", "Gemini CLI", "Google"],
  ["opencode", "OpenCode", "OpenCode"],
  ["qwen", "Qwen Code", "Alibaba"],
  ["grok", "Grok Build", "xAI"],
]

const edit = (path: string, added: number, removed: number): Tool => ({
  id: path,
  kind: "edit",
  title: path,
  status: "done",
  output: null,
  files: [
    {
      path: `/work/my-app/${path}`,
      added,
      removed,
      diff: `@@ -1,${removed + 1} +1,${added + 1} @@\n import { session } from "./session"\n${"-  const token = readToken()\n".repeat(removed)}${"+  const user = await requireUser(request)\n".repeat(added)}`,
    },
  ],
})

const command = (status: Tool["status"]): Tool => ({
  id: "test",
  kind: "command",
  title: "npm test",
  status,
  files: [],
  output: status === "done" ? "Tests  48 passed (48)" : null,
})

const answer = `The login check now runs **before** the request is sent. I moved it into \`src/auth/session.ts\`, so both routes share it.

### What changed

| File | Change | Why |
| --- | --- | --- |
| \`session.ts\` | New \`requireUser()\` helper | One place for the check |
| \`Login.tsx\` | Uses the helper | Removes the duplicate code |
| \`guard.rs\` | Rejects expired tokens | Safer sign-in |

\`\`\`ts
const user = await requireUser(request)
\`\`\`

All 48 tests pass.`

const DEMO_FILES: Record<string, string> = {
  "app.tsx": `import { useState } from "react"

interface Props {
  name: string
  onSave: (count: number) => Promise<void>
}

/** Counts clicks and saves them. */
export function Counter({ name, onSave }: Props) {
  const [count, setCount] = useState(0)

  async function save() {
    if (count > 0) await onSave(count)
  }

  return (
    <section className="counter">
      <h2>Hello, {name}!</h2>
      <button onClick={() => setCount(count + 1)}>Clicked {count} times</button>
      <button disabled={count === 0} onClick={save}>
        Save
      </button>
    </section>
  )
}
`,
  "main.rs": `use std::collections::HashMap;

/// Counts how often each word appears.
fn count_words(text: &str) -> HashMap<&str, usize> {
    let mut words = HashMap::new();
    for word in text.split_whitespace() {
        *words.entry(word).or_insert(0) += 1;
    }
    words
}

fn main() {
    println!("{:?}", count_words("one two two"));
}
`,
}

let listener: (event: ChatEvent) => void = () => {}
let resolvePermission: (choice: string) => void = () => {}
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function read<T>(key: string): T | null {
  const value = localStorage.getItem(`demo:${key}`)
  return value ? (JSON.parse(value) as T) : null
}

function write(key: string, value: unknown) {
  localStorage.setItem(`demo:${key}`, JSON.stringify(value))
}

async function play(chatId: string, mode: PermissionMode) {
  const emit = (event: AgentEvent) => listener({ chatId, event })
  emit({ type: "session", sessionId: "demo" })
  for (const word of "Both routes copy the same check. I will move it into one helper.".split(
    " "
  )) {
    emit({ type: "thinking", id: "think", delta: `${word} ` })
    await wait(15)
  }
  emit({
    type: "tool",
    tool: {
      id: "skill",
      kind: "other",
      title: "skill code-review",
      status: "done",
      files: [],
      output: null,
      used: { kind: "skill", name: "code-review" },
    },
  })
  emit({ type: "tool", tool: edit("src/auth/session.ts", 32, 4) })
  emit({ type: "tool", tool: edit("src/pages/Login.tsx", 18, 12) })
  emit({ type: "tool", tool: edit("server/guard.rs", 48, 0) })
  emit({ type: "tool", tool: edit("scripts/check.py", 9, 3) })
  emit({ type: "tool", tool: edit("styles/login.css", 14, 2) })
  emit({ type: "tool", tool: command("running") })
  if (mode === "ask") {
    emit({
      type: "permission",
      requestId: "1",
      title: "Allow this command?",
      detail: "npm test",
      toolId: "test",
      choices: [
        { id: "allow", label: "Allow", kind: "allow" },
        { id: "always", label: "Always allow", kind: "allowAlways" },
        { id: "deny", label: "Deny", kind: "deny" },
      ],
    })
    const choice = await new Promise<string>((resolve) => {
      resolvePermission = resolve
    })
    emit({ type: "permissionResolved", requestId: "1" })
    if (choice === "deny" || choice === "interrupt") {
      emit({ type: "turnDone", status: "interrupted", error: null })
      return
    }
  }
  emit({ type: "tool", tool: command("done") })
  for (const chunk of answer.match(/[\s\S]{1,12}/g) ?? []) {
    emit({ type: "text", id: "answer", delta: chunk })
    await wait(8)
  }
  emit({ type: "usage", used: 62_000, window: 200_000 })
  emit({ type: "turnDone", status: "completed", error: null })
}

export const demo: Backend = {
  async subscribe(next) {
    listener = next
  },
  async detectProviders() {
    return names.map(([id, name, vendor]) => ({
      id,
      name,
      vendor,
      website: "https://example.com",
      path: id in catalogs || id === "qwen" ? `/usr/local/bin/${id}` : null,
    }))
  },
  async probeProvider(providerId) {
    await wait(300)
    if (!(providerId in catalogs)) throw new Error("Sign in required")
    return [
      {
        type: "catalog",
        models: catalogs[providerId],
        modes: ["ask", "edits", "plan", "full"],
      },
      {
        type: "limits",
        fiveHour: { percent: 24, resetsAt: Date.now() / 1000 + 7200 },
        weekly: { percent: 9, resetsAt: Date.now() / 1000 + 400_000 },
      },
      {
        type: "mcp",
        servers: [
          { name: "shadcn", status: "connected" },
          { name: "blender", status: "failed" },
        ],
      },
    ]
  },
  async openLogin() {},
  async sendPrompt({ chatId, config }) {
    void play(chatId, config.mode)
  },
  async answerPermission(_chat, _request, choice) {
    resolvePermission(choice)
  },
  async interrupt() {
    resolvePermission("interrupt")
  },
  async answerQuestion() {},
  async closeSession() {},
  async saveApiKey() {},
  hasApiKey: async () => false,
  fetchModels: async ({ baseUrl }) => ({
    baseUrl,
    models: [
      model("demo-large", "Demo Large"),
      model("demo-mini", "Demo Mini"),
    ],
  }),
  listAgentChats: async () => [
    { sessionId: "old", title: "Older chat", cwd: "/work/old", updatedAt: 1 },
  ],
  readAgentChat: async () => [
    { type: "user", text: "Hello" },
    { type: "event", event: { type: "text", id: "1", delta: "Hi there" } },
  ],
  sshHosts: async () => ["devbox"],
  sshConnect: async () => ({
    status: "connected",
    system: "Linux",
    home: "/home/me",
    agents: ["Claude Code"],
  }),
  setSshKeys: async () => {},
  hasSshPassword: async () => false,
  forgetSshPassword: async () => {},
  defaultFolder: async () => "/work/Vreno Code",
  loadState: async () =>
    read<Partial<SavedState>>("state") ?? { projects: ["/work/my-app"] },
  saveState: async (state) => write("state", state),
  loadMessages: async (chatId) => read(chatId),
  saveMessages: async (chatId, messages) => write(chatId, messages),
  deleteChat: async (chatId) => localStorage.removeItem(`demo:${chatId}`),
  pickFolder: async () => "/work/website",
  pickFiles: async () => ["/work/my-app/design.png"],
  openUrl: async (url) => void window.open(url, "_blank", "noopener"),
  reveal: async () => {},
  projectInfo: async () => ({
    branches: {
      current: "main",
      names: ["main", "feature/login"],
      host: "GitHub",
    },
    environments: [".env", ".venv"],
  }),
  projectFiles: async () => [
    { path: "src", isFolder: true },
    { path: "README.md", isFolder: false },
    { path: "src/app.tsx", isFolder: false },
  ],
  switchBranch: async () => {},
  hostedBranches: async () => ["main", "feature/search", "release"],
  fetchBranch: async (_project, branch) => `origin/${branch}`,
  gitStatus: async () => ({
    branch: "main",
    upstream: "origin/main",
    ahead: 1,
    behind: 0,
    files: [
      { path: "src/app.tsx", kind: "changed", staged: false },
      { path: "src/main.rs", kind: "new", staged: true },
    ],
  }),
  gitOriginal: async () => "",
  gitCommit: async () => {},
  gitAct: async () => {},
  createWorkspace: async (_project, _base, name) => ({
    path: `/work/workspaces/${name}`,
    branch: `vreno/${name}`,
  }),
  removeWorkspace: async () => {},
  scanExtensions: async () => ({
    skills: ["shadcn", "code-review", "write-tests"].map((name, index) => ({
      name,
      description: `Demo skill for ${name}`,
      path: `/skills/${name}/SKILL.md`,
      agents: index ? ["claude"] : ["claude", "codex"],
      plugin: null,
      project: false,
    })),
    plugins: [{ id: "tools@demo", name: "tools", agent: "claude" }],
    servers: [
      { name: "shadcn", agent: "claude", target: "npx", project: true },
      { name: "docs", agent: "codex", target: "mcp.dev", project: false },
    ],
  }),
  findSkills: async () => [
    { name: "demo-skill", description: "A demo skill", folder: "/demo" },
  ],
  addSkills: async () => {},
  createSkill: async () => {},
  removeSkill: async () => {},
  listServers: async () => [],
  saveServer: async () => {},
  removeServer: async () => {},
  checkServer: async () => 3,
  listPlugins: async () => [
    {
      id: "tools@demo",
      name: "tools",
      description: "Demo plugin",
      marketplace: "demo",
      agent: "claude",
      installed: true,
    },
  ],
  changePlugin: async () => {},
  async listFolder(_root, path) {
    const names = path.endsWith("/src")
      ? ["app.tsx", "main.rs", "style.css"]
      : ["src", "package.json", "README.md"]
    return names.map((name) => ({
      name,
      path: `${path}/${name}`,
      isFolder: name === "src",
    }))
  },
  readFile: async (_root, path) => ({
    text: DEMO_FILES[path.split("/").at(-1) ?? ""] ?? `Contents of ${path}\n`,
    truncated: false,
    writable: true,
    stamp: "demo",
  }),
  writeFile: async () => "demo",
  createEntry: async () => {},
  renameEntry: async () => {},
  deleteEntry: async () => {},
  fileTimes: async (_root, paths) => paths.map(() => "demo"),
  dataFolder: async () => "/work/data",
  openDictation: async () => {},
  updateTray: async () => {},
  quitApp: async () => {},
  terminal: {
    open: async (_id, cwd, _size, onOutput) =>
      onOutput(new TextEncoder().encode(`${cwd} $ `)),
    write: async () => {},
    resize: async () => {},
    close: async () => {},
  },
  browser: {
    open: async () => {
      throw new Error("The browser needs the desktop app")
    },
    place: async () => {},
    setVisible: async () => {},
    act: async () => {},
    onPage: async () => () => {},
  },
}
