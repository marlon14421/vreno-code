/**
 * Pure helpers for skills, plugins and MCP servers. Agents often bring the same extension,
 * so everything is merged by name into one item that knows all agents it belongs to.
 */

import type {
  ExtensionRequest,
  Extensions,
  ExtensionSettings,
  McpServer,
  Message,
  Plugin,
  ServerInfo,
  Skill,
} from "@/lib/types"

export interface ExtensionItem {
  key: string
  name: string
  agents: string[]
}

export interface SkillItem extends ExtensionItem {
  description: string
  copies: Skill[]
}

export interface PluginItem extends ExtensionItem {
  sources: string[]
  copies: Plugin[]
}

export interface ServerItem extends ExtensionItem {
  target: string
  statuses: string[]
  configured: ServerInfo[]
}

export const OWN = "vreno"

export const NO_EXTENSIONS: Extensions = {
  skills: [],
  plugins: [],
  servers: [],
}

export const DEFAULT_EXTENSION_SETTINGS: ExtensionSettings = {
  disabledSkills: [],
  disabledServers: [],
  disabledPlugins: [],
  privateServers: [],
  shareSkills: true,
  shareServers: true,
}

const SWITCHABLE = new Set(["claude", "codex", OWN])
const SKILL_FILE = /([^\\/"']+)[\\/]SKILL\.md/gi

export function keyOf(name: string) {
  return name.trim().toLowerCase()
}

function groupByName<T extends { name: string }>(entries: T[]): T[][] {
  const groups = new Map<string, T[]>()
  for (const entry of entries) {
    const key = keyOf(entry.name)
    groups.set(key, [...(groups.get(key) ?? []), entry])
  }
  return [...groups.values()].sort((a, b) => a[0].name.localeCompare(b[0].name))
}

function unique(values: string[]) {
  return [...new Set(values)]
}

export function skillItems(
  extensions: Extensions,
  settings?: ExtensionSettings
): SkillItem[] {
  const active = settings
    ? extensions.skills.filter(
        ({ name, plugin }) =>
          !settings.disabledSkills.includes(keyOf(name)) &&
          !(plugin && settings.disabledPlugins.includes(keyOf(plugin)))
      )
    : extensions.skills
  return groupByName(active).map((copies) => ({
    key: keyOf(copies[0].name),
    name: copies[0].name,
    agents: unique(copies.flatMap(({ agents }) => agents)),
    description:
      copies.find(({ description }) => description)?.description ?? "",
    copies,
  }))
}

export function findSkills(skills: SkillItem[], text: string) {
  const query = /^\/(\S*)$/.exec(text)?.[1].toLowerCase()
  if (query === undefined) return null
  return [
    ...skills.filter(({ key }) => key.startsWith(query)),
    ...skills.filter(
      ({ key }) => !key.startsWith(query) && key.includes(query)
    ),
  ].slice(0, 50)
}

export function pluginItems(
  extensions: Extensions,
  settings?: ExtensionSettings
): PluginItem[] {
  return groupByName(extensions.plugins)
    .map((copies) => ({
      key: keyOf(copies[0].name),
      name: copies[0].name,
      agents: unique(copies.map(({ agent }) => agent)),
      sources: unique(copies.map(({ id }) => id.split("@")[1] ?? id)),
      copies,
    }))
    .filter(({ key }) => !settings?.disabledPlugins.includes(key))
}

export function serverItems(
  extensions: Extensions,
  live: Record<string, McpServer[]>,
  settings?: ExtensionSettings
): ServerItem[] {
  const running = Object.entries(live).flatMap(([agent, servers]) =>
    servers.map(({ name, status }) => ({ name, agent, status }))
  )
  const entries: { name: string; agent: string }[] = [
    ...extensions.servers,
    ...running,
  ]
  return groupByName(entries)
    .map((group) => {
      const key = keyOf(group[0].name)
      const configured = extensions.servers.filter(
        ({ name }) => keyOf(name) === key
      )
      return {
        key,
        name: group[0].name,
        agents: unique(group.map(({ agent }) => agent)),
        target: configured[0]?.target ?? "",
        statuses: unique(
          running
            .filter(({ name }) => keyOf(name) === key)
            .map(({ status }) => statusLabel(status))
        ),
        configured,
      }
    })
    .filter(({ key }) => !settings?.disabledServers.includes(key))
}

export function serversFor(
  items: ServerItem[],
  settings: ExtensionSettings,
  agent: string | null
) {
  return items.filter(
    (item) => (agent && item.agents.includes(agent)) || isShared(item, settings)
  )
}

export function isOwn({ agents }: Pick<ExtensionItem, "agents">) {
  return agents.includes(OWN)
}

export function isShared(item: ServerItem, settings: ExtensionSettings) {
  return (
    isOwn(item) ||
    (settings.shareServers &&
      item.configured.length > 0 &&
      !settings.privateServers.includes(item.key))
  )
}

export function copyFor(item: SkillItem, agent: string | null): Skill {
  return (
    item.copies.find(({ agents }) => agent && agents.includes(agent)) ??
    item.copies[0]
  )
}

export function canSwitch(agents: string[]) {
  return agents.every((agent) => SWITCHABLE.has(agent))
}

export function canSwitchServer({
  agents,
  configured,
}: Pick<ServerItem, "agents" | "configured">) {
  return (
    agents.includes("claude") ||
    configured.some(({ agent }) => agent === "codex") ||
    (configured.length > 0 && configured.every(({ agent }) => agent === OWN))
  )
}

export function statusLabel(status: string) {
  return status === "pending" ? "starts with the chat" : status
}

function plainName(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9-]/g, "_")
}

