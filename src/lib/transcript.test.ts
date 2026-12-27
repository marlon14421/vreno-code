/**
 * Tests for folding agent events into messages.
 */

import { describe, expect, it } from "vitest"

import {
  applyEvent,
  blocks,
  changedFiles,
  fromEntries,
  handoff,
  summarize,
} from "@/lib/transcript"
import type { AgentEvent, AssistantMessage, Message, Tool } from "@/lib/types"

const start = (): Message[] => [
  { role: "user", id: "u", text: "Fix it", files: [] },
  {
    role: "assistant",
    id: "a",
    providerId: "claude",
    modelName: "Opus",
    parts: [],
    status: "running",
    error: null,
    startedAt: Date.now(),
    durationMs: null,
  },
]

const tool = (overrides: Partial<Tool> = {}): AgentEvent => ({
  type: "tool",
  tool: {
    id: "t",
    kind: "edit",
    title: "a.ts",
    status: "done",
    files: [{ path: "a.ts", added: 2, removed: 1, diff: "" }],
    output: null,
    ...overrides,
  },
})

const run = (...events: AgentEvent[]) => events.reduce(applyEvent, start())
const reply = (messages: Message[]) => messages.at(-1) as AssistantMessage

describe("applyEvent", () => {
  it("joins deltas with the same id and keeps their order", () => {
    const { parts } = reply(
      run(
        { type: "text", id: "1", delta: "Hel" },
        { type: "text", id: "1", delta: "lo" },
        tool(),
        { type: "text", id: "2", delta: "Done" }
      )
    )
    expect(parts.map((part) => part.type)).toEqual(["text", "tool", "text"])
    expect(parts[0]).toMatchObject({ text: "Hello" })
  })

  it("updates a tool in place and keeps streamed output", () => {
    const { parts } = reply(
      run(
        tool({ status: "running" }),
        { type: "toolOutput", id: "t", delta: "ok" },
        tool()
      )
    )
    expect(parts).toHaveLength(1)
    expect(parts[0]).toMatchObject({ tool: { status: "done", output: "ok" } })
  })

  it("marks unfinished tools as failed when the turn ends", () => {
    const message = reply(
      run(tool({ status: "running" }), {
        type: "turnDone",
        status: "interrupted",
        error: null,
      })
    )
    expect(message.status).toBe("interrupted")
    expect(message.parts[0]).toMatchObject({ tool: { status: "failed" } })
  })

  it("does not change a finished turn", () => {
    const done = run({ type: "turnDone", status: "completed", error: null })
    expect(
      applyEvent(done, { type: "turnDone", status: "failed", error: "late" })
    ).toBe(done)
  })
})

describe("derived data", () => {
  it("groups neighbouring activity", () => {
    const { parts } = reply(
      run({ type: "thinking", id: "x", delta: "hm" }, tool(), {
        type: "text",
        id: "1",
        delta: "Hi",
      })
    )
    expect(blocks(parts).map((block) => block.type)).toEqual([
      "activity",
      "text",
    ])
  })

  it("adds up repeated edits of one file and skips failed edits", () => {
    const messages = run(
      tool(),
      tool({ id: "t2" }),
      tool({ id: "t3", status: "failed" })
    )
    expect(changedFiles(messages)).toMatchObject([
      { path: "a.ts", added: 4, removed: 2 },
    ])
    expect(summarize(reply(messages)).label).toBe("Edited 1 file")
  })

  it("turns imported entries into messages", () => {
    const messages = fromEntries(
      [
        { type: "user", text: "Hi" },
        { type: "event", event: { type: "text", id: "1", delta: "Hello" } },
        { type: "event", event: tool() },
        { type: "user", text: "Thanks" },
      ],
      "claude",
      "Claude Code"
    )
    expect(messages.map(({ role }) => role)).toEqual([
      "user",
      "assistant",
      "user",
    ])
    expect(messages[1]).toMatchObject({ parts: [{ text: "Hello" }, {}] })
  })

  it("only adds a handoff when there is history", () => {
    expect(handoff([], "Go")).toBe("Go")
    expect(handoff(start().slice(0, 1), "Go")).toContain("User: Fix it")
  })
})
