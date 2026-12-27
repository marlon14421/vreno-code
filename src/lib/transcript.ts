/**
 * Pure functions that fold agent events into chat messages and derive summaries from them.
 */

import type {
  AgentEvent,
  AssistantMessage,
  FileChange,
  ImportedEntry,
  Message,
  Part,
  Tool,
} from "@/lib/types"

const HANDOFF_LIMIT = 30_000

export type Block =
  | { type: "text"; id: string; text: string }
  | { type: "activity"; id: string; parts: Exclude<Part, { type: "text" }>[] }

export function applyEvent(messages: Message[], event: AgentEvent): Message[] {
  const last = messages.at(-1)
  if (last?.role !== "assistant") return messages
  const next = updateMessage(last, event)
  return next === last ? messages : [...messages.slice(0, -1), next]
}

function updateMessage(
  message: AssistantMessage,
  event: AgentEvent
): AssistantMessage {
  switch (event.type) {
    case "text":
    case "thinking":
      return { ...message, parts: append(message.parts, event) }
    case "tool":
      return { ...message, parts: upsertTool(message.parts, event.tool) }
    case "toolOutput":
      return {
        ...message,
        parts: message.parts.map((part) =>
          part.type === "tool" && part.id === event.id
            ? {
                ...part,
                tool: {
                  ...part.tool,
                  output: ((part.tool.output ?? "") + event.delta).slice(
                    -20_000
                  ),
                },
              }
            : part
        ),
      }
    case "turnDone":
      return message.status === "running"
        ? finish(message, event.status, event.error)
        : message
    default:
      return message
  }
}

export function finish(
  message: AssistantMessage,
  status: AssistantMessage["status"],
  error: string | null
): AssistantMessage {
  return {
    ...message,
    status,
    error,
    durationMs: Date.now() - message.startedAt,
    parts: message.parts.map((part) =>
      part.type === "tool" && part.tool.status === "running"
        ? { ...part, tool: { ...part.tool, status: "failed", files: [] } }
        : part
    ),
  }
}

function append(
  parts: Part[],
  event: { type: "text" | "thinking"; id: string; delta: string }
): Part[] {
  const index = parts.findLastIndex(
    (part) => part.type === event.type && part.id === event.id
  )
  if (index === -1) {
    return [...parts, { type: event.type, id: event.id, text: event.delta }]
  }
  return parts.map((part, i) =>
    i === index && part.type !== "tool"
      ? { ...part, text: part.text + event.delta }
      : part
  )
}

function upsertTool(parts: Part[], tool: Tool): Part[] {
  const exists = parts.some(
    (part) => part.type === "tool" && part.id === tool.id
  )
  if (!exists) return [...parts, { type: "tool", id: tool.id, tool }]
  return parts.map((part) =>
    part.type === "tool" && part.id === tool.id
      ? {
          ...part,
          tool: { ...tool, output: tool.output ?? part.tool.output },
        }
      : part
  )
}

export function blocks(parts: Part[]): Block[] {
  const result: Block[] = []
  for (const part of parts) {
    if (part.type === "text") {
      result.push(part)
      continue
    }
    const last = result.at(-1)
    if (last?.type === "activity") last.parts.push(part)
    else result.push({ type: "activity", id: part.id, parts: [part] })
  }
  return result
}

export function changedFiles(messages: Message[]): FileChange[] {
  const files = new Map<string, FileChange>()
  for (const message of messages) {
    if (message.role !== "assistant") continue
    for (const part of message.parts) {
      if (part.type !== "tool" || part.tool.status !== "done") continue
      for (const file of part.tool.files) {
        const known = files.get(file.path)
        files.set(
          file.path,
          known
            ? {
                path: file.path,
                added: known.added + file.added,
                removed: known.removed + file.removed,
                diff: `${known.diff}\n${file.diff}`,
              }
            : file
        )
      }
    }
  }
  return [...files.values()]
}

export function summarize(message: AssistantMessage) {
  const files = changedFiles([message])
  const commands = message.parts.filter(
    (part) => part.type === "tool" && part.tool.kind === "command"
  ).length
  const labels: string[] = []
  if (files.length) labels.push(`edited ${count(files.length, "file")}`)
  if (commands) labels.push(`ran ${count(commands, "command")}`)
  const label = labels.join(", ")
  return {
    label: label.charAt(0).toUpperCase() + label.slice(1),
    added: files.reduce((sum, file) => sum + file.added, 0),
    removed: files.reduce((sum, file) => sum + file.removed, 0),
  }
}

export function count(amount: number, noun: string) {
  return `${amount} ${noun}${amount === 1 ? "" : "s"}`
}

export function plainText(message: Message): string {
  if (message.role === "user") return message.text
  return message.parts
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("\n\n")
}

export function transcript(messages: Message[], limit = HANDOFF_LIMIT): string {
  return messages
    .map((message) => {
      const body = plainText(message)
      return (
        body && `${message.role === "user" ? "User" : "Assistant"}: ${body}`
      )
    })
    .filter(Boolean)
    .join("\n\n")
    .slice(-limit)
}

export function fromEntries(
  entries: ImportedEntry[],
  providerId: string,
  modelName: string
): Message[] {
  let messages: Message[] = []
  for (const entry of entries) {
    if (entry.type === "user") {
      const id = crypto.randomUUID()
      messages.push({ role: "user", id, text: entry.text, files: [] })
      continue
    }
    if (messages.at(-1)?.role !== "assistant") {
      messages.push({
        role: "assistant",
        id: crypto.randomUUID(),
        providerId,
        modelName,
        parts: [],
        status: "completed",
        error: null,
        startedAt: 0,
        durationMs: null,
      })
    }
    messages = applyEvent(messages, entry.event)
  }
  return messages
}

export function handoff(messages: Message[], text: string): string {
  const history = transcript(messages)
  if (!history) return text
  return `This conversation started with another agent. Here is what was said so far:\n\n<conversation>\n${history}\n</conversation>\n\nContinue with this request:\n\n${text}`
}
