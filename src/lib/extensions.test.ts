/**
 * Tests for merging, choosing and switching extensions.
 */

import { describe, expect, it } from "vitest"

import {
  canSwitchServer,
  copyFor,
  DEFAULT_EXTENSION_SETTINGS,
  pluginItems,
  requestFor,
  serverItems,
  serversFor,
  skillHints,
  skillItems,
  usedIn,
  wasUsed,
} from "@/lib/extensions"
import type { Extensions, Part, Skill, Used } from "@/lib/types"

const skill = (name: string, agent: string, plugin?: string): Skill => ({
  name,
  description: `${agent} ${name}`,
  path: `/${agent}/${name}`,
  agents: [agent],
  plugin: plugin ?? null,
  project: false,
})

const extensions: Extensions = {
  skills: [
    skill("test-skill", "codex"),
    skill("Test-Skill", "claude"),
    skill("p:two", "claude", "p"),
  ],
  plugins: [
    { id: "p@one", name: "p", agent: "claude" },
    { id: "p@two", name: "p", agent: "claude" },
    { id: "p@one", name: "p", agent: "codex" },
  ],
  servers: [
    { name: "docs", agent: "codex", target: "docs", project: false },
    { name: "docs", agent: "claude", target: "docs", project: false },
    { name: "web", agent: "codex", target: "web", project: false },
  ],
}

const settings = DEFAULT_EXTENSION_SETTINGS

describe("merging", () => {
  it("shows a skill of several agents once with all agents", () => {
    const items = skillItems(extensions)
    expect(items.map(({ key }) => key)).toEqual(["p:two", "test-skill"])
    expect(items[1].agents).toEqual(["codex", "claude"])
    expect(copyFor(items[1], "claude").path).toBe("/claude/Test-Skill")
    expect(copyFor(items[1], "qwen").path).toBe("/codex/test-skill")
  })

  it("shows a plugin once with all agents and sources", () => {
    expect(pluginItems(extensions)).toEqual([
      {
        key: "p",
        name: "p",
        agents: ["claude", "codex"],
        sources: ["one", "two"],
        copies: extensions.plugins,
      },
    ])
  })

  it("merges configured and running servers", () => {
    const items = serverItems(extensions, {
      claude: [
        { name: "docs", status: "connected" },
        { name: "cloud", status: "connected" },
      ],
      codex: [{ name: "docs", status: "connected" }],
    })
    expect(items.map(({ key }) => key)).toEqual(["cloud", "docs", "web"])
    expect(items[1]).toMatchObject({
      agents: ["codex", "claude"],
      statuses: ["connected"],
    })
  })
})

describe("switching", () => {
  it("hides a skill or everything from a plugin", () => {
    const noSkill = { ...settings, disabledSkills: ["test-skill"] }
    expect(skillItems(extensions, noSkill)).toHaveLength(1)
    const noPlugin = { ...settings, disabledPlugins: ["p"] }
    expect(skillItems(extensions, noPlugin)).toHaveLength(1)
    expect(pluginItems(extensions, noPlugin)).toHaveLength(0)
  })

  it("turns off every copy in the agent that is started", () => {
    const off = {
      disabledSkills: ["test-skill"],
      disabledServers: ["docs"],
      disabledPlugins: ["p"],
      privateServers: [],
      shareSkills: true,
      shareServers: true,
    }
    expect(requestFor(extensions, off, "claude")).toEqual({
      disabledSkills: [{ name: "Test-Skill", path: "/claude/Test-Skill" }],
      disabledServers: ["docs"],
      disabledPlugins: ["p@one", "p@two"],
      sharedServers: [{ agent: "codex", name: "web" }],
    })
    expect(requestFor(extensions, off, "codex").sharedServers).toEqual([])
  })

  it("never switches off servers that are built into Codex", () => {
    const off = { ...settings, disabledServers: ["web", "inner"] }
    expect(requestFor(extensions, off, "codex").disabledServers).toEqual([
      "web",
    ])
    const [inner] = serverItems(
      { ...extensions, servers: [] },
      { codex: [{ name: "inner", status: "connected" }] }
    )
    expect(canSwitchServer(inner)).toBe(false)
  })

  it("keeps the exact name of running servers", () => {
    const off = { ...settings, disabledServers: ["my docs"] }
    const running = [{ name: "My Docs", status: "connected" }]
    const request = requestFor(extensions, off, "claude", running)
    expect(request.disabledServers).toEqual(["My Docs"])
  })

  it("shares servers and skills with every agent unless turned off", () => {
    const shared = settings
    const items = serverItems(extensions, {}, shared)
    expect(serversFor(items, shared, "claude").map(({ key }) => key)).toEqual([
      "docs",
      "web",
    ])
    const kept = { ...settings, privateServers: ["web"] }
    expect(serversFor(items, kept, "claude")).toHaveLength(1)
    expect(skillHints(extensions, settings, "qwen")).toHaveLength(2)
    expect(skillHints(extensions, settings, "claude")).toHaveLength(0)
    const off = { ...settings, shareSkills: false }
    expect(skillHints(extensions, off, "qwen")).toHaveLength(0)
  })
})

it("finds used skills and servers in a chat", () => {
  const tool = (title: string, used: Used | null = null): Part => ({
    type: "tool",
    id: title,
    tool: {
      id: title,
      kind: "other",
      title,
      status: "done",
      files: [],
      output: null,
      used,
    },
  })
  const { skills, servers } = usedIn([
    { role: "user", id: "1", text: "", files: [], skill: "p:two" },
    {
      role: "assistant",
      id: "2",
      providerId: "codex",
      modelName: "",
      parts: [
        tool("Get-Content C:\\x\\one\\SKILL.md"),
        tool("docs: find", { kind: "server", name: "my_docs" }),
      ],
      status: "completed",
      error: null,
      startedAt: 0,
      durationMs: 1,
    },
  ])
  expect(["one", "p:two", "x"].map((name) => wasUsed(skills, name))).toEqual([
    true,
    true,
    false,
  ])
  expect(wasUsed(servers, "my docs")).toBe(true)
})

describe("extensions added in this app", () => {
  const added: Extensions = {
    ...extensions,
    skills: [...extensions.skills, skill("mine", "vreno")],
    servers: [
      { name: "mine", agent: "vreno", target: "npx", project: false },
      ...extensions.servers,
    ],
  }
  const alone = { ...settings, shareSkills: false, shareServers: false }

  it("reach every agent even when sharing is off", () => {
    expect(skillHints(added, alone, "claude").map(({ name }) => name)).toEqual([
      "mine",
    ])
    expect(requestFor(added, alone, "claude").sharedServers).toEqual([
      { agent: "vreno", name: "mine" },
    ])
  })

  it("can be turned off", () => {
    const off = {
      ...alone,
      disabledSkills: ["mine"],
      disabledServers: ["mine"],
    }
    expect(skillHints(added, off, "claude")).toEqual([])
    expect(requestFor(added, off, "claude").sharedServers).toEqual([])
    const item = serverItems(added, {}).find(({ key }) => key === "mine")
    expect(item && canSwitchServer(item)).toBe(true)
  })
})
