/**
 * Tests for the @ menu.
 */

import { describe, expect, it } from "vitest"

import { findMention, insertMention, rankMentions } from "@/lib/mentions"
import type { Chat } from "@/lib/types"

const files = [
  { path: "src", isFolder: true },
  { path: "README.md", isFolder: false },
  { path: "src/app.tsx", isFolder: false },
  { path: "src/lib", isFolder: true },
  { path: "src/lib/app-store.ts", isFolder: false },
]
const chats = [{ id: "1", title: "Fix app" }] as Chat[]

const names = (query: string) =>
  rankMentions(query, files, chats).map((mention) =>
    mention.type === "chat" ? mention.chat.title : mention.file.path
  )

describe("mentions", () => {
  it("only starts at the beginning of a word", () => {
    expect(findMention("see @src/a", 10)).toEqual({
      start: 4,
      end: 10,
      text: "src/a",
    })
    expect(findMention("mail@host", 9)).toBeNull()
    expect(findMention("@src done", 9)).toBeNull()
  })

  it("starts with recent chats and the top level", () => {
    expect(names("")).toEqual(["Fix app", "src", "README.md"])
  })

  it("prefers file names and lists folders step by step", () => {
    expect(names("app")).toEqual([
      "src/app.tsx",
      "src/lib/app-store.ts",
      "Fix app",
    ])
    expect(names("src/")).toEqual(["src/app.tsx", "src/lib"])
  })

  it("inserts the path and quotes spaces", () => {
    const query = { start: 4, end: 6, text: "a" }
    expect(insertMention("see @a now", query, "my file.ts")).toEqual({
      text: 'see @"my file.ts"  now',
      caret: 18,
    })
    expect(insertMention("see @a", query, null).text).toBe("see ")
  })
})