export function usedIn(messages: Message[]) {
  const skills = new Set<string>()
  const servers = new Set<string>()
  for (const message of messages) {
    if (message.role === "user") {
      if (message.skill) skills.add(plainName(message.skill))
      continue
    }
    for (const part of message.parts) {
      if (part.type !== "tool") continue
      const { used, title } = part.tool
      if (used?.kind === "skill") skills.add(plainName(used.name))
      if (used?.kind === "server") servers.add(plainName(used.name))
      for (const [, folder] of title.matchAll(SKILL_FILE)) {
        skills.add(plainName(folder))
      }
    }
  }
  return { skills, servers }
}

export function wasUsed(used: Set<string>, name: string) {
  return used.has(plainName(name))
}

export function requestFor(
  extensions: Extensions,
  settings: ExtensionSettings,
  agent: string,
  running: McpServer[] = []
): ExtensionRequest {
  const own = extensions.servers.filter((server) => server.agent === agent)
  const hasServer = (key: string) => own.some(({ name }) => keyOf(name) === key)
  const isPluginOff = ({ name }: Plugin) =>
    settings.disabledPlugins.includes(keyOf(name))
  return {
    disabledSkills: extensions.skills
      .filter(
        ({ name, agents }) =>
          agents.includes(agent) &&
          settings.disabledSkills.includes(keyOf(name))
      )
      .map(({ name, path }) => ({ name, path })),
    disabledServers: unique(
      (agent === "claude" ? [...own, ...running] : own).map(({ name }) => name)
    ).filter((name) => settings.disabledServers.includes(keyOf(name))),
    disabledPlugins: extensions.plugins
      .filter((plugin) => plugin.agent === agent && isPluginOff(plugin))
      .map(({ id }) => id),
    sharedServers: serverItems(extensions, {}, settings)
      .filter((item) => isShared(item, settings) && !hasServer(item.key))
      .map(({ configured: [{ agent, name }] }) => ({ agent, name })),
  }
}

export function skillHints(
  extensions: Extensions,
  settings: ExtensionSettings,
  agent: string
) {
  return skillItems(extensions, settings)
    .filter((item) => settings.shareSkills || isOwn(item))
    .filter(({ agents }) => !agents.includes(agent))
    .map(({ name, description, copies }) => ({
      name,
      description,
      path: copies[0].path,
    }))
}

export function withSkill(skill: Skill | null, text: string) {
  if (!skill) return text
  const intro = `Use the skill "${skill.name}". Read its instructions first and follow them: ${skill.path}`
  return text ? `${intro}\n\n${text}` : intro
}
