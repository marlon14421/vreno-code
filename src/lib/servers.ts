/**
 * Pure helpers that turn what a user types or pastes into MCP server definitions.
 */

import type { ServerDefinition } from "@/lib/types"

export const EMPTY_SERVER: ServerDefinition = {
  name: "",
  command: "",
  args: [],
  url: "",
  sse: false,
  values: {},
}

export function splitCommand(line: string) {
  const words = line.match(/(?:"[^"]*"|'[^']*'|[^\s"'])+/g) ?? []
  return words.map((word) => word.replace(/"([^"]*)"|'([^']*)'/g, "$1$2"))
}

export function joinCommand(words: string[]) {
  return words
    .map((word) => {
      if (word && !/[\s"']/.test(word)) return word
      return word.includes('"') ? `'${word}'` : `"${word}"`
    })
    .join(" ")
}

export function safeName(name: string) {
  return name
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function texts(value: unknown) {
  return Array.isArray(value) ? value.map(String) : []
}

export function parseServers(text: string): ServerDefinition[] {
  const trimmed = text.trim().replace(/,$/, "")
  const source = trimmed.startsWith("{") ? trimmed : `{${trimmed}}`
  let root: Record<string, unknown>
  try {
    root = record(JSON.parse(source))
  } catch {
    throw new Error("This is not valid JSON")
  }
  const group = root.mcpServers ?? root.servers ?? root.mcp ?? root
  const servers = Object.entries(record(group)).flatMap(([name, value]) => {
    const entry = record(value)
    const [first, ...rest] = Array.isArray(entry.command)
      ? texts(entry.command)
      : [String(entry.command ?? "")]
    const url = String(entry.url ?? entry.httpUrl ?? entry.serverUrl ?? "")
    if (!first && !url) return []
    const values = record(
      url
        ? (entry.headers ?? entry.http_headers)
        : (entry.env ?? entry.environment)
    )
    return [
      {
        name: safeName(name),
        command: url ? "" : first,
        args: url ? [] : [...rest, ...texts(entry.args)],
        url,
        sse: entry.type === "sse",
        values: Object.fromEntries(
          Object.entries(values).map(([key, entry]) => [key, String(entry)])
        ),
      },
    ]
  })
  if (servers.length === 0) throw new Error("No MCP server was found in it")
  return servers
}
